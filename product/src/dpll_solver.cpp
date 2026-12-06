#include "dpll_solver.hpp"
#include <cassert>
#include <cstdlib>
#include <vector>

// Classical DPLL solver with unit propagation, pure literal elimination,
// recursive branching, and explicit backtracking.

// -----------------------------------------------------------------------------
// Literal and clause evaluation helpers
// -----------------------------------------------------------------------------

TruthValue DPLLSolver::literalValue(Literal lit,
                                    const Assignment &assignment) const {
    // Convert the variable assignment into the truth value of the signed literal.
    int var = std::abs(lit);
    TruthValue v = assignment[var];
    if (v == TruthValue::Undefined) return TruthValue::Undefined;

    bool val = (v == TruthValue::True);
    bool litVal = (lit > 0) ? val : !val;
    return litVal ? TruthValue::True : TruthValue::False;
}

bool DPLLSolver::assignLiteral(Literal lit, Assignment &assignment,
                               std::vector<int> &changed) {
    int var = std::abs(lit);
    TruthValue desired = (lit > 0) ? TruthValue::True : TruthValue::False;
    TruthValue current = assignment[var];

    if (current == TruthValue::Undefined) {
        assignment[var] = desired;
        changed.push_back(var);
        return true;
    }

    // Already assigned: accept only the assignment that matches the requested literal.
    return current == desired;
}

bool DPLLSolver::allClausesSatisfied(const CNFFormula &formula,
                                     const Assignment &assignment) const {
    // A CNF formula is satisfied only when every clause has at least one true literal.
    for (const auto &clause : formula.clauses) {
        bool sat = false;
        for (Literal lit : clause) {
            if (literalValue(lit, assignment) == TruthValue::True) {
                sat = true;
                break;
            }
        }
        if (!sat) return false;
    }
    return true;
}

bool DPLLSolver::hasEmptyClause(const CNFFormula &formula,
                                const Assignment &assignment) const {
    // A clause becomes empty when all of its literals evaluate to false.
    for (const auto &clause : formula.clauses) {
        bool anyTrue = false;
        bool anyUndefined = false;

        for (Literal lit : clause) {
            TruthValue lv = literalValue(lit, assignment);
            if (lv == TruthValue::True) {
                anyTrue = true;
                break;
            } else if (lv == TruthValue::Undefined) {
                anyUndefined = true;
            }
        }

        if (!anyTrue && !anyUndefined) {
            return true; // empty clause -> conflict
        }
    }
    return false;
}

// -----------------------------------------------------------------------------
// Simplification steps
// -----------------------------------------------------------------------------

// Repeatedly force assignments implied by clauses with a single open literal.
// Returns false exactly when propagation derives a conflict.
bool DPLLSolver::unitPropagation(const CNFFormula &formula,
                                 Assignment &assignment,
                                 std::vector<int> &changed) {
    // Keep scanning until no new unit clause appears.
    while (true) {
        bool foundUnit = false;

        for (const auto &clause : formula.clauses) {
            bool clauseSat = false;
            int unassignedCount = 0;
            Literal lastUnassigned = 0;

            for (Literal lit : clause) {
                TruthValue lv = literalValue(lit, assignment);
                if (lv == TruthValue::True) {
                    clauseSat = true;
                    break;
                } else if (lv == TruthValue::Undefined) {
                    ++unassignedCount;
                    lastUnassigned = lit;
                }
            }

            if (clauseSat) continue;

            if (unassignedCount == 0) {
                return false; // every literal false -> empty clause
            }

            if (unassignedCount == 1) {
                // Assign the remaining literal required to satisfy the clause.
                if (!assignLiteral(lastUnassigned, assignment, changed)) {
                    return false;
                }
                stats.unitPropagations++;
                foundUnit = true;
                break;
            }
        }

        if (!foundUnit) break;
    }

    // Reaching here means a full pass over the formula found neither a unit
    // clause nor an all-false clause, so no empty clause can be present. The
    // original implementation performed an extra hasEmptyClause() sweep at this
    // point; it provably always returned false and cost one full formula scan
    // per search node, which dominated the baseline's runtime.
    assert(!hasEmptyClause(formula, assignment));
    return true;
}

// Assign literals that appear with only one polarity in the remaining formula.
//
// This step cannot create a conflict. If v is assigned true here then the
// literal -v occurs in no currently-unsatisfied clause, so falsifying it cannot
// empty one; and satisfying further clauses never unsatisfies another. The step
// therefore has no failure mode to report.
void DPLLSolver::pureLiteralElimination(const CNFFormula &formula,
                                        Assignment &assignment,
                                        std::vector<int> &changed) {
    int n = formula.numVars;
    std::vector<bool> pos(n + 1, false);
    std::vector<bool> neg(n + 1, false);

    // Only unsatisfied clauses matter when searching for pure literals.
    for (const auto &clause : formula.clauses) {
        bool clauseSat = false;
        for (Literal lit : clause) {
            if (literalValue(lit, assignment) == TruthValue::True) {
                clauseSat = true;
                break;
            }
        }
        if (clauseSat) continue;

        for (Literal lit : clause) {
            int var = std::abs(lit);
            if (assignment[var] != TruthValue::Undefined) continue;

            if (lit > 0) pos[var] = true;
            else         neg[var] = true;
        }
    }

    for (int v = 1; v <= n; ++v) {
        if (assignment[v] != TruthValue::Undefined) continue;

        if (pos[v] && !neg[v]) {
            const bool ok = assignLiteral(v, assignment, changed);
            assert(ok);
            (void)ok;
            stats.pureLiterals++;
        } else if (!pos[v] && neg[v]) {
            const bool ok = assignLiteral(-v, assignment, changed);
            assert(ok);
            (void)ok;
            stats.pureLiterals++;
        }
    }
}

// -----------------------------------------------------------------------------
// Branching heuristic
// -----------------------------------------------------------------------------

// Prefer variables that still occur often in the unresolved part of the formula.
int DPLLSolver::pickBranchVariable(const CNFFormula &formula,
                                   const Assignment &assignment) const {
    int n = formula.numVars;
    std::vector<double> score(n + 1, 0.0);

    for (const auto &clause : formula.clauses) {
        bool clauseSat = false;

        // Ignore clauses that are already known to be satisfied.
        for (Literal lit : clause) {
            if (literalValue(lit, assignment) == TruthValue::True) {
                clauseSat = true;
                break;
            }
        }
        if (clauseSat) continue;

        // Shorter clauses receive slightly higher weight in the score.
        double weight = 1.0 / (1.0 + clause.size());

        for (Literal lit : clause) {
            int v = std::abs(lit);
            if (assignment[v] == TruthValue::Undefined) {
                score[v] += weight;
            }
        }
    }

    int bestVar = -1;
    double bestScore = -1.0;

    for (int v = 1; v <= n; ++v) {
        if (assignment[v] == TruthValue::Undefined && score[v] > bestScore) {
            bestScore = score[v];
            bestVar = v;
        }
    }

    // Fallback: use the first still-unassigned variable.
    if (bestVar == -1) {
        for (int v = 1; v <= n; ++v) {
            if (assignment[v] == TruthValue::Undefined) return v;
        }
    }

    return bestVar;
}

// -----------------------------------------------------------------------------
// Recursive search
// -----------------------------------------------------------------------------

// Each recursive call simplifies the formula, checks for termination, and branches.
bool DPLLSolver::dpll(const CNFFormula &formula, Assignment &assignment,
                      Budget &budget) {
    stats.nodes++;

    // Abandon the search once the budget is spent. The conflict count must be
    // passed through, or a conflict limit would silently never fire. The flag
    // is checked again in solve(), so the `false` values returned while the
    // recursion unwinds are never reported as a refutation.
    if (budget.exhausted(stats.conflicts)) {
        outOfBudget = true;
        return false;
    }

    std::vector<int> changed;

    // Track assignments made in this frame so they can be undone on backtracking.
    // 1) Unit propagation
    if (!unitPropagation(formula, assignment, changed)) {
        stats.conflicts++;
        for (int v : changed) assignment[v] = TruthValue::Undefined;
        return false;
    }

    // 2) Pure literal elimination
    pureLiteralElimination(formula, assignment, changed);

    // 3) Terminal check. No empty-clause test is needed: propagation already
    //    reported any conflict, and pure literal elimination cannot introduce one.
    if (allClausesSatisfied(formula, assignment)) {
        return true;
    }

    // 4) Improved branching
    // The solver first explores the positive branch and then the negative branch.
    int varToBranch = pickBranchVariable(formula, assignment);
    if (varToBranch == -1) {
        return allClausesSatisfied(formula, assignment);
    }

    //
    // Branch 1: var = True
    //
    {
        std::vector<int> branchChanged;
        stats.decisions++;

        if (!assignLiteral(varToBranch, assignment, branchChanged)) {
            // conflict
        } else if (dpll(formula, assignment, budget)) {
            changed.insert(changed.end(), branchChanged.begin(), branchChanged.end());
            return true;
        }

        for (int v : branchChanged) assignment[v] = TruthValue::Undefined;
        if (outOfBudget) {
            for (int v : changed) assignment[v] = TruthValue::Undefined;
            return false;
        }
    }

    //
    // Branch 2: var = False
    //
    {
        std::vector<int> branchChanged;
        stats.decisions++;

        if (!assignLiteral(-varToBranch, assignment, branchChanged)) {
            // conflict
        } else if (dpll(formula, assignment, budget)) {
            changed.insert(changed.end(), branchChanged.begin(), branchChanged.end());
            return true;
        }

        for (int v : branchChanged) assignment[v] = TruthValue::Undefined;
        if (outOfBudget) {
            for (int v : changed) assignment[v] = TruthValue::Undefined;
            return false;
        }
    }

    // Both branches refuted: this subtree is closed by conflict.
    stats.conflicts++;

    // Backtrack local changes
    for (int v : changed) assignment[v] = TruthValue::Undefined;
    return false;
}

// -----------------------------------------------------------------------------
// Public entry points
// -----------------------------------------------------------------------------

SolveResult DPLLSolver::solve(const CNFFormula &formula,
                              Assignment &assignment,
                              const ResourceLimits &limits) {
    stats = SolverStats{}; // reset stats
    outOfBudget = false;
    assignment.assign(formula.numVars + 1, TruthValue::Undefined);

    Budget budget(limits);
    const bool sat = dpll(formula, assignment, budget);

    if (outOfBudget) {
        return SolveResult::Unknown;
    }
    return sat ? SolveResult::Sat : SolveResult::Unsat;
}

bool DPLLSolver::solve(const CNFFormula &formula, Assignment &assignment) {
    return solve(formula, assignment, ResourceLimits{}) == SolveResult::Sat;
}
