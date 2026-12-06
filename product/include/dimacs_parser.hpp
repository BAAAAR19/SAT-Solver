#pragma once
#include <string>
#include "sat_types.hpp"

// Small parser wrapper for loading DIMACS CNF benchmark files.
class DIMACSParser {
public:
    // Parse one DIMACS file and return the corresponding CNF representation.
    static CNFFormula parseFile(const std::string &filepath);
};
