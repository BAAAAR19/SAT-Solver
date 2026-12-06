#pragma once
#include <vector>
#include <string>
#include "sat_types.hpp"

namespace Utils {

    // These helpers support file-based checks and readable model output.
    // Load a *total* assignment (0/1 per variable) from file.
    // File format example for 3 vars:
    // 1 0 1
    std::vector<bool> loadTotalAssignment(const std::string &filename, int numVars);

    // Evaluate a CNF formula under a total assignment.
    bool evaluateWithTotalAssignment(const CNFFormula &formula,
                                     const std::vector<bool> &assignment);

    // Print a satisfying assignment in a human-readable form.
    void printModel(const Assignment &assignment);
}
