#define CATCH_CONFIG_MAIN
#include "catch.hpp"

#include "dimacs_parser.hpp"
#include "utils.hpp"
#include "dpll_solver.hpp"
#include "cdcl_solver.hpp"
#include "solver_budget.hpp"

#include <chrono>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <initializer_list>
#include <string>

// These tests cover parsing, evaluation, and both solver variants.
// Helpers local to tests
namespace {

CNFFormula makeFormula(int numVars, std::initializer_list<Clause> clauses) {
    CNFFormula formula;
    formula.numVars = numVars;
    formula.clauses.assign(clauses.begin(), clauses.end());
    return formula;
}

std::vector<bool> assignmentFromTruth(const Assignment &a, int numVars) {
    std::vector<bool> out(numVars);
    for (int v = 1; v <= numVars; ++v) {
        out[v - 1] = (a[v] == TruthValue::True);
    }
    return out;
}

bool formulaSatisfiedByTruthAssignment(const CNFFormula &f,
                                       const Assignment &a) {
    auto total = assignmentFromTruth(a, f.numVars);
    return Utils::evaluateWithTotalAssignment(f, total);
}

// Writes a CNF file for the duration of one test and removes it afterwards,
// so parser tests can exercise malformed input without shipping broken files.
class TempCNF {
public:
    explicit TempCNF(const std::string &contents) {
        namespace fs = std::filesystem;
        static int counter = 0;
        path = fs::temp_directory_path() /
               ("sat_test_" + std::to_string(++counter) + "_" +
                std::to_string(
                    std::chrono::steady_clock::now().time_since_epoch().count()) +
                ".cnf");
        std::ofstream out(path);
        out << contents;
    }

    ~TempCNF() {
        std::error_code ignored;
        std::filesystem::remove(path, ignored);
    }

    TempCNF(const TempCNF &) = delete;
    TempCNF &operator=(const TempCNF &) = delete;

    std::string name() const { return path.string(); }

private:
    std::filesystem::path path;
};

// A formula that is unsatisfiable and large enough that neither solver decides
// it instantly, so resource limits have something to interrupt.
CNFFormula hardUnsatFormula() {
    return DIMACSParser::parseFile(
        "product/benchmarks/dimacs/pigeon-hole/hole8.cnf");
}

bool bruteForceSatisfiable(const CNFFormula &f) {
    if (f.numVars == 0) {
        return f.clauses.empty();
    }

    // Small brute-force checks help validate solver correctness in tests.
    const std::size_t totalAssignments = std::size_t{1} << f.numVars;
    std::vector<bool> total(f.numVars, false);

    for (std::size_t mask = 0; mask < totalAssignments; ++mask) {
        for (int var = 0; var < f.numVars; ++var) {
            total[var] = ((mask >> var) & std::size_t{1}) != 0;
        }
        if (Utils::evaluateWithTotalAssignment(f, total)) {
            return true;
        }
    }

    return false;
}

} // namespace

// -------------------------
// Parser tests
// -------------------------

TEST_CASE("DIMACS parser loads tiny.cnf correctly") {
    CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/tiny.cnf");

    REQUIRE(f.numVars == 2);
    REQUIRE(f.clauses.size() == 2);

    REQUIRE(f.clauses[0].size() == 2);
    REQUIRE(f.clauses[0][0] == 1);
    REQUIRE(f.clauses[0][1] == -2);

    REQUIRE(f.clauses[1].size() == 1);
    REQUIRE(f.clauses[1][0] == 2);
}

TEST_CASE("DIMACS parser preserves empty clauses and empty formulas") {
    SECTION("Explicit empty clause is parsed as a real clause") {
        CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/empty_clause.cnf");
        REQUIRE(f.numVars == 1);
        REQUIRE(f.clauses.size() == 1);
        REQUIRE(f.clauses[0].empty());
    }

    SECTION("Zero-variable empty formula is allowed") {
        CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/empty_formula.cnf");
        REQUIRE(f.numVars == 0);
        REQUIRE(f.clauses.empty());
    }

    SECTION("SATLIB trailer markers do not create a fake empty clause") {
        CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/satlib_trailer.cnf");
        REQUIRE(f.numVars == 2);
        REQUIRE(f.clauses.size() == 2);
        REQUIRE(f.clauses[0] == Clause{1});
        REQUIRE(f.clauses[1] == Clause{2});
    }
}

// -------------------------
// Utils / evaluation tests
// -------------------------

TEST_CASE("Total assignment evaluation matches expected truth values") {
    CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/tiny.cnf");

    auto good = Utils::loadTotalAssignment(
        "product/tests/assignments/asg1.txt", f.numVars);
    auto bad = Utils::loadTotalAssignment(
        "product/tests/assignments/asg2.txt", f.numVars);

    REQUIRE(Utils::evaluateWithTotalAssignment(f, good) == true);
    REQUIRE(Utils::evaluateWithTotalAssignment(f, bad)  == false);
}

// -------------------------
// DPLL correctness tests
// -------------------------

TEST_CASE("DPLL solves SAT instances correctly") {
    DPLLSolver solver;
    Assignment model;

    SECTION("tiny.cnf is SAT") {
        CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/tiny.cnf");
        REQUIRE(solver.solve(f, model) == true);
        REQUIRE(model.size() == static_cast<std::size_t>(f.numVars + 1));
        REQUIRE(formulaSatisfiedByTruthAssignment(f, model));
    }

    SECTION("sat1.cnf is SAT") {
        CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/sat1.cnf");
        REQUIRE(solver.solve(f, model) == true);
        REQUIRE(formulaSatisfiedByTruthAssignment(f, model));
    }
}

TEST_CASE("DPLL detects UNSAT instances") {
    DPLLSolver solver;
    Assignment model;

    CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/unsat1.cnf");
    REQUIRE(solver.solve(f, model) == false);

    CNFFormula emptyClause = DIMACSParser::parseFile("product/tests/cnf/empty_clause.cnf");
    REQUIRE(solver.solve(emptyClause, model) == false);

    const SolverStats &st = solver.getStats();
    REQUIRE(st.decisions >= 0);
    REQUIRE(st.unitPropagations >= 0);
}

TEST_CASE("DPLL accepts the empty formula") {
    DPLLSolver solver;
    Assignment model;

    CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/empty_formula.cnf");
    REQUIRE(solver.solve(f, model) == true);
    REQUIRE(model.size() == 1);
}

// -------------------------
// CDCL correctness tests
// -------------------------

TEST_CASE("CDCL solves SAT instances and produces satisfying assignments") {
    CDCLSolver solver;
    Assignment model;

    SECTION("tiny.cnf with CDCL") {
        CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/tiny.cnf");
        REQUIRE(solver.solve(f, model) == true);
        REQUIRE(model.size() == static_cast<std::size_t>(f.numVars + 1));
        REQUIRE(formulaSatisfiedByTruthAssignment(f, model));

        const CDCLStats &st = solver.getStats();
        REQUIRE(st.decisions >= 0);
        REQUIRE(st.propagations >= 0);
        REQUIRE(st.conflicts >= 0);
    }

    SECTION("sat1.cnf with CDCL") {
        CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/sat1.cnf");
        REQUIRE(solver.solve(f, model) == true);
        REQUIRE(formulaSatisfiedByTruthAssignment(f, model));
    }
}

TEST_CASE("CDCL detects UNSAT instances and records conflicts") {
    CDCLSolver solver;
    Assignment model;

    CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/unsat1.cnf");
    bool sat = solver.solve(f, model);
    REQUIRE(sat == false);

    const CDCLStats &st = solver.getStats();
    REQUIRE(st.conflicts > 0);        // UNSAT should cause at least one conflict
    REQUIRE(st.learnedClauses >= 0);
}

TEST_CASE("CDCL handles parser edge cases correctly") {
    CDCLSolver solver;
    Assignment model;

    SECTION("Explicit empty clause is UNSAT") {
        CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/empty_clause.cnf");
        REQUIRE(solver.solve(f, model) == false);
    }

    SECTION("Empty formula is SAT") {
        CNFFormula f = DIMACSParser::parseFile("product/tests/cnf/empty_formula.cnf");
        REQUIRE(solver.solve(f, model) == true);
        REQUIRE(model.size() == 1);
    }
}

TEST_CASE("CDCL handles manual propagation and learning regressions") {
    CDCLSolver solver;
    Assignment model;

    SECTION("Watched literals relocate before a clause becomes unit") {
        CNFFormula f = makeFormula(3, {
            Clause{1, 2, 3},
            Clause{-1},
            Clause{-2},
        });

        REQUIRE(solver.solve(f, model) == true);
        REQUIRE(formulaSatisfiedByTruthAssignment(f, model));

        const CDCLStats &st = solver.getStats();
        REQUIRE(st.propagations >= 1);
    }

    SECTION("Binary implications propagate chained contradictions") {
        CNFFormula f = makeFormula(3, {
            Clause{1},
            Clause{-1, 2},
            Clause{-2, 3},
            Clause{-3},
        });

        REQUIRE(solver.solve(f, model) == false);

        const CDCLStats &st = solver.getStats();
        REQUIRE(st.propagations >= 1);
        REQUIRE(st.conflicts > 0);
    }

    SECTION("1-UIP learning resolves non-trivial unsat cores") {
        CNFFormula f = makeFormula(2, {
            Clause{1, 2},
            Clause{1, -2},
            Clause{-1, 2},
            Clause{-1, -2},
        });

        REQUIRE(solver.solve(f, model) == false);

        const CDCLStats &st = solver.getStats();
        REQUIRE(st.conflicts > 0);
        REQUIRE(st.learnedClauses > 0);
    }
}

TEST_CASE("CDCL agrees with brute force on small normalized formulas") {
    CDCLSolver solver;
    Assignment model;

    SECTION("Tautological and duplicate literals do not break solving") {
        CNFFormula f = makeFormula(2, {
            Clause{1, -1, 2, 2},
            Clause{-2},
        });

        REQUIRE(solver.solve(f, model) == true);
        REQUIRE(formulaSatisfiedByTruthAssignment(f, model));
        REQUIRE(bruteForceSatisfiable(f) == true);
    }

    SECTION("Mixed small formulas match brute force satisfiability") {
        std::vector<CNFFormula> formulas = {
            makeFormula(3, {Clause{1, 2}, Clause{-1, 3}}),
            makeFormula(3, {Clause{1}, Clause{-1, 2}, Clause{-2}}),
            makeFormula(3, {Clause{1, 2, 3}, Clause{-1, -2}, Clause{-3}}),
            makeFormula(4, {Clause{1, 2}, Clause{-1, 3}, Clause{-3, 4}, Clause{-2, -4}}),
        };

        for (const CNFFormula &f : formulas) {
            const bool bruteSat = bruteForceSatisfiable(f);
            const bool cdclSat = solver.solve(f, model);

            REQUIRE(cdclSat == bruteSat);
            if (cdclSat) {
                REQUIRE(formulaSatisfiedByTruthAssignment(f, model));
            }
        }
    }
}

// -------------------------
// Cross-check DPLL vs CDCL
// -------------------------

TEST_CASE("DPLL and CDCL agree on SAT/UNSAT for simple benchmarks") {
    CNFFormula satF  = DIMACSParser::parseFile("product/tests/cnf/tiny.cnf");
    CNFFormula satF2 = DIMACSParser::parseFile("product/tests/cnf/sat1.cnf");
    CNFFormula unsatF= DIMACSParser::parseFile("product/tests/cnf/unsat1.cnf");

    DPLLSolver dpll;
    CDCLSolver cdcl;
    Assignment model1, model2;

    SECTION("SAT tiny.cnf") {
        REQUIRE(dpll.solve(satF, model1) == true);
        REQUIRE(cdcl.solve(satF, model2) == true);
        REQUIRE(formulaSatisfiedByTruthAssignment(satF, model2));
    }

    SECTION("SAT sat1.cnf") {
        REQUIRE(dpll.solve(satF2, model1) == true);
        REQUIRE(cdcl.solve(satF2, model2) == true);
        REQUIRE(formulaSatisfiedByTruthAssignment(satF2, model2));
    }

    SECTION("UNSAT unsat1.cnf") {
        REQUIRE(dpll.solve(unsatF, model1) == false);
        REQUIRE(cdcl.solve(unsatF, model2) == false);
    }
}

TEST_CASE("CDCL solves a representative parity benchmark") {
    CDCLSolver solver;
    Assignment model;

    CNFFormula f = DIMACSParser::parseFile("product/benchmarks/dimacs/parity/par8-1-c.cnf");
    REQUIRE(solver.solve(f, model) == true);
    REQUIRE(model.size() == static_cast<std::size_t>(f.numVars + 1));
    REQUIRE(formulaSatisfiedByTruthAssignment(f, model));
}

// -------------------------
// Resource budget
// -------------------------

TEST_CASE("Budget with no limits never reports exhaustion") {
    Budget budget{ResourceLimits{}};
    for (int i = 0; i < 100000; ++i) {
        REQUIRE_FALSE(budget.exhausted(i));
    }
    REQUIRE_FALSE(budget.isExpired());
}

TEST_CASE("Budget enforces a conflict limit exactly") {
    ResourceLimits limits;
    limits.maxConflicts = 50;
    Budget budget{limits};

    REQUIRE_FALSE(budget.exhausted(0));
    REQUIRE_FALSE(budget.exhausted(49));
    REQUIRE(budget.exhausted(50));

    // Once exhausted the budget stays exhausted, even if asked about a
    // smaller count afterwards.
    REQUIRE(budget.isExpired());
    REQUIRE(budget.exhausted(0));
}

TEST_CASE("Budget reports elapsed time that does not run backwards") {
    Budget budget{ResourceLimits{}};
    const double first = budget.elapsedSeconds();
    REQUIRE(first >= 0.0);
    REQUIRE(budget.elapsedSeconds() >= first);
}

// -------------------------
// Resource limits in the solvers
// -------------------------

TEST_CASE("A timed-out run reports Unknown rather than Unsat") {
    // This is the property that matters most: a solver that returned a
    // timeout as UNSAT would be fabricating refutations.
    const CNFFormula f = hardUnsatFormula();

    ResourceLimits limits;
    limits.timeoutSeconds = 0.01;

    SECTION("DPLL") {
        DPLLSolver solver;
        Assignment model;
        REQUIRE(solver.solve(f, model, limits) == SolveResult::Unknown);
    }

    SECTION("CDCL") {
        CDCLSolver solver;
        Assignment model;
        REQUIRE(solver.solve(f, model, limits) == SolveResult::Unknown);
    }
}

TEST_CASE("A conflict limit also yields Unknown rather than a verdict") {
    const CNFFormula f = hardUnsatFormula();

    ResourceLimits limits;
    limits.maxConflicts = 10;

    SECTION("DPLL") {
        DPLLSolver solver;
        Assignment model;
        REQUIRE(solver.solve(f, model, limits) == SolveResult::Unknown);
    }

    SECTION("CDCL") {
        CDCLSolver solver;
        Assignment model;
        REQUIRE(solver.solve(f, model, limits) == SolveResult::Unknown);
    }
}

TEST_CASE("A generous budget gives the same verdict as no budget") {
    const CNFFormula sat = makeFormula(3, {{1, -3}, {2, 3, -1}});
    const CNFFormula unsat = makeFormula(1, {{1}, {-1}});

    ResourceLimits generous;
    generous.timeoutSeconds = 60.0;

    DPLLSolver dpll;
    CDCLSolver cdcl;
    Assignment model;

    REQUIRE(dpll.solve(sat, model, generous) == SolveResult::Sat);
    REQUIRE(cdcl.solve(sat, model, generous) == SolveResult::Sat);
    REQUIRE(dpll.solve(unsat, model, generous) == SolveResult::Unsat);
    REQUIRE(cdcl.solve(unsat, model, generous) == SolveResult::Unsat);
}

TEST_CASE("Statistics accumulated before a timeout are still reported") {
    const CNFFormula f = hardUnsatFormula();

    ResourceLimits limits;
    limits.timeoutSeconds = 0.05;

    DPLLSolver solver;
    Assignment model;
    REQUIRE(solver.solve(f, model, limits) == SolveResult::Unknown);

    // A timed-out run is still evidence about how far the search got.
    REQUIRE(solver.getStats().nodes > 0);
    REQUIRE(solver.getStats().decisions > 0);
}

// -------------------------
// Determinism
// -------------------------

TEST_CASE("Repeated runs produce identical search statistics") {
    // Reporting a median runtime over repeated runs is only meaningful if the
    // runs differ in timing alone.
    const CNFFormula f =
        DIMACSParser::parseFile("product/benchmarks/dimacs/pigeon-hole/hole6.cnf");

    SECTION("DPLL") {
        DPLLSolver first;
        DPLLSolver second;
        Assignment m1;
        Assignment m2;
        REQUIRE(first.solve(f, m1) == false);
        REQUIRE(second.solve(f, m2) == false);

        REQUIRE(first.getStats().decisions == second.getStats().decisions);
        REQUIRE(first.getStats().unitPropagations ==
                second.getStats().unitPropagations);
        REQUIRE(first.getStats().conflicts == second.getStats().conflicts);
        REQUIRE(first.getStats().nodes == second.getStats().nodes);
        REQUIRE(first.getStats().pureLiterals ==
                second.getStats().pureLiterals);
    }

    SECTION("CDCL") {
        CDCLSolver first;
        CDCLSolver second;
        Assignment m1;
        Assignment m2;
        REQUIRE(first.solve(f, m1) == false);
        REQUIRE(second.solve(f, m2) == false);

        REQUIRE(first.getStats().decisions == second.getStats().decisions);
        REQUIRE(first.getStats().propagations ==
                second.getStats().propagations);
        REQUIRE(first.getStats().conflicts == second.getStats().conflicts);
        REQUIRE(first.getStats().learnedClauses ==
                second.getStats().learnedClauses);
        REQUIRE(first.getStats().restarts == second.getStats().restarts);
    }
}

TEST_CASE("One solver instance can be reused without leaking state") {
    // Conflict analysis reuses scratch buffers across calls, so a second solve
    // on the same object must not see residue from the first.
    const CNFFormula hard =
        DIMACSParser::parseFile("product/benchmarks/dimacs/pigeon-hole/hole6.cnf");
    const CNFFormula easy = makeFormula(3, {{1, -3}, {2, 3, -1}});

    CDCLSolver solver;
    Assignment model;

    REQUIRE(solver.solve(hard, model) == false);
    const long long conflictsFirst = solver.getStats().conflicts;

    REQUIRE(solver.solve(easy, model) == true);
    REQUIRE(formulaSatisfiedByTruthAssignment(easy, model));

    // Statistics are reset per solve, not accumulated across them.
    REQUIRE(solver.getStats().conflicts < conflictsFirst);

    CDCLSolver fresh;
    Assignment freshModel;
    REQUIRE(fresh.solve(easy, freshModel) == true);
    REQUIRE(fresh.getStats().decisions == solver.getStats().decisions);
    REQUIRE(fresh.getStats().propagations == solver.getStats().propagations);
}

// -------------------------
// Pure-literal accounting
// -------------------------

TEST_CASE("DPLL counts pure-literal assignments separately from propagations") {
    // x2 occurs only positively, so it is pure; nothing here is a unit clause.
    const CNFFormula f = makeFormula(3, {{1, 2}, {-1, 2}, {1, 3}});

    DPLLSolver solver;
    Assignment model;
    REQUIRE(solver.solve(f, model) == true);
    REQUIRE(formulaSatisfiedByTruthAssignment(f, model));
    REQUIRE(solver.getStats().pureLiterals > 0);
}

TEST_CASE("A formula with no pure literals reports none") {
    // Every variable occurs in both polarities.
    const CNFFormula f = makeFormula(2, {{1, 2}, {-1, 2}, {1, -2}, {-1, -2}});

    DPLLSolver solver;
    Assignment model;
    solver.solve(f, model);
    REQUIRE(solver.getStats().pureLiterals == 0);
}

// -------------------------
// Parser validation
// -------------------------

TEST_CASE("Parser rejects a file with fewer clauses than its header declares") {
    // A truncated formula is a well-formed smaller formula, so without this
    // check the solver silently answers a different question. One benchmark
    // shipped with this repository is truncated in exactly this way.
    TempCNF truncated("p cnf 3 5\n1 2 0\n-1 3 0\n");

    REQUIRE_THROWS_AS(DIMACSParser::parseFile(truncated.name()),
                      std::runtime_error);
}

TEST_CASE("Parser rejects a file with more clauses than its header declares") {
    TempCNF extra("p cnf 3 1\n1 2 0\n-1 3 0\n3 0\n");

    REQUIRE_THROWS_AS(DIMACSParser::parseFile(extra.name()),
                      std::runtime_error);
}

TEST_CASE("Parser accepts a file whose header matches its body") {
    TempCNF good("c a comment\np cnf 3 2\n1 2 0\n-1 3 0\n");

    const CNFFormula f = DIMACSParser::parseFile(good.name());
    REQUIRE(f.numVars == 3);
    REQUIRE(f.clauses.size() == 2);
}

TEST_CASE("Parser honours the SATLIB end-of-input marker") {
    // SATLIB files often end with a '%' line followed by a stray 0.
    TempCNF trailer("p cnf 2 2\n1 2 0\n-1 2 0\n%\n0\n");

    const CNFFormula f = DIMACSParser::parseFile(trailer.name());
    REQUIRE(f.clauses.size() == 2);
}

TEST_CASE("Parser rejects a clause missing its terminating zero") {
    TempCNF unterminated("p cnf 3 2\n1 2 0\n-1 3\n");

    REQUIRE_THROWS_AS(DIMACSParser::parseFile(unterminated.name()),
                      std::runtime_error);
}

TEST_CASE("Parser rejects a literal outside the declared variable range") {
    TempCNF outOfRange("p cnf 2 1\n1 5 0\n");

    REQUIRE_THROWS_AS(DIMACSParser::parseFile(outOfRange.name()),
                      std::runtime_error);
}

TEST_CASE("Parser rejects a missing header and a missing file") {
    TempCNF headerless("c only a comment\n1 2 0\n");

    REQUIRE_THROWS_AS(DIMACSParser::parseFile(headerless.name()),
                      std::runtime_error);
    REQUIRE_THROWS_AS(
        DIMACSParser::parseFile("product/tests/cnf/does_not_exist.cnf"),
        std::runtime_error);
}

// -------------------------
// Model soundness
// -------------------------

TEST_CASE("Every reported model satisfies its formula by an assigned literal") {
    // The verification the CLI performs: each clause must contain a literal
    // that is explicitly true, not merely one that is unassigned.
    const std::initializer_list<const char *> paths = {
        "product/benchmarks/satlib/uf20-91/uf20-01.cnf",
        "product/benchmarks/satlib/uf20-91/uf20-02.cnf",
        "product/benchmarks/satlib/flat30-60/flat30-1.cnf",
    };

    for (const char *path : paths) {
        const CNFFormula f = DIMACSParser::parseFile(path);

        for (int useCDCL = 0; useCDCL < 2; ++useCDCL) {
            Assignment model;
            bool sat = false;
            if (useCDCL != 0) {
                CDCLSolver solver;
                sat = solver.solve(f, model);
            } else {
                DPLLSolver solver;
                sat = solver.solve(f, model);
            }

            REQUIRE(sat);
            for (const Clause &clause : f.clauses) {
                bool satisfied = false;
                for (Literal lit : clause) {
                    const TruthValue value = model[std::abs(lit)];
                    if (value == TruthValue::Undefined) {
                        continue;
                    }
                    if ((lit > 0) == (value == TruthValue::True)) {
                        satisfied = true;
                        break;
                    }
                }
                REQUIRE(satisfied);
            }
        }
    }
}
