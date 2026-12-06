#pragma once
#include <vector>

// Three-valued logic for partial assignments.
enum class TruthValue {
    Undefined = -1,
    False     = 0,
    True      = 1
};

// Literals are encoded as integers:
//  +x  -> variable x
//  -x  -> negation of variable x
using Literal = int;
using Clause  = std::vector<Literal>;

// A CNF formula is stored as a list of clauses over numbered variables.
// This simple representation is shared by the parser, solvers, and tests.
struct CNFFormula {
    int numVars = 0;
    std::vector<Clause> clauses;
};

// Assignment is indexed from 1..numVars (index 0 unused).
using Assignment = std::vector<TruthValue>;
