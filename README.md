<div align="center">

# SAT-Solver

### Same formula, two proof systems.

**DPLL and CDCL on one C++17 code base.**
A measured test of what propositional proof complexity predicts about clause learning.

[![CI](https://github.com/BAAAAR19/SAT-Solver/actions/workflows/ci.yml/badge.svg)](https://github.com/BAAAAR19/SAT-Solver/actions/workflows/ci.yml)
![C++](https://img.shields.io/badge/C%2B%2B-17-00599C?logo=cplusplus&logoColor=white)
![TypeScript](https://img.shields.io/badge/web_UI-TypeScript-3178C6?logo=typescript&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-23a67a)

[Quick start](#quick-start) · [Architecture](docs/architecture.md) · [Benchmarks](docs/benchmarks.md) · [Reproducing](docs/reproducing.md) · [Verification](docs/verification.md) · [Paper](documents/paper/)

</div>

> [!IMPORTANT]
> Results describe **this** CDCL configuration: no preprocessing, untuned MiniSat-default parameters, and no DRAT proofs. See [Known limitations](#known-limitations).

Two complete SAT solvers in C++17 — a classical **DPLL** and a **CDCL** — built
on a shared parser, clause representation, instrumentation and timeout, so that
where they differ you can say which part of the algorithm is responsible.
Plus a benchmark harness, a set of crafted formula generators, and a web
interface for driving both.

The question the project exists to answer: **propositional proof complexity
predicts when clause learning should help. Does it?**

```
┌ PHP⁹   pigeonhole, 90 vars ─────────── both proof systems hard ─┐
│   DPLL    UNSAT        2 857 ms                                 │
│   CDCL    UNSAT       20 043 ms      ← 7× slower, 5× fewer steps│
├ LOP₁₃  ordering principle, 156 vars ─ tree-like ≫ general ──────┤
│   DPLL    no verdict     > 300 s                                │
│   CDCL    UNSAT            49 ms     ← wins by the whole budget │
└─────────────────────────────────────────────────────────────────┘
```

Same two solvers, two crafted unsatisfiable formulas, opposite outcomes. The
difference is not size or density — it is whether general resolution admits a
shorter refutation than tree-like resolution.

---

## Contents

| | |
| --- | --- |
| [Quick start](#quick-start) | Build, test, run in about a minute |
| [What this measures](#what-this-measures) | The three regimes, and the finding |
| [Documentation](docs/) | Architecture, benchmarks, reproducing the paper |
| [The paper](documents/paper/) | Preprint source; every number generated from the data |

---

## How it works

```mermaid
flowchart LR
    A[DIMACS CNF] --> B[Shared parser and clause representation]
    B --> C[DPLL: tree-like resolution]
    B --> D[CDCL: general resolution]
    C --> E[Shared instrumentation and timeout]
    D --> E
    E --> F[Status, search counts, verified model]
```

---

## Quick start

```bash
# 1. Build the solver and the test runner
bash product/scripts/build.sh

# 2. Run the test suite (from the repository root)
./product/bin/test_runner

# 3. Solve something
./product/bin/sat_solver --cdcl product/benchmarks/crafted/ordering/ordering12.cnf
```

```text
UNSAT (CDCL)
status=UNSAT time_ms=17.698 decisions=4255 propagations=70591 conflicts=3269 \
learned_clauses=3268 restarts=6 runs=1 model_verified=n/a
```

Three things about that output line are deliberate:

- **`status`** is `SAT`, `UNSAT`, `TIMEOUT` or `CONFLICT_LIMIT`. A run that
  exhausts its budget never reports a verdict it did not reach.
- **`time_ms`** is a median over repeated runs at microsecond resolution.
- **`model_verified`** is `yes` only after every clause has been checked
  against the reported assignment. The process exits non-zero if that fails.

### The web interface

```bash
bash product/scripts/build.sh
cd product/backend  && npm install && npm start     # http://localhost:8000
cd product/frontend && npm install && npm run dev   # http://localhost:5173
```

Paste a formula and read the search back, or run a whole family and compare
the two solvers across it. Runtimes are shown at microsecond resolution, and a
run that exhausts its budget reports the search it completed rather than
nothing at all.

![The benchmark dashboard, comparing DPLL and CDCL across the mutilated
chessboard family on a logarithmic axis](docs/images/dashboard.png)

<details>
<summary>More screenshots</summary>

**Overview** — the headline finding, as measured.

![Overview page](docs/images/overview.png)

**Interactive solver** — every satisfying assignment is checked against the
formula before it is shown.

![Interactive solver page](docs/images/solver.png)

</details>

---

## What this measures

A complete solver's run on an unsatisfiable formula *is* a refutation, so it
cannot be shorter than the shortest refutation its inference rules can express.
That links each algorithm to a proof system:

| Solver | Proof system | Consequence |
| --- | --- | --- |
| DPLL | tree-like resolution | its search tree is a tree-like refutation |
| CDCL | general (DAG-like) resolution | retained clauses can be reused |

General resolution is exponentially stronger than tree-like on some families,
so CDCL should be exponentially faster there — and no faster where both are
exponentially hard. Measuring that across 290 instances gives three regimes:

**1. General resolution much shorter → CDCL wins outright.**
On the linear ordering principle, DPLL's search effort is best fit by an
exponential (R² = 0.998) and CDCL's by a *polynomial* (R² = 0.992). DPLL times
out from n = 12; CDCL reaches n = 16 in 154 ms.

**2. Both systems exponentially hard → the outcome is decided by constants.**
This is the part a textbook summary gets wrong. On Tseitin formulas over
expanders, *both* solvers fit exponentials — bases 1.38 and 1.14 — and CDCL
wins comfortably. On pigeonhole, also hard for both, CDCL **loses**, by a
factor that widens with instance size, while performing fewer search steps. A
hardness theorem covering both proof systems rules out a *separation*; it does
not say which solver is faster.

**3. Satisfiable instances → a constant factor.**
No refutation is built, so resolution bounds are silent. The gap is small
except where CDCL's branching heuristic and restarts find a model that the
restart-free baseline never reaches.

### Two benchmark traps worth knowing

Both produce plausible-looking numbers for the wrong question, and neither
announces itself:

- **SATLIB's `par*` instances are not Tseitin parity formulas.** They are
  Crawford's **satisfiable** parity-*learning* problems. No refutation is
  constructed, so they cannot exhibit the tree-like/general separation they are
  sometimes cited for. Real Tseitin formulas are generated here, under
  `product/benchmarks/crafted/tseitin/`.
- **`dubois100.cnf` as distributed is truncated** — it declares 800 clauses and
  contains 598, and the missing constraints make it *satisfiable* in a family
  that is otherwise uniformly unsatisfiable. The parser now rejects any file
  whose header disagrees with its body.

---

## Layout

```text
product/
├── src/              C++17 solvers, parser, CLI
├── include/          headers, incl. the shared resource budget
├── tests/            Catch2 suite — 32 cases, 101k assertions
├── scripts/          build, generators, harness, verification, plots
├── benchmarks/
│   ├── crafted/      generated here; satisfiability known by construction
│   ├── dimacs/       samples; full sets via fetch_benchmarks.sh
│   ├── satlib/       samples
│   └── sat-competition-bejing/
├── backend/          Node adapter wrapping the binary as a REST API
├── frontend/         React + Vite interface
└── results/csv/      the measurement data the paper is built from
documents/paper/      preprint source; all figures generated from the CSV
docs/                 architecture, benchmarks, reproduction
```

Benchmarks: the generated families are complete; the third-party ones ship as
a representative sample with the full sets a download away.

```bash
bash product/scripts/fetch_benchmarks.sh --list   # what is available
bash product/scripts/fetch_benchmarks.sh          # fetch everything
```

---

## CLI

```text
sat_solver [options] <cnf_file>

  --dpll / --cdcl       pick the solver (default: dpll)
  --timeout <sec>       wall-clock limit; 0 means unlimited
  --max-conflicts <n>   conflict limit; 0 means unlimited
  --repeat <n>          time the instance n times, report the median
  --adaptive            re-time cheap instances until 2 s has accrued
  --csv <path>          append one row to a CSV
  --no-model --quiet    suppress the assignment / the human-readable line
```

---

## Documentation

| Document | What it covers |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | How each solver works, what is deliberately absent, and why |
| [docs/benchmarks.md](docs/benchmarks.md) | Every family, what it probes, and how the generated ones are built |
| [docs/reproducing.md](docs/reproducing.md) | Rebuilding every number in the paper from scratch |
| [docs/verification.md](docs/verification.md) | The five checks the results rest on |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Build, test, and the conventions this code follows |

---

## Known limitations

**DPLL** rescans the clause list instead of watching literals, and has neither
an activity-based heuristic nor restarts. That is deliberate — it stands for
*classical* DPLL, and those are CDCL-era techniques — but it means a runtime
comparison mixes three differences at once. Search-step counts are reported
alongside every runtime for that reason: they are independent of the
propagation data structure.

**CDCL** has no preprocessing or inprocessing (no bounded variable elimination,
subsumption or vivification), which is the largest single gap to a
competition-grade solver. Its heuristic parameters follow MiniSat defaults and
are untuned, so results describe this configuration rather than CDCL in
general. `pickBranchVariable` is a linear scan rather than a priority queue.

**Neither** emits DRAT proofs, so UNSAT answers are cross-checked between the
two solvers but not independently certified. SAT answers are self-validating:
every model is checked against its formula.

---

## Licence

[MIT](LICENSE).

Benchmark instances under `product/benchmarks/` that are not in `crafted/`
come from SATLIB, the DIMACS challenge archive and the SAT Competition, and
remain under their original terms.

---

## Author

Aymen Abderrahim Benamour — [@BAAAAR19](https://github.com/BAAAAR19)
BSc Computer Science, Royal Holloway, University of London.
Supervised by Stephen Piddock.
