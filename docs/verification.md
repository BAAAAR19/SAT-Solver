# Verification

Five checks stand behind the measurements. Each exists because the failure it
catches is silent — the solver keeps producing plausible numbers either way.

| Check | Script | What it would catch |
| --- | --- | --- |
| Unit tests | `product/bin/test_runner` | logic errors, regressions |
| Model verification | built into the solver | a reported model that does not satisfy the formula |
| Cross-validation | `cross_validate.py` | the two solvers disagreeing; a family returning the wrong satisfiability |
| Reproducibility | `verify_reproducible.py` | statistics that depend on the build rather than the source |
| Behavioural equivalence | `verify_equivalence.sh` | an "optimisation" that silently changed the search |

## 1. Unit tests

```bash
bash product/scripts/build.sh
./product/bin/test_runner          # run from the repository root
```

32 cases, 101 096 assertions. Covers the parser (including malformed input),
both solvers against brute force on small formulas, the resource budget,
determinism, and the tri-state result.

This suite caught a real bug worth recording: the resource budget was wired
into DPLL without passing the conflict count through, so `--max-conflicts` was
accepted on the command line and **silently never fired**. Nothing in the
output revealed it — runs simply ran to completion, exactly as they would if
the limit had been generous. A test asserting that a conflict-limited run
returns "undecided" rather than a verdict found it immediately.

## 2. Model verification

Every satisfying assignment is checked against the formula, clause by clause,
before the solver reports it. The check requires each clause to contain an
**explicitly assigned** true literal, so a partial model that merely fails to
falsify a clause does not pass. The process exits non-zero on failure, so a
bad model cannot pass silently into the data.

The status travels with the result as `model_verified=yes`.

## 3. Cross-validation over complete families

```bash
python3 product/scripts/cross_validate.py --timeout 10 \
    --report documents/paper/crossval.json
```

Runs both solvers over *whole* families rather than the timed sample, and
checks three things: every reported model verifies, the two solvers never
disagree on a verdict they both reach, and no instance contradicts its
family's documented satisfiability.

Latest run: 2 330 instances across 9 families, 4 658 solver runs, 4 414
verified assignments, 2 167 instances decided by both — **0 disagreements, 0
unexpected verdicts**.

The expected-satisfiability check is the one that found the truncated
`dubois100.cnf`, which reported SAT in a family documented as unsatisfiable.
That file is now refused at parse time, and appears in the report as a
correctly-rejected run rather than an anomaly.

Because it records verdicts rather than times, this check is safe to run
alongside other work.

## 4. Reproducibility

```bash
python3 product/scripts/verify_reproducible.py --all
```

Both solvers are deterministic, so re-running an instance must reproduce its
decision, propagation and conflict counts exactly. Runtimes will differ; the
counts must not. Latest run: **476 of 476 rows reproduce exactly**.

This is the control for the fact that a binary gets rebuilt between
measurement and publication. It establishes that the recorded statistics are a
property of the source rather than of one build — which is also what licenses
reporting a median runtime over repeated runs without reporting variance in
the counts.

Timed-out rows are excluded: where a search stops depends on the machine, so
their counts are legitimately not reproducible, and no conclusion rests on
their precise value.

## 5. Behavioural equivalence

```bash
bash product/scripts/verify_equivalence.sh HEAD~1
```

Rebuilds an earlier revision from git and compares the two binaries instance
by instance. Any difference in verdict, decisions or propagations means an
optimisation changed the search and its speedup is not a constant factor.

Latest run: **92 cases, 0 differing.**

The battery covers the fast instances of every family except `SW100-8-7`,
which has to be excluded for a reason worth stating: the reference revision
predates the timeout, so an instance the baseline cannot decide would run
forever — and the baseline decides none of that family.

## Benchmark integrity

CI validates every `.cnf` file on each run: the clause count in the `p cnf`
header must match the number of clauses in the body.

```bash
python3 - <<'PY'
import re, glob
for path in sorted(glob.glob('product/benchmarks/**/*.cnf', recursive=True)):
    text = open(path, errors='replace').read()
    h = re.search(r'^p\s+cnf\s+(\d+)\s+(\d+)', text, re.M)
    if not h:
        print(f'{path}: no header'); continue
    body = text[h.end():]
    cut = body.find('\n%')                 # SATLIB end-of-input marker
    if cut != -1: body = body[:cut]
    n = sum(1 for t in body.split() if t == '0')
    if n != int(h.group(2)):
        print(f'{path}: declares {h.group(2)}, contains {n}')
PY
```

A truncated formula parses as a smaller, weaker formula. Without this check,
the solver answers a different question and reports success.

## What is *not* verified

**UNSAT answers are not independently certified.** The two solvers are
cross-checked against each other and against each family's documented
satisfiability, but neither emits a DRAT proof, so a shared bug could in
principle produce a shared wrong UNSAT. Emitting DRAT and checking it with
`drat-trim` would close this, and is the highest-value addition to the
project.
