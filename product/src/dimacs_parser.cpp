#include "dimacs_parser.hpp"

#include <cstdlib>
#include <fstream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

// Parse a DIMACS CNF file into the in-memory SAT representation.
// The parser is intentionally strict so malformed benchmark files fail early.
CNFFormula DIMACSParser::parseFile(const std::string &filepath) {
    std::ifstream in(filepath);
    if (!in) {
        throw std::runtime_error("Could not open CNF file: " + filepath);
    }

    CNFFormula formula;
    std::string line;
    bool headerFound = false;
    int declaredClauses = -1;
    Clause currentClause;

    // Read the file line by line so comments and trailers can be skipped cleanly.
    while (std::getline(in, line)) {
        if (line.empty()) {
            continue;
        }

        std::istringstream lineStream(line);
        std::string firstToken;
        if (!(lineStream >> firstToken)) {
            continue;
        }

        // Standard DIMACS comments start with `c`.
        if (firstToken == "c") {
            continue;
        }

        // Some benchmark sets use `%` to mark the logical end of the input.
        if (firstToken == "%") {
            break;
        }

        // Ignore preamble lines until the required `p cnf` header is reached.
        if (!headerFound) {
            if (firstToken != "p") {
                continue;
            }

            std::istringstream header(line);
            std::string p;
            std::string format;
            if (!(header >> p >> format >> formula.numVars >> declaredClauses) ||
                p != "p" ||
                format != "cnf" ||
                formula.numVars < 0 ||
                declaredClauses < 0) {
                throw std::runtime_error("Invalid DIMACS header in file: " + filepath);
            }

            formula.clauses.reserve(declaredClauses);
            headerFound = true;
            continue;
        }

        // After the header, treat the remaining input as a stream of literals.
        std::istringstream lits(line);
        std::string token;
        while (lits >> token) {
            if (token == "%") {
                break;
            }

            int lit = 0;
            try {
                std::size_t parsed = 0;
                lit = std::stoi(token, &parsed);
                if (parsed != token.size()) {
                    throw std::invalid_argument("trailing characters");
                }
            } catch (const std::exception &) {
                throw std::runtime_error("Invalid literal '" + token + "' in file: " + filepath);
            }

            // A zero closes the current clause in DIMACS syntax.
            if (lit == 0) {
                formula.clauses.push_back(currentClause);
                currentClause.clear();
                continue;
            }

            if (std::abs(lit) > formula.numVars) {
                throw std::runtime_error("Literal exceeds declared variable range in file: " + filepath);
            }

            currentClause.push_back(lit);
        }
    }

    if (!headerFound) {
        throw std::runtime_error("Invalid DIMACS file: missing 'p cnf' header.");
    }

    // A trailing unterminated clause indicates invalid DIMACS structure.
    if (!currentClause.empty()) {
        throw std::runtime_error("Invalid DIMACS file: clause missing terminating 0 in " + filepath);
    }

    // The header's clause count must match the number of clauses actually read.
    // A truncated file otherwise parses as a smaller, weaker formula, which can
    // flip an unsatisfiable instance to satisfiable without any visible error:
    // the solver answers a question nobody asked. One benchmark file shipped
    // with this repository (dimacs/dubois/dubois100.cnf, 598 of a declared 800
    // clauses) behaves exactly that way, which is how this check came to exist.
    if (static_cast<int>(formula.clauses.size()) != declaredClauses) {
        throw std::runtime_error(
            "Invalid DIMACS file: header declares " +
            std::to_string(declaredClauses) + " clauses but " +
            std::to_string(formula.clauses.size()) + " were read in " + filepath);
    }

    return formula;
}
