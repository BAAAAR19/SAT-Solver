#include "cdcl_solver.hpp"

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <limits>

// Conflict-Driven Clause Learning solver with watched literals, restarts,
// activity-based branching, and clause database reduction.
namespace {

// Evaluate one literal against the current partial assignment.
TruthValue evalLiteral(Literal lit, const Assignment &assignment) {
    const int var = std::abs(lit);
    const TruthValue value = assignment[var];
    if (value == TruthValue::Undefined) {
        return TruthValue::Undefined;
    }

    const bool isTrue = (value == TruthValue::True);
    const bool satisfied = (lit > 0) ? isTrue : !isTrue;
    return satisfied ? TruthValue::True : TruthValue::False;
}

// Standard Luby restart sequence used to scale restart intervals over time.
long long luby(long long y, int x) {
    int size = 1;
    int seq = 0;

    while (size < x + 1) {
        size = (2 * size) + 1;
        ++seq;
    }

    while (size - 1 != x) {
        size = (size - 1) / 2;
        --seq;
        x %= size;
    }

    long long value = 1;
    while (seq-- > 0) {
        value *= y;
    }
    return value;
}

} // namespace

// -----------------------------------------------------------------------------
// Top-level solving flow
// -----------------------------------------------------------------------------

SolveResult CDCLSolver::solve(const CNFFormula &formula,
                              Assignment &outAssignment,
                              const ResourceLimits &limits) {
    stats = CDCLStats{};
    initialize(formula);

    Budget budget(limits);

    // Restarts and clause reduction keep the search responsive on harder inputs.
    const long long restartBase = 100;
    int restartIteration = 1;
    long long restartBudget = restartBase * luby(2, restartIteration);
    long long conflictsSinceRestart = 0;

    long long reductionInterval =
        std::max<long long>(256, static_cast<long long>(formula.clauses.size()) / 2);
    long long nextReduction = reductionInterval;

    // An empty top-level clause means the instance is already inconsistent.
    for (const ClauseRecord &record : clauses) {
        if (!record.deleted && record.clause.empty()) {
            stats.conflicts++;
            return SolveResult::Unsat;
        }
    }

    int conflictClauseIdx = -1;

    while (true) {
        // Give up once the run exceeds its budget. Reporting Unknown here is
        // what keeps a timeout from being recorded as a refutation.
        if (budget.exhausted(stats.conflicts)) {
            return SolveResult::Unknown;
        }

        if (!propagate(conflictClauseIdx)) {
            stats.conflicts++;
            ++conflictsSinceRestart;

            if (currentDecisionLevel == 0) {
                return SolveResult::Unsat;
            }

            // Conflict analysis produces one learned clause and a backtrack level.
            Clause learnedClause;
            int backtrackLevel = 0;
            analyzeConflict(conflictClauseIdx, learnedClause, backtrackLevel);

            if (learnedClause.empty()) {
                return SolveResult::Unsat;
            }

            decayVariableActivity();
            decayClauseActivity();

            const int learnedClauseIdx = addClause(learnedClause);
            ClauseRecord &record = clauses[learnedClauseIdx];
            record.learned = true;
            record.lbd = computeLBD(learnedClause);
            bumpClauseActivity(learnedClauseIdx);
            stats.learnedClauses++;
            stats.learnedLiterals += static_cast<long long>(learnedClause.size());

            backtrack(backtrackLevel);
            if (!enqueue(learnedClause[0], learnedClauseIdx)) {
                return SolveResult::Unsat;
            }

            if (stats.learnedClauses >= nextReduction) {
                reduceClauseDatabase();
                reductionInterval += std::max<long long>(128, reductionInterval / 4);
                nextReduction += reductionInterval;
            }
            continue;
        }

        // Periodic restarts help the solver escape unproductive regions of the search space.
        if (currentDecisionLevel > 0 && conflictsSinceRestart >= restartBudget) {
            backtrack(0);
            conflictsSinceRestart = 0;
            ++restartIteration;
            restartBudget = restartBase * luby(2, restartIteration);
            stats.restarts++;
            continue;
        }

        // If no variable is left to branch on, the current assignment is complete.
        const int var = pickBranchVariable();
        if (var == -1) {
            outAssignment = assignment;
            return SolveResult::Sat;
        }

        newDecisionLevel();
        stats.decisions++;

        const Literal decisionLit = (phasePreference[var] >= 0) ? var : -var;
        if (!enqueue(decisionLit, -1)) {
            return SolveResult::Unsat;
        }
    }
}

bool CDCLSolver::solve(const CNFFormula &formula, Assignment &outAssignment) {
    // Named outAssignment, not assignment: the class has a member of that name
    // holding the solver's own working trail, and a parameter shadowing it here
    // reads as though the two were the same vector.
    return solve(formula, outAssignment, ResourceLimits{}) == SolveResult::Sat;
}

// -----------------------------------------------------------------------------
// Initialisation and clause insertion
// -----------------------------------------------------------------------------

void CDCLSolver::initialize(const CNFFormula &formula) {
    numVars = formula.numVars;

    // Reset all solver state so one solver instance can handle fresh inputs safely.
    clauses.clear();
    watchesPos.assign(numVars + 1, {});
    watchesNeg.assign(numVars + 1, {});
    binaryImplications.assign(2 * (numVars + 1), {});
    assignment.assign(numVars + 1, TruthValue::Undefined);
    decisionLevel.assign(numVars + 1, 0);
    reason.assign(numVars + 1, -1);

    currentDecisionLevel = 0;
    trail.clear();
    trailLimits.clear();
    propagationHead = 0;

    variableActivity.assign(numVars + 1, 0.0);
    phasePreference.assign(numVars + 1, 1);
    activityIncrement = 1.0;
    activityDecay = 0.95;
    clauseActivityIncrement = 1.0;
    clauseActivityDecay = 0.999;

    // Conflict-analysis scratch space. `seen` and `inLearnedClause` are left
    // all-zero between conflicts; each analysis clears exactly the entries it set.
    seen.assign(numVars + 1, 0);
    seenStack.clear();
    inLearnedClause.assign(numVars + 1, 0);
    inLearnedStack.clear();
    lbdStamp.assign(numVars + 2, 0);
    lbdGeneration = 0;
    lockedClause.clear();
    minimizedClause.clear();

    std::vector<int> positiveCount(numVars + 1, 0);
    std::vector<int> negativeCount(numVars + 1, 0);
    std::vector<int> clauseMarks(numVars + 1, 0);
    Clause normalizedClause;

    clauses.reserve(formula.clauses.size() * 2 + 32);

    // Normalise clauses before storing them in the watched-literal structure.
    for (const Clause &rawClause : formula.clauses) {
        normalizedClause.clear();
        bool tautology = false;

        for (Literal lit : rawClause) {
            const int var = std::abs(lit);
            const int sign = (lit > 0) ? 1 : -1;

            if (clauseMarks[var] == sign) {
                continue;
            }
            if (clauseMarks[var] == -sign) {
                tautology = true;
                break;
            }

            clauseMarks[var] = sign;
            normalizedClause.push_back(lit);
        }

        for (Literal lit : normalizedClause) {
            clauseMarks[std::abs(lit)] = 0;
        }

        // Tautological clauses are always true, so they can be dropped.
        if (tautology) {
            continue;
        }

        const Clause &clause = normalizedClause;
        // Shorter clauses contribute slightly more to the initial activity score.
        const double weight =
            clause.empty() ? 1.0 : std::pow(2.0, -static_cast<int>(clause.size()));

        for (Literal lit : clause) {
            const int var = std::abs(lit);
            variableActivity[var] += weight;
            if (lit > 0) {
                positiveCount[var]++;
            } else {
                negativeCount[var]++;
            }
        }

        const int clauseIdx = addClause(clause);
        // Unit clauses are queued immediately at decision level zero.
        if (clause.size() == 1) {
            enqueue(clause[0], clauseIdx);
        }
    }

    for (int var = 1; var <= numVars; ++var) {
        phasePreference[var] = (positiveCount[var] >= negativeCount[var]) ? 1 : -1;
    }
}

int CDCLSolver::addClause(const Clause &clause) {
    ClauseRecord record;
    record.clause = clause;
    record.watch1 = clause.empty() ? -1 : 0;
    record.watch2 = clause.empty() ? -1 : (clause.size() > 1 ? 1 : 0);
    record.lbd = 0;
    record.activity = 0.0;
    record.learned = false;
    record.deleted = false;

    const int clauseIdx = static_cast<int>(clauses.size());
    clauses.push_back(std::move(record));

    const ClauseRecord &stored = clauses[clauseIdx];
    if (stored.watch1 == -1) {
        return clauseIdx;
    }

    // Binary clauses are stored separately for faster implication lookups.
    if (stored.clause.size() == 2) {
        binaryListForLiteral(-stored.clause[0]).push_back({stored.clause[1], clauseIdx});
        binaryListForLiteral(-stored.clause[1]).push_back({stored.clause[0], clauseIdx});
        return clauseIdx;
    }

    watchListForLiteral(stored.clause[stored.watch1]).push_back(clauseIdx);
    if (stored.watch2 != stored.watch1) {
        watchListForLiteral(stored.clause[stored.watch2]).push_back(clauseIdx);
    }

    return clauseIdx;
}

// -----------------------------------------------------------------------------
// Trail management and branching
// -----------------------------------------------------------------------------

bool CDCLSolver::enqueue(Literal lit, int fromClauseIdx) {
    const int var = std::abs(lit);
    const TruthValue desired = (lit > 0) ? TruthValue::True : TruthValue::False;
    const TruthValue current = assignment[var];

    if (current != TruthValue::Undefined) {
        return current == desired;
    }

    assignment[var] = desired;
    decisionLevel[var] = currentDecisionLevel;
    reason[var] = fromClauseIdx;
    phasePreference[var] = (lit > 0) ? 1 : -1;
    trail.push_back(lit);
    return true;
}

void CDCLSolver::newDecisionLevel() {
    ++currentDecisionLevel;
    trailLimits.push_back(static_cast<int>(trail.size()));
}

void CDCLSolver::backtrack(int level) {
    if (level < 0) {
        level = 0;
    }
    if (level > currentDecisionLevel) {
        level = currentDecisionLevel;
    }

    int targetTrailSize = static_cast<int>(trail.size());
    if (level < static_cast<int>(trailLimits.size())) {
        targetTrailSize = trailLimits[level];
    }

    // Remove assignments above the target decision level from the trail.
    for (int i = static_cast<int>(trail.size()) - 1; i >= targetTrailSize; --i) {
        const int var = std::abs(trail[i]);
        assignment[var] = TruthValue::Undefined;
        decisionLevel[var] = 0;
        reason[var] = -1;
    }

    trail.resize(targetTrailSize);
    trailLimits.resize(level);
    currentDecisionLevel = level;
    propagationHead = targetTrailSize;
}

int CDCLSolver::pickBranchVariable() const {
    int bestVar = -1;
    double bestActivity = -1.0;

    for (int var = 1; var <= numVars; ++var) {
        if (assignment[var] != TruthValue::Undefined) {
            continue;
        }

        if (variableActivity[var] > bestActivity) {
            bestActivity = variableActivity[var];
            bestVar = var;
        }
    }

    return bestVar;
}

// -----------------------------------------------------------------------------
// Activity maintenance
// -----------------------------------------------------------------------------

void CDCLSolver::bumpVariableActivity(int var) {
    variableActivity[var] += activityIncrement;

    if (variableActivity[var] > 1e100) {
        for (int v = 1; v <= numVars; ++v) {
            variableActivity[v] *= 1e-100;
        }
        activityIncrement *= 1e-100;
    }
}

void CDCLSolver::decayVariableActivity() {
    activityIncrement /= activityDecay;
}

void CDCLSolver::bumpClauseActivity(int clauseIdx) {
    if (clauseIdx < 0 || clauseIdx >= static_cast<int>(clauses.size())) {
        return;
    }

    ClauseRecord &record = clauses[clauseIdx];
    record.activity += clauseActivityIncrement;

    if (record.activity > 1e20) {
        for (ClauseRecord &clause : clauses) {
            clause.activity *= 1e-20;
        }
        clauseActivityIncrement *= 1e-20;
    }
}

void CDCLSolver::decayClauseActivity() {
    clauseActivityIncrement /= clauseActivityDecay;
}

// -----------------------------------------------------------------------------
// Watch-list helpers and propagation
// -----------------------------------------------------------------------------

std::vector<int> &CDCLSolver::watchListForLiteral(Literal lit) {
    const int var = std::abs(lit);
    return (lit > 0) ? watchesPos[var] : watchesNeg[var];
}

int CDCLSolver::literalIndex(Literal lit) const {
    const int var = std::abs(lit);
    return 2 * var + ((lit < 0) ? 1 : 0);
}

std::vector<CDCLSolver::BinaryImplication> &CDCLSolver::binaryListForLiteral(Literal lit) {
    return binaryImplications[literalIndex(lit)];
}

bool CDCLSolver::propagate(int &conflictClauseIdx) {
    conflictClauseIdx = -1;

    // Advance through the trail and process both binary implications and watched clauses.
    while (propagationHead < static_cast<int>(trail.size())) {
        const Literal lit = trail[propagationHead++];

        std::vector<BinaryImplication> &binaryList = binaryListForLiteral(lit);
        for (const BinaryImplication &implication : binaryList) {
            const TruthValue impliedValue = evalLiteral(implication.implied, assignment);
            if (impliedValue == TruthValue::False) {
                conflictClauseIdx = implication.clauseIdx;
                return false;
            }
            if (impliedValue == TruthValue::Undefined) {
                if (!enqueue(implication.implied, implication.clauseIdx)) {
                    conflictClauseIdx = implication.clauseIdx;
                    return false;
                }
                stats.propagations++;
            }
        }

        // Clauses watching the negation of the new literal may need to move a watch.
        std::vector<int> &watchList = watchListForLiteral(-lit);
        int i = 0;

        while (i < static_cast<int>(watchList.size())) {
            const int clauseIdx = watchList[i];
            ClauseRecord &record = clauses[clauseIdx];

            if (record.deleted) {
                watchList[i] = watchList.back();
                watchList.pop_back();
                continue;
            }

            int falseWatch = -1;
            int otherWatch = -1;

            if (record.clause[record.watch1] == -lit) {
                falseWatch = record.watch1;
                otherWatch = record.watch2;
            } else if (record.clause[record.watch2] == -lit) {
                falseWatch = record.watch2;
                otherWatch = record.watch1;
            } else {
                ++i;
                continue;
            }

            const Literal otherLit = record.clause[otherWatch];
            const TruthValue otherValue = evalLiteral(otherLit, assignment);
            if (otherValue == TruthValue::True) {
                ++i;
                continue;
            }

            bool movedWatch = false;
            for (int k = 0; k < static_cast<int>(record.clause.size()); ++k) {
                if (k == record.watch1 || k == record.watch2) {
                    continue;
                }

                const Literal candidate = record.clause[k];
                if (evalLiteral(candidate, assignment) == TruthValue::False) {
                    continue;
                }

                if (falseWatch == record.watch1) {
                    record.watch1 = k;
                } else {
                    record.watch2 = k;
                }

                watchList[i] = watchList.back();
                watchList.pop_back();
                watchListForLiteral(candidate).push_back(clauseIdx);
                movedWatch = true;
                break;
            }

            if (movedWatch) {
                continue;
            }

            if (otherValue == TruthValue::Undefined) {
                if (!enqueue(otherLit, clauseIdx)) {
                    conflictClauseIdx = clauseIdx;
                    return false;
                }
                stats.propagations++;
                ++i;
            } else {
                conflictClauseIdx = clauseIdx;
                return false;
            }
        }
    }

    return true;
}

// -----------------------------------------------------------------------------
// Clause quality and database reduction
// -----------------------------------------------------------------------------

// Literal Block Distance: the number of distinct decision levels in a clause.
// A generation stamp replaces the per-call level vector the original used, so
// no allocation happens on the conflict path.
int CDCLSolver::computeLBD(const Clause &clause) {
    if (clause.empty()) {
        return 0;
    }

    ++lbdGeneration;
    int count = 0;

    for (Literal lit : clause) {
        const int level = decisionLevel[std::abs(lit)];
        if (level >= 0 &&
            level <= currentDecisionLevel &&
            lbdStamp[level] != lbdGeneration) {
            lbdStamp[level] = lbdGeneration;
            ++count;
        }
    }

    return count;
}

void CDCLSolver::reduceClauseDatabase() {
    // Mark every clause that is currently the reason for an assigned variable.
    // One pass over the variables replaces the original per-candidate scan,
    // which made each reduction quadratic in the size of the formula.
    lockedClause.assign(clauses.size(), 0);
    for (int var = 1; var <= numVars; ++var) {
        const int reasonIdx = reason[var];
        if (reasonIdx >= 0 && reasonIdx < static_cast<int>(lockedClause.size())) {
            lockedClause[reasonIdx] = 1;
        }
    }

    std::vector<int> candidates;
    candidates.reserve(clauses.size());

    for (int clauseIdx = 0; clauseIdx < static_cast<int>(clauses.size()); ++clauseIdx) {
        const ClauseRecord &record = clauses[clauseIdx];
        if (!record.learned || record.deleted || record.clause.size() <= 2) {
            continue;
        }
        if (record.lbd <= 2 || lockedClause[clauseIdx]) {
            continue;
        }
        candidates.push_back(clauseIdx);
    }

    if (candidates.size() < 32) {
        return;
    }

    std::sort(candidates.begin(), candidates.end(), [&](int lhs, int rhs) {
        const ClauseRecord &a = clauses[lhs];
        const ClauseRecord &b = clauses[rhs];
        if (a.lbd != b.lbd) {
            return a.lbd < b.lbd;
        }
        if (a.activity != b.activity) {
            return a.activity > b.activity;
        }
        return a.clause.size() < b.clause.size();
    });

    // Remove the weaker half of the eligible learned clauses.
    for (std::size_t i = candidates.size() / 2; i < candidates.size(); ++i) {
        ClauseRecord &record = clauses[candidates[i]];
        record.deleted = true;
        record.clause.clear();
        record.watch1 = -1;
        record.watch2 = -1;
    }

    stats.reductions++;
}

// -----------------------------------------------------------------------------
// Conflict analysis
// -----------------------------------------------------------------------------

void CDCLSolver::analyzeConflict(int conflictClauseIdx,
                                 Clause &learnedClause,
                                 int &backtrackLevel) {
    learnedClause.clear();
    learnedClause.push_back(0);

    seenStack.clear();
    int openCount = 0;
    int trailIndex = static_cast<int>(trail.size()) - 1;
    Literal pivot = 0;
    int clauseIdx = conflictClauseIdx;

    // Derive a first-UIP style learned clause by walking backwards through reasons.
    while (true) {
        bumpClauseActivity(clauseIdx);
        const Clause &clause = clauses[clauseIdx].clause;

        for (Literal lit : clause) {
            const int var = std::abs(lit);
            if (var == std::abs(pivot) || seen[var] || decisionLevel[var] == 0) {
                continue;
            }

            seen[var] = 1;
            seenStack.push_back(var);
            bumpVariableActivity(var);

            if (decisionLevel[var] == currentDecisionLevel) {
                ++openCount;
            } else {
                learnedClause.push_back(lit);
            }
        }

        do {
            pivot = trail[trailIndex--];
        } while (!seen[std::abs(pivot)]);

        const int pivotVar = std::abs(pivot);
        seen[pivotVar] = 0;
        --openCount;

        if (openCount <= 0) {
            learnedClause[0] = -pivot;
            break;
        }

        clauseIdx = reason[pivotVar];
        if (clauseIdx == -1) {
            learnedClause[0] = -pivot;
            break;
        }
    }

    // Restore the shared buffer by clearing only the variables this conflict touched.
    for (int var : seenStack) {
        seen[var] = 0;
    }
    seenStack.clear();

    // Perform a light clause minimisation pass using existing reason clauses.
    if (learnedClause.size() > 2) {
        inLearnedStack.clear();
        for (Literal lit : learnedClause) {
            const int var = std::abs(lit);
            if (!inLearnedClause[var]) {
                inLearnedClause[var] = 1;
                inLearnedStack.push_back(var);
            }
        }

        minimizedClause.clear();
        minimizedClause.reserve(learnedClause.size());
        minimizedClause.push_back(learnedClause[0]);

        for (int i = 1; i < static_cast<int>(learnedClause.size()); ++i) {
            const Literal lit = learnedClause[i];
            const int var = std::abs(lit);
            const int reasonIdx = reason[var];

            bool removable = (reasonIdx != -1);
            if (removable) {
                for (Literal reasonLit : clauses[reasonIdx].clause) {
                    const int reasonVar = std::abs(reasonLit);
                    if (reasonVar == var) {
                        continue;
                    }
                    if (decisionLevel[reasonVar] > 0 && !inLearnedClause[reasonVar]) {
                        removable = false;
                        break;
                    }
                }
            }

            if (!removable) {
                minimizedClause.push_back(lit);
            }
        }

        for (int var : inLearnedStack) {
            inLearnedClause[var] = 0;
        }
        inLearnedStack.clear();

        learnedClause.swap(minimizedClause);
    }

    backtrackLevel = 0;
    int highestIndex = -1;

    for (int i = 1; i < static_cast<int>(learnedClause.size()); ++i) {
        const int level = decisionLevel[std::abs(learnedClause[i])];
        if (level > backtrackLevel) {
            backtrackLevel = level;
            highestIndex = i;
        }
    }

    if (highestIndex > 1) {
        std::swap(learnedClause[1], learnedClause[highestIndex]);
    }
}
