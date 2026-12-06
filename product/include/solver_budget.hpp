#pragma once

#include <chrono>

// Outcome of a single solver run.
//
// `Unknown` is returned when the solver exhausted its resource budget before
// deciding the instance. Keeping it distinct from `Unsat` matters: a solver
// that reports a timeout as UNSAT would silently fabricate refutations, and the
// experimental results in this project depend on telling the two apart.
enum class SolveResult {
    Sat,
    Unsat,
    Unknown
};

// Resource limits applied to one solver run. A value of zero disables the
// corresponding limit, which is the default so that library users and the unit
// tests see unbounded search unless they ask otherwise.
struct ResourceLimits {
    double timeoutSeconds = 0.0;
    long long maxConflicts = 0;
};

// Tracks one run against its limits.
//
// The wall clock is polled only once every `pollInterval` checks. Reading a
// high-resolution clock on every search node would itself dominate the runtime
// of the cheap-per-node DPLL baseline and so distort the very comparison the
// timeout exists to make fair.
class Budget {
public:
    explicit Budget(const ResourceLimits &limits)
        : limits(limits), start(std::chrono::steady_clock::now()) {}

    // Returns true once any configured limit has been reached. `conflicts` is
    // the solver's current conflict count, ignored when no conflict limit is set.
    bool exhausted(long long conflicts = 0) {
        if (expired) {
            return true;
        }

        if (limits.maxConflicts > 0 && conflicts >= limits.maxConflicts) {
            expired = true;
            return true;
        }

        if (limits.timeoutSeconds <= 0.0) {
            return false;
        }

        if (++ticks < pollInterval) {
            return false;
        }
        ticks = 0;

        if (elapsedSeconds() >= limits.timeoutSeconds) {
            expired = true;
        }
        return expired;
    }

    // True when a limit has already been hit, without polling the clock again.
    bool isExpired() const { return expired; }

    double elapsedSeconds() const {
        const std::chrono::duration<double> elapsed =
            std::chrono::steady_clock::now() - start;
        return elapsed.count();
    }

private:
    static constexpr int pollInterval = 1024;

    ResourceLimits limits;
    std::chrono::steady_clock::time_point start;
    int ticks = 0;
    bool expired = false;
};
