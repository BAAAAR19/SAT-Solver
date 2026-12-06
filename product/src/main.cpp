#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

#include "cdcl_solver.hpp"
#include "dimacs_parser.hpp"
#include "dpll_solver.hpp"
#include "sat_types.hpp"
#include "solver_budget.hpp"
#include "utils.hpp"

// Command-line interface for the solver executable.
//
// Beyond solving a single instance it supports the three things the
// experimental evaluation depends on: a wall-clock budget that is actually
// enforced, repeated timing runs reduced to a median, and verification of
// every satisfying assignment the solver reports.

namespace {

// One row of measured data, in the single schema both solvers write to.
struct RunRecord {
    std::string solver;
    std::string instance;
    int numVars = 0;
    std::size_t numClauses = 0;
    std::string status = "UNKNOWN";
    double medianMs = 0.0;
    double minMs = 0.0;
    double maxMs = 0.0;
    long long decisions = 0;
    long long propagations = 0;
    long long conflicts = 0;
    long long learnedClauses = 0;
    long long restarts = 0;
    long long nodes = 0;
    long long pureLiterals = 0;
    double timeoutSeconds = 0.0;
    int runs = 1;
    std::string verified = "n/a";
};

// Adaptive timing: an instance is re-timed until this much wall-clock time has
// been spent on it, so millisecond-scale instances are not reported from a
// single sample while expensive ones are still measured exactly once.
constexpr double kAdaptiveBudgetMs = 2000.0;
constexpr int kAdaptiveMaxRuns = 5;

// The CSV schema deliberately omits DPLL's pure-literal count, which is
// reported on stdout instead. It is a DPLL-only quantity with no CDCL
// counterpart, and keeping the schema stable matters more for a file that is
// appended to across a sweep lasting hours.
const char *const kCSVHeader =
    "solver,instance,num_vars,num_clauses,status,time_ms,time_ms_min,time_ms_max,"
    "decisions,propagations,conflicts,learned_clauses,restarts,nodes,"
    "timeout_s,runs,model_verified";

void appendCSVRow(const std::string &csvPath, const RunRecord &record) {
    namespace fs = std::filesystem;

    // Write the CSV header lazily so repeated benchmark runs append cleanly.
    const bool needHeader =
        (!fs::exists(csvPath)) || (fs::file_size(csvPath) == 0);

    std::ofstream out(csvPath, std::ios::app);
    if (!out) {
        throw std::runtime_error("Could not open CSV log file: " + csvPath);
    }

    if (needHeader) {
        out << kCSVHeader << "\n";
    }

    out << std::fixed << std::setprecision(3);
    out << record.solver << ","
        << "\"" << record.instance << "\","
        << record.numVars << ","
        << record.numClauses << ","
        << record.status << ","
        << record.medianMs << ","
        << record.minMs << ","
        << record.maxMs << ","
        << record.decisions << ","
        << record.propagations << ","
        << record.conflicts << ","
        << record.learnedClauses << ","
        << record.restarts << ","
        << record.nodes << ","
        << std::setprecision(1) << record.timeoutSeconds << ","
        << record.runs << ","
        << record.verified
        << "\n";
}

// Median of a set of timings. For an even number of runs the lower of the two
// central values is taken, so the reported figure is always one real measurement.
double median(std::vector<double> values) {
    if (values.empty()) {
        return 0.0;
    }
    std::sort(values.begin(), values.end());
    return values[(values.size() - 1) / 2];
}

// Check that every clause contains a literal made true by the model. A solver
// may legitimately leave variables undefined, but each clause must still be
// satisfied by an explicitly assigned literal.
bool verifyModel(const CNFFormula &formula, const Assignment &model) {
    if (model.size() < static_cast<std::size_t>(formula.numVars) + 1) {
        return false;
    }

    for (const Clause &clause : formula.clauses) {
        bool satisfied = false;
        for (Literal lit : clause) {
            const TruthValue value = model[std::abs(lit)];
            if (value == TruthValue::Undefined) {
                continue;
            }
            const bool isTrue = (value == TruthValue::True);
            if ((lit > 0) == isTrue) {
                satisfied = true;
                break;
            }
        }
        if (!satisfied) {
            return false;
        }
    }
    return true;
}

double elapsedMs(const std::chrono::steady_clock::time_point &start,
                 const std::chrono::steady_clock::time_point &end) {
    const std::chrono::duration<double, std::milli> delta = end - start;
    return delta.count();
}

void printUsage(const char *program) {
    std::cerr
        << "Usage:\n"
        << "  " << program << " [options] <cnf_file>\n"
        << "  " << program << " <cnf_file> <assignment_file>\n"
        << "\nOptions:\n"
        << "  --dpll              use the DPLL solver (default)\n"
        << "  --cdcl              use the CDCL solver\n"
        << "  --timeout <sec>     wall-clock limit per run; 0 means unlimited\n"
        << "  --max-conflicts <n> conflict limit per run; 0 means unlimited\n"
        << "  --repeat <n>        time the instance n times and report the median\n"
        << "  --adaptive          repeat cheap instances until " << kAdaptiveBudgetMs
        << " ms of\n"
        << "                      measurement has accrued (at most "
        << kAdaptiveMaxRuns << " runs)\n"
        << "  --csv <path>        append one result row to this CSV file\n"
        << "  --no-model          do not print the satisfying assignment\n"
        << "  --quiet             print only the machine-readable result line\n";
}

bool parseLongLong(const char *text, long long &out) {
    try {
        std::size_t consumed = 0;
        const long long value = std::stoll(text, &consumed);
        if (consumed != std::string(text).size()) {
            return false;
        }
        out = value;
        return true;
    } catch (const std::exception &) {
        return false;
    }
}

bool parseDouble(const char *text, double &out) {
    try {
        std::size_t consumed = 0;
        const double value = std::stod(text, &consumed);
        if (consumed != std::string(text).size()) {
            return false;
        }
        out = value;
        return true;
    } catch (const std::exception &) {
        return false;
    }
}

} // namespace

int main(int argc, char **argv) {
    bool useCDCL = false;
    bool printModel = true;
    bool quiet = false;
    bool adaptive = false;
    int repeat = 1;
    ResourceLimits limits;

    std::string cnfFile;
    std::string assignmentFile;
    std::string csvFile;
    std::vector<std::string> positional;

    // Parse flags first, then interpret whatever positional arguments remain.
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];

        if (arg == "--dpll") {
            useCDCL = false;
        } else if (arg == "--cdcl") {
            useCDCL = true;
        } else if (arg == "--no-model") {
            printModel = false;
        } else if (arg == "--quiet") {
            quiet = true;
        } else if (arg == "--adaptive") {
            adaptive = true;
        } else if (arg == "-h" || arg == "--help") {
            printUsage(argv[0]);
            return 0;
        } else if (arg == "--timeout" || arg == "--max-conflicts" ||
                   arg == "--repeat" || arg == "--csv") {
            if (i + 1 >= argc) {
                std::cerr << "Error: " << arg << " requires a value.\n";
                return 2;
            }
            const char *value = argv[++i];

            if (arg == "--timeout") {
                if (!parseDouble(value, limits.timeoutSeconds) ||
                    limits.timeoutSeconds < 0.0) {
                    std::cerr << "Error: --timeout expects a non-negative number.\n";
                    return 2;
                }
            } else if (arg == "--max-conflicts") {
                if (!parseLongLong(value, limits.maxConflicts) ||
                    limits.maxConflicts < 0) {
                    std::cerr << "Error: --max-conflicts expects a non-negative integer.\n";
                    return 2;
                }
            } else if (arg == "--repeat") {
                long long parsed = 0;
                if (!parseLongLong(value, parsed) || parsed < 1 || parsed > 1000) {
                    std::cerr << "Error: --repeat expects an integer between 1 and 1000.\n";
                    return 2;
                }
                repeat = static_cast<int>(parsed);
            } else {
                csvFile = value;
            }
        } else if (!arg.empty() && arg[0] == '-') {
            std::cerr << "Error: unknown option '" << arg << "'.\n";
            printUsage(argv[0]);
            return 2;
        } else {
            positional.push_back(arg);
        }
    }

    if (positional.empty() || positional.size() > 2) {
        printUsage(argv[0]);
        return 2;
    }

    cnfFile = positional[0];
    if (positional.size() == 2) {
        // A second positional argument is a CSV path when a solver was named and
        // an assignment file otherwise. This keeps the original invocations,
        // including the one the backend uses, working unchanged.
        const std::string &second = positional[1];
        const bool looksLikeCSV = second.size() >= 4 &&
            second.compare(second.size() - 4, 4, ".csv") == 0;
        if (looksLikeCSV) {
            if (csvFile.empty()) {
                csvFile = second;
            }
        } else {
            assignmentFile = second;
        }
    }

    try {
        // Load the DIMACS input once before choosing the execution path.
        const CNFFormula formula = DIMACSParser::parseFile(cnfFile);

        // Mode: evaluate a stored assignment against the formula.
        if (!assignmentFile.empty()) {
            const auto assignment =
                Utils::loadTotalAssignment(assignmentFile, formula.numVars);
            const bool sat = Utils::evaluateWithTotalAssignment(formula, assignment);
            std::cout << (sat ? "true\n" : "false\n");
            return 0;
        }

        RunRecord record;
        record.solver = useCDCL ? "CDCL" : "DPLL";
        record.instance = cnfFile;
        record.numVars = formula.numVars;
        record.numClauses = formula.clauses.size();
        record.timeoutSeconds = limits.timeoutSeconds;
        record.runs = repeat;

        const int maxRuns = adaptive ? std::max(repeat, kAdaptiveMaxRuns) : repeat;

        std::vector<double> timings;
        timings.reserve(maxRuns);
        double accruedMs = 0.0;

        SolveResult result = SolveResult::Unknown;
        Assignment model;
        bool statsStable = true;
        std::string firstStatsFingerprint;

        // Repeat the measurement. The solvers are deterministic, so only the
        // timing varies between runs; the fingerprint check below asserts that.
        for (int run = 0; run < maxRuns; ++run) {
            Assignment runModel;
            std::ostringstream fingerprint;

            const auto start = std::chrono::steady_clock::now();

            if (useCDCL) {
                CDCLSolver solver;
                result = solver.solve(formula, runModel, limits);
                const auto end = std::chrono::steady_clock::now();
                timings.push_back(elapsedMs(start, end));

                const CDCLStats &st = solver.getStats();
                record.decisions = st.decisions;
                record.propagations = st.propagations;
                record.conflicts = st.conflicts;
                record.learnedClauses = st.learnedClauses;
                record.restarts = st.restarts;
                record.nodes = 0;
                record.pureLiterals = 0;
                fingerprint << st.decisions << ':' << st.propagations << ':'
                            << st.conflicts << ':' << st.learnedClauses;
            } else {
                DPLLSolver solver;
                result = solver.solve(formula, runModel, limits);
                const auto end = std::chrono::steady_clock::now();
                timings.push_back(elapsedMs(start, end));

                const SolverStats &st = solver.getStats();
                record.decisions = st.decisions;
                record.propagations = st.unitPropagations;
                record.conflicts = st.conflicts;
                record.learnedClauses = 0;
                record.restarts = 0;
                record.nodes = st.nodes;
                record.pureLiterals = st.pureLiterals;
                fingerprint << st.decisions << ':' << st.unitPropagations << ':'
                            << st.conflicts << ':' << st.nodes;
            }

            if (run == 0) {
                firstStatsFingerprint = fingerprint.str();
                model = std::move(runModel);
            } else if (fingerprint.str() != firstStatsFingerprint) {
                statsStable = false;
            }

            accruedMs += timings.back();

            // A timed-out run tells us nothing more on repetition, and repeating
            // it would multiply the cost of the whole benchmark sweep.
            if (result == SolveResult::Unknown) {
                break;
            }

            // Stop once enough measurement time has accrued to make the median
            // meaningful. Expensive instances therefore cost exactly one run.
            if (adaptive && accruedMs >= kAdaptiveBudgetMs) {
                break;
            }
        }

        record.runs = static_cast<int>(timings.size());

        switch (result) {
            case SolveResult::Sat:
                record.status = "SAT";
                break;
            case SolveResult::Unsat:
                record.status = "UNSAT";
                break;
            case SolveResult::Unknown:
                // Name the limit that actually stopped the run. Reporting a
                // conflict-limited run as TIMEOUT would misdescribe it, and the
                // two are not interchangeable when reading results.
                if (limits.maxConflicts > 0 &&
                    record.conflicts >= limits.maxConflicts) {
                    record.status = "CONFLICT_LIMIT";
                } else if (limits.timeoutSeconds > 0.0) {
                    record.status = "TIMEOUT";
                } else {
                    record.status = "UNKNOWN";
                }
                break;
        }

        record.medianMs = median(timings);
        record.minMs = timings.empty() ? 0.0
                                       : *std::min_element(timings.begin(), timings.end());
        record.maxMs = timings.empty() ? 0.0
                                       : *std::max_element(timings.begin(), timings.end());

        // Every reported model is checked against the formula before it is
        // believed. This is what makes the SAT results self-validating.
        int exitCode = 0;
        if (result == SolveResult::Sat) {
            const bool ok = verifyModel(formula, model);
            record.verified = ok ? "yes" : "NO";
            if (!ok) {
                std::cerr << "Error: solver reported SAT but the model does not "
                             "satisfy the formula.\n";
                exitCode = 3;
            }
        }

        if (!statsStable) {
            std::cerr << "Warning: search statistics varied between repeated runs; "
                         "the solver is expected to be deterministic.\n";
            exitCode = exitCode != 0 ? exitCode : 4;
        }

        if (!quiet) {
            std::cout << record.status << " (" << record.solver << ")\n";
            if (result == SolveResult::Sat && printModel && csvFile.empty()) {
                Utils::printModel(model);
            }
        }

        std::cout << std::fixed << std::setprecision(3)
                  << "status=" << record.status
                  << " time_ms=" << record.medianMs
                  << " decisions=" << record.decisions
                  << " propagations=" << record.propagations
                  << " conflicts=" << record.conflicts;
        if (useCDCL) {
            std::cout << " learned_clauses=" << record.learnedClauses
                      << " restarts=" << record.restarts;
        } else {
            std::cout << " nodes=" << record.nodes
                      << " pure_literals=" << record.pureLiterals;
        }
        std::cout << " runs=" << record.runs
                  << " model_verified=" << record.verified
                  << "\n";

        if (!csvFile.empty()) {
            appendCSVRow(csvFile, record);
        }

        return exitCode;
    } catch (const std::exception &e) {
        std::cerr << "Error: " << e.what() << "\n";
        return 1;
    }
}
