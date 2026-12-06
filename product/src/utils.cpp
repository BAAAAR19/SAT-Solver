#include "utils.hpp"
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <cstdlib>

namespace Utils {

// Read a full 0/1 assignment from disk for formula checking.
// This helper is used when the executable is asked to verify a known assignment.
std::vector<bool> loadTotalAssignment(const std::string &filename, int numVars) {
    std::ifstream fin(filename);
    if (!fin) {
        throw std::runtime_error("Could not open assignment file: " + filename);
    }

    std::vector<bool> assignment;
    assignment.reserve(numVars);

    int bit;
    while (fin >> bit) {
        if (bit != 0 && bit != 1) {
            throw std::runtime_error("Assignment must contain only 0 or 1.");
        }
        assignment.push_back(bit == 1);
    }

    if (static_cast<int>(assignment.size()) != numVars) {
        throw std::runtime_error("Assignment size doesn't match numVars.");
    }

    return assignment;
}

bool evaluateWithTotalAssignment(const CNFFormula &formula,
                                 const std::vector<bool> &assignment) {
    // The input assignment is total, so each variable must already have a truth value.
    if (static_cast<int>(assignment.size()) != formula.numVars) {
        throw std::runtime_error("Assignment size doesn't match numVars.");
    }

    // Every clause must be satisfied for the whole formula to be true.
    for (const auto &clause : formula.clauses) {
        bool clauseSat = false;
        for (Literal lit : clause) {
            int var = std::abs(lit);
            bool val = assignment[var - 1];
            bool litVal = (lit > 0) ? val : !val;
            if (litVal) {
                clauseSat = true;
                break;
            }
        }
        if (!clauseSat) return false;
    }
    return true;
}

void printModel(const Assignment &assignment) {
    std::cout << "Model:\n";
    // Index 0 is unused, so real variables start at 1.
    // Undefined variables are still printed so the output reflects partial models clearly.
    for (std::size_t v = 1; v < assignment.size(); ++v) {
        auto tv = assignment[v];
        if (tv == TruthValue::True) {
            std::cout << "x" << v << " = true\n";
        } else if (tv == TruthValue::False) {
            std::cout << "x" << v << " = false\n";
        } else {
            std::cout << "x" << v << " = undefined (not needed)\n";
        }
    }
}

} 
