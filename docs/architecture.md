# Architecture

How the two solvers are built, what they share, and what is deliberately
missing from each.

## Why they share a code base

A published DPLL solver and a published CDCL solver differ in far more than
their inference rule: different parsers, different clause representations,
watched literals against clause rescanning, a tuned branching heuristic, and
often years more engineering attention. A measured speedup between two such
programs confounds the proof-system question with an engineering-effort
question, and the confound runs in the direction that flatters the theory.

So both solvers here are built from one tree:

| Shared | File |
| --- | --- |
| DIMACS parser | `product/src/dimacs_parser.cpp` |
| Clause and assignment types | `product/include/sat_types.hpp` |
| Resource budget (timeout, conflict limit) | `product/include/solver_budget.hpp` |
| Statistics, CSV schema, model verification | `product/src/main.cpp` |
| Compiler flags | `product/scripts/build.sh` |

**Three differences remain, and they cannot be removed without changing what
is being compared.** The inference rule, the propagation data structure that
rule requires, and the branching and restart policy that accompanies it. A
"DPLL" given watched literals, VSIDS and restarts would no longer be the
object the tree-like resolution correspondence is about.

This is why every runtime is reported alongside **search-step counts** —
nodes, decisions, propagations, conflicts. Those are independent of the
propagation data structure, so when they move together with the runtime the
conclusion does not rest on it.

## The DPLL baseline

`product/src/dpll_solver.cpp` — recursive branching with unit propagation,
pure-literal elimination, and chronological backtracking.

- **Propagation** rescans the clause list until no unit clause remains. This
  is what classical DPLL does; watched literals are a CDCL-era data structure.
- **Branching** scores unassigned variables by weighted occurrence in
  currently unsatisfied clauses, preferring shorter clauses. Static — no
  activity, no phase saving.
- **No restarts.**

### A note on the statistics it reports

DPLL assigns literals two ways, and only one of them is counted as a
propagation:

| Counter | Meaning |
| --- | --- |
| `propagations` | literals assigned by **unit** propagation |
| `pure_literals` | literals assigned by pure-literal elimination |
| `nodes` | recursive search nodes entered — the tree-like refutation size |
| `decisions` | branch *attempts*; a variable tried in both polarities counts twice |
| `conflicts` | nodes closed by a conflict |

Comparing total implied assignments against CDCL therefore means adding
`propagations` and `pure_literals`. The two are kept separate rather than
folded together because CDCL has no pure-literal step, and silently folding
them would make the comparison incomparable in a way that is easy to miss.

`pure_literals` is reported on stdout but deliberately kept out of the shared
CSV schema: it is a DPLL-only quantity, and the schema is appended to across
sweeps lasting hours, so stability matters more.

## The CDCL solver

`product/src/cdcl_solver.cpp` — the main loop of Marques-Silva and Sakallah
with the engineering of Chaff and MiniSat.

| Component | Detail |
| --- | --- |
| Propagation | two watched literals, with a separate binary-clause implication list |
| Conflict analysis | 1-UIP, with self-subsuming clause minimisation |
| Backtracking | non-chronological backjumping |
| Branching | VSIDS, decay 0.95, with phase saving |
| Restarts | Luby sequence, base 100 |
| Clause deletion | LBD-based; keeps LBD ≤ 2 and clauses currently acting as reasons |

Parameters follow MiniSat defaults and are **not tuned**. Decision-heuristic
and restart-policy choices are known to change CDCL's asymptotic behaviour on
some families, so results describe this configuration rather than CDCL in
general.

### Performance work, and how it was validated

Three optimisations were applied, each intended to change constant factors
only:

1. a provably redundant full-formula scan removed from DPLL's propagation loop;
2. CDCL's conflict-analysis scratch buffers reused across conflicts instead of
   allocated per conflict, cleared only on the entries actually touched;
3. clause-database reduction's per-candidate linear scan replaced with a single
   marking pass over the trail's reason links.

"Intended to" is not evidence. `product/scripts/verify_equivalence.sh` rebuilds
any earlier revision and compares the two binaries instance by instance:

```bash
bash product/scripts/verify_equivalence.sh HEAD~1
```

On a 92-case battery the optimised and pre-optimisation binaries agree on the
verdict and on decision and propagation counts **exactly**. Any difference
would mean the optimisation changed the search and the speedup is not a
constant factor.

## The resource budget

`product/include/solver_budget.hpp` gives both solvers the same timeout and
conflict limit, and both return a distinguished `Unknown` when a limit fires.

This matters more than it looks. A solver that returned a timeout as `UNSAT`
would silently fabricate refutations. The tri-state is enforced all the way
out to the CSV, where the status column is `SAT`, `UNSAT`, `TIMEOUT` or
`CONFLICT_LIMIT`.

The clock is polled once every 1024 search steps, so enabling a timeout does
not measurably perturb the cheap-per-node baseline. The cost is that the limit
is approximate: on instances where a single DPLL node means a full clause
scan, 1024 nodes can be several seconds, and the worst overshoot observed
across a 300 s sweep was 2.9%.

## The web layer

```
browser ──HTTP──> Node adapter ──exec──> sat_solver binary
         JSON                  stdout + CSV
```

`product/backend/server.js` wraps the binary as a REST API (`POST /solve`,
`GET /benchmark`, `GET /benchmark-families`, `GET /health`). It passes the
solver's own `--timeout` rather than killing the process, so a timed-out run
still returns the statistics it accumulated.

`product/frontend/` is React + Vite. Numbers are set in a monospaced face with
tabular figures so columns of counts compare by eye, and counts above a
threshold carry a bar whose width is proportional to log₁₀ of the value —
appropriate for a tool whose measurements span nine orders of magnitude.

### One trap in the dev configuration

Vite proxies API routes to the backend by matching `req.url`, **including the
query string**, and a bare prefix key matches more than it looks:

- `'/solve'` also matches the client-side route `/solver`;
- `'^/benchmark$'` misses both `/benchmark-families` and `/benchmark?dataset=…`.

A route that fails to match does not error — it falls through to the SPA
fallback and returns `index.html` with status 200, which the client then fails
to parse as JSON. `vite.config.ts` therefore lists one anchored regex per
backend route, each admitting an optional query string. Keep that list in step
with `server.js`.
