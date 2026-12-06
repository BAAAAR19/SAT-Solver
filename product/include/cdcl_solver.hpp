#pragma once

#include "sat_types.hpp"
#include "solver_budget.hpp"

#include <vector>

struct CDCLStats {
    long long decisions = 0;
    long long propagations = 0;
    long long conflicts = 0;
    long long learnedClauses = 0;
    long long restarts = 0;
    long long learnedLiterals = 0;   // total literals in clauses as learned
    long long reductions = 0;        // clause-database reduction passes
};

// CDCL extends the DPLL core with watched propagation, conflict learning,
// non-chronological backtracking, restarts, and clause database management.
class CDCLSolver {
public:
    // Solve under an explicit resource budget. Returns Unknown if the budget is
    // exhausted before the instance is decided; `assignment` is only meaningful
    // when the result is Sat.
    SolveResult solve(const CNFFormula &formula,
                      Assignment &assignment,
                      const ResourceLimits &limits);

    // Convenience overload for unbounded search.
    bool solve(const CNFFormula &formula, Assignment &outAssignment);

    // Expose the collected statistics for benchmarking and reporting.
    const CDCLStats &getStats() const { return stats; }

private:
    // Each stored clause also tracks watcher and activity metadata.
    struct ClauseRecord {
        Clause clause;
        int watch1 = -1;
        int watch2 = -1;
        int lbd = 0;
        double activity = 0.0;
        bool learned = false;
        bool deleted = false;
    };

    struct BinaryImplication {
        Literal implied = 0;
        int clauseIdx = -1;
    };

    // Core clause database and watcher lists used during propagation.
    int numVars = 0;

    std::vector<ClauseRecord> clauses;
    std::vector<std::vector<int>> watchesPos;
    std::vector<std::vector<int>> watchesNeg;
    std::vector<std::vector<BinaryImplication>> binaryImplications;

    Assignment assignment;
    std::vector<int> decisionLevel;
    std::vector<int> reason;

    int currentDecisionLevel = 0;
    std::vector<Literal> trail;
    std::vector<int> trailLimits;
    int propagationHead = 0;

    // Activity scores guide branching and clause database maintenance.
    std::vector<double> variableActivity;
    std::vector<int> phasePreference;
    double activityIncrement = 1.0;
    double activityDecay = 0.95;
    double clauseActivityIncrement = 1.0;
    double clauseActivityDecay = 0.999;

    // Scratch buffers reused across conflicts. Conflict analysis runs millions
    // of times on the harder instances, so allocating these per call made the
    // allocator a measurable share of the solver's runtime. They are cleared
    // only on the entries actually touched, keeping the cost proportional to
    // the size of the conflict rather than to the number of variables.
    std::vector<char> seen;
    std::vector<int> seenStack;
    std::vector<char> inLearnedClause;
    std::vector<int> inLearnedStack;
    std::vector<int> lbdStamp;
    int lbdGeneration = 0;
    std::vector<char> lockedClause;
    Clause minimizedClause;

    CDCLStats stats;

    // Internal helpers manage propagation, learning, and branching decisions.
    void initialize(const CNFFormula &formula);
    bool propagate(int &conflictClauseIdx);
    int addClause(const Clause &clause);
    bool enqueue(Literal lit, int fromClauseIdx);
    void newDecisionLevel();
    void backtrack(int level);
    int pickBranchVariable() const;

    void bumpVariableActivity(int var);
    void decayVariableActivity();
    void bumpClauseActivity(int clauseIdx);
    void decayClauseActivity();
    int computeLBD(const Clause &clause);
    void reduceClauseDatabase();

    std::vector<int> &watchListForLiteral(Literal lit);
    int literalIndex(Literal lit) const;
    std::vector<BinaryImplication> &binaryListForLiteral(Literal lit);

    void analyzeConflict(int conflictClauseIdx,
                         Clause &learnedClause,
                         int &backtrackLevel);
};
