# Contributing

## Build and test

```bash
bash product/scripts/build.sh     # solver + test runner
./product/bin/test_runner         # run from the repository root
```

The test suite resolves benchmark paths relative to the repository root, so it
must be run from there.

A `Makefile` wraps the same targets (`make solver`, `make check`, `make
bench`, `make paper`). Note that on macOS `/usr/bin/make` is itself an Xcode
shim and needs the Xcode licence accepted; the build script has no such
dependency.

Both build paths list source files explicitly rather than globbing
`product/src/*.cpp`. A glob picks up stray editor and download artifacts in
that directory and fails with duplicate-symbol link errors.

## Before opening a pull request

```bash
./product/bin/test_runner                              # 1. tests pass
python3 product/scripts/cross_validate.py --timeout 5  # 2. solvers still agree
bash product/scripts/verify_equivalence.sh HEAD        # 3. search unchanged
```

**Step 3 is the one people skip and should not.** If you changed anything in
the solvers and expect it to be a constant-factor improvement, prove it: the
script rebuilds the previous revision and compares decision and propagation
counts instance by instance. A difference means the search changed, and any
measured speedup has to be re-attributed.

If the change is *meant* to alter the search, say so in the PR and re-run the
sweep; the paper's numbers depend on it.

## Conventions

**C++.** C++17, four-space indent. Compile clean under `-Wall -Wextra`.
Comments explain *why*, not what — if a line needs a comment to say what it
does, rename something instead. The density of comments in the existing code
is the target.

**Counters are part of the interface.** If you add one, say precisely what it
counts and whether it is comparable between the two solvers. The
`propagations` / `pure_literals` split in `dpll_solver.hpp` is the worked
example: those two are kept separate because CDCL has no pure-literal step,
and folding them together would make a cross-solver comparison wrong in a way
that is easy to miss.

**The CSV schema is append-stable.** Sweeps run for hours and append as they
go. Adding a column mid-sweep leaves rows of two different widths in one file.
Add to stdout instead, or finish the sweep first.

**Python.** Scripts are standalone, documented at the top with what they do
and why, and take `--help`. They print what they are doing as they go, because
most of them run for a long time.

**Frontend.** TypeScript strict mode; `npx tsc -b` must pass. Numbers are set
in a monospaced face with tabular figures. The verdict colours — green SAT,
red UNSAT, amber undecided — are reserved and never reused decoratively, and
the two solver colours match the paper's figures.

When touching `vite.config.ts`, read the comment on the proxy block first: a
mis-specified route does not error, it returns `index.html` with status 200
and the client fails to parse it as JSON.

## Adding a benchmark family

Prefer generating over downloading. A generated family's satisfiability
follows from its construction, so a wrong answer is detectable without
trusting a label.

1. Add a generator subcommand to `product/scripts/gen_crafted.py`. Seed it.
2. Write the expected satisfiability into the DIMACS comment header.
3. Register it in `run_benchmarks.py` (`families()`), in `cross_validate.py`
   (`FAMILIES`, with its expected status), and in `make_paper_tables.py`
   (`family_of` and the `regime` table).
4. Run `cross_validate.py` on it — if the solvers disagree, or the family
   returns the wrong satisfiability, the generator is wrong.

## Things that would genuinely help

- **DRAT proof logging.** UNSAT answers are currently cross-checked between
  the solvers but not certified. This is the single highest-value addition.
- **A component-level ablation.** Both solvers share one code base, so
  learning, watched literals, VSIDS, restarts and clause deletion could each
  be toggled independently — a 2⁵ grid over one implementation. That would
  turn the pigeonhole result from an observation about two solvers into a
  measurement of which component's overhead dominates.
- **A priority queue for `pickBranchVariable`.** Currently a linear scan over
  all variables. Replacing it must keep the tie-breaking identical, or
  `verify_equivalence.sh` will (correctly) fail.
- **Preprocessing.** Bounded variable elimination, subsumption, vivification.
  The largest gap to a competition-grade solver.
