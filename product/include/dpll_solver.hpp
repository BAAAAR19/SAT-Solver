#pragma once
#include "sat_types.hpp"
#include "solver_budget.hpp"
#include <vector>

// Basic statistics for solver performance analysis.
struct SolverStats {
    long long decisions = 0;          // number of branching decisions
    long long unitPropagations = 0;   // number of unit propagations performed
    long long conflicts = 0;          // number of search nodes closed by a conflict
    long long nodes = 0;              // number of recursive search nodes entered

    // Assignments made by pure-literal elimination. These are implied rather
    // than decided, but they are not unit propagations and CDCL has no
    // equivalent step, so they are counted separately: folding them into
    // unitPropagations would make the two solvers' propagation counts
    // incomparable in a way that is easy to miss.
    long long pureLiterals = 0;
};

// Simple DPLL solver with propagation, pure literals, and branching.
//
// The solver deliberately keeps a naive clause representation and rescans the
// formula during propagation. It stands in for classical DPLL -- the tree-like
// resolution proxy -- so its per-node cost is meant to be simple rather than
// competitive.
class DPLLSolver {
public:
    // Solve under an explicit resource budget. Returns Unknown if the budget is
    // exhausted before the instance is decided; `assignment` is only meaningful
    // when the result is Sat.
    SolveResult solve(const CNFFormula &formula,
                      Assignment &assignment,
                      const ResourceLimits &limits);

    // Convenience overload for unbounded search. Returns true if SAT and fills
    // 'assignment' with a satisfying model. 'assignment' will be sized to
    // numVars + 1 (index 0 unused).
    bool solve(const CNFFormula &formula, Assignment &assignment);

    // Expose the collected search statistics for reporting and benchmarking.
    const SolverStats &getStats() const { return stats; }

private:
    SolverStats stats;

    // Set once the resource budget runs out, so the unwinding recursion is not
    // mistaken for a completed refutation.
    bool outOfBudget = false;

    // The recursive search operates on one mutable assignment vector.
    bool dpll(const CNFFormula &formula, Assignment &assignment, Budget &budget);

    // Helper routines for simplification, evaluation, and branching.
    bool unitPropagation(const CNFFormula &formula,
                         Assignment &assignment,
                         std::vector<int> &changed);

    void pureLiteralElimination(const CNFFormula &formula,
                                Assignment &assignment,
                                std::vector<int> &changed);

    bool allClausesSatisfied(const CNFFormula &formula,
                             const Assignment &assignment) const;

    bool hasEmptyClause(const CNFFormula &formula,
                        const Assignment &assignment) const;

    TruthValue literalValue(Literal lit,
                            const Assignment &assignment) const;

    bool assignLiteral(Literal lit,
                       Assignment &assignment,
                       std::vector<int> &changed);

    // Improved branching heuristic based on occurrences in unresolved clauses.
    int pickBranchVariable(const CNFFormula &formula,
                           const Assignment &assignment) const;
};
