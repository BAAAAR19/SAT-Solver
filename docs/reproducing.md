# Reproducing the measurements

Every number in the paper is generated from one CSV by one script. Nothing is
transcribed by hand, so the text and the data cannot disagree — there is only
one copy.

## Requirements

- A C++17 compiler. `product/scripts/build.sh` finds one; on macOS it falls
  back to the Command Line Tools compiler and SDK when the default `c++` is an
  Xcode shim that refuses to run.
- Python 3.9+ with `pandas` and `matplotlib`.
- `tectonic` (or any LaTeX distribution) to typeset the paper.
- Node 18+ only if you want the web interface.

## The short version

```bash
bash product/scripts/build.sh                      # 1. build
python3 product/scripts/gen_ordering.py --min 6 --max 16
python3 product/scripts/gen_crafted.py all         # 2. generate crafted families
bash product/scripts/fetch_benchmarks.sh           # 3. fetch third-party sets
python3 product/scripts/run_benchmarks.py \
    --out product/results/csv/paper_results.csv \
    --timeout 300 --resume                         # 4. measure (hours)
python3 product/scripts/cross_validate.py --timeout 10 \
    --report documents/paper/crossval.json         # 5. check correctness
python3 product/scripts/verify_reproducible.py --all
bash product/scripts/verify_equivalence.sh HEAD    # 6. check nothing drifted
python3 product/scripts/make_paper_tables.py \
    --csv product/results/csv/paper_results.csv    # 7. regenerate tables
python3 product/scripts/check_paper.py             # 8. lint the paper
cd documents/paper && tectonic -X compile main.tex # 9. typeset
```

`make bench`, `make tables` and `make paper` wrap steps 4, 7 and 9.

## Step 4 in detail: the sweep

A full sweep takes several hours, most of it spent in timeouts. `--resume`
skips `(solver, instance)` pairs already present in the output CSV, so it is
restartable and can be run family by family:

```bash
python3 product/scripts/run_benchmarks.py --families tseitin chessboard \
    --out product/results/csv/paper_results.csv --timeout 300 --resume
```

Useful options:

| Option | Meaning |
| --- | --- |
| `--timeout <sec>` | wall-clock budget per run, enforced inside the solver |
| `--solvers dpll cdcl` | which solvers to run |
| `--families …` | restrict to named families |
| `--flat-limit`, `--uf-limit`, `--sw-limit`, `--beijing-limit` | sample sizes for the large families |

Samples from the large families are drawn with a fixed seed, so the selection
is reproducible.

### Timing hygiene

Run the sweep as the only significant process. The correctness checks (step 5)
record verdicts rather than times and are safe to run alongside; a second
*timing* run is not.

Each instance is re-timed until two seconds of measurement have accrued or
five runs have completed, and the median is reported; expensive instances are
measured once, since their runtimes are orders of magnitude above the noise
floor. Every row records how many runs it summarises.

## What the output looks like

One CSV, one row per `(solver, instance)`:

```text
solver,instance,num_vars,num_clauses,status,time_ms,time_ms_min,time_ms_max,
decisions,propagations,conflicts,learned_clauses,restarts,nodes,
timeout_s,runs,model_verified
```

`status` is `SAT`, `UNSAT`, `TIMEOUT` or `CONFLICT_LIMIT`. Timed-out rows are
kept, not dropped — they are the result.

## Step 7 in detail: generating the paper

`make_paper_tables.py` reads the CSV and writes:

| Output | Contents |
| --- | --- |
| `documents/paper/tables/numbers.tex` | ~220 `\newcommand` macros, one per in-text figure |
| `documents/paper/tables/*.tex` | one booktabs table per family |
| `documents/paper/figures/*.pdf` | log-scale scaling plots |

`main.tex` contains no measured numbers of its own, only macro references.
Run `check_paper.py` before typesetting: it catches a macro the text uses but
the generator no longer emits — which LaTeX would otherwise report as an
undefined control sequence far from the cause — and over-escaped row breaks in
a generated table.

## Expected results

If your run differs materially from these, something is wrong:

| Family | DPLL | CDCL |
| --- | --- | --- |
| `ordering` | exponential, times out from n = 12 | polynomial-looking, n = 16 in ~154 ms |
| `tseitin` | exponential, base ≈ 1.38 | exponential, base ≈ 1.14 |
| `pigeonhole` | n = 10 in ~35 s | slower than DPLL throughout; times out at n = 10 |
| `chessboard` | times out from 10×10 | reaches 14×14 |
| `random3sat` | — | difficulty peaks at ratio 4.26 |

Absolute runtimes depend on the machine. Every claim in the paper rests on
ratios and orders of magnitude rather than absolute figures, and the
search-step counts should match exactly — that is what
`verify_reproducible.py` checks.
