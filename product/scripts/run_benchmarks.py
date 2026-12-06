#!/usr/bin/env python3
"""Benchmark harness for the DPLL and CDCL solvers.

Produces one CSV with a single, consistent schema for every measurement in the
accompanying paper. Three properties matter for reproducibility:

* every run is bounded by the same wall-clock timeout, enforced inside the
  solver, and a run that hits it is recorded as TIMEOUT rather than discarded;
* fast instances are timed repeatedly and reduced to a median, so figures are
  not single noisy samples;
* every row records the timeout and repetition count that produced it.

Usage:
    python3 scripts/run_benchmarks.py --out results/csv/paper_results.csv
    python3 scripts/run_benchmarks.py --families pigeonhole parity --timeout 300
"""

from __future__ import annotations

import argparse
import csv
import random
import subprocess
import sys
import time
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PRODUCT_ROOT = SCRIPT_DIR.parent
REPO_ROOT = PRODUCT_ROOT.parent
SOLVER = PRODUCT_ROOT / "bin" / "sat_solver"
BENCH = PRODUCT_ROOT / "benchmarks"

# The solver's --adaptive mode re-times an instance until a fixed measurement
# budget has accrued, so cheap instances yield a median over several runs while
# expensive ones are measured exactly once. That keeps a sweep containing
# timeouts affordable.


def relative_instance(instance: Path) -> str:
    """The instance path as recorded in the CSV: relative to the repo root."""
    try:
        return str(instance.resolve().relative_to(REPO_ROOT))
    except ValueError:
        return str(instance)


def sorted_cnf(directory: Path) -> list[Path]:
    return sorted(directory.glob("*.cnf"))


def numeric_suffix(path: Path) -> int:
    digits = "".join(ch for ch in path.stem if ch.isdigit())
    return int(digits) if digits else 0


def sample(paths: list[Path], limit: int | None, seed: int = 20260415) -> list[Path]:
    """Deterministically sample `limit` instances from a family."""
    if limit is None or len(paths) <= limit:
        return paths
    rng = random.Random(seed)
    return sorted(rng.sample(paths, limit))


def families(sw_limit: int, flat_limit: int, uf_limit: int, beijing_limit: int):
    """Return the benchmark families, each as (name, [instances])."""
    pigeonhole = sorted(
        sorted_cnf(BENCH / "dimacs" / "pigeon-hole"), key=numeric_suffix
    )
    # Both the plain and the SATLIB-simplified ("-c") encodings are included:
    # the two differ in how much structure the solvers can exploit, and the
    # comparison between them is reported in the paper.
    parity = [
        BENCH / "dimacs" / "parity" / f"par{size}-{index}{suffix}.cnf"
        for size, count in ((8, 5), (16, 3))
        for index in range(1, count + 1)
        for suffix in ("", "-c")
    ]
    # dubois100.cnf is excluded: it is truncated (598 of a declared 800 clauses)
    # and the missing constraints make it satisfiable, so it does not belong in
    # an unsatisfiable family. The parser now rejects it outright.
    dubois = [
        BENCH / "dimacs" / "dubois" / f"dubois{n}.cnf" for n in (20, 22, 25, 30, 50)
    ]
    def crafted(name: str):
        return sorted(sorted_cnf(BENCH / "crafted" / name), key=numeric_suffix)

    ordering = crafted("ordering")
    tseitin = crafted("tseitin")
    chessboard = crafted("chessboard")
    # Random 3-SAT sorts by ratio then index, which numeric_suffix cannot do.
    random3sat = sorted(sorted_cnf(BENCH / "crafted" / "random3sat"))

    return [
        ("pigeonhole", pigeonhole),
        ("tseitin", tseitin),
        ("chessboard", chessboard),
        ("ordering", ordering),
        ("random3sat", random3sat),
        ("parity", [p for p in parity if p.exists()]),
        ("dubois", [p for p in dubois if p.exists()]),
        ("flat50-115", sample(sorted_cnf(BENCH / "satlib" / "flat50-115"), flat_limit)),
        ("uf20-91", sample(sorted_cnf(BENCH / "satlib" / "uf20-91"), uf_limit)),
        ("sw100-8-7", sample(sorted_cnf(BENCH / "satlib" / "SW100-8-7"), sw_limit)),
        (
            "beijing",
            sample(sorted_cnf(BENCH / "sat-competition-bejing"), beijing_limit),
        ),
    ]


def run_once(solver: str, instance: Path, timeout: float,
             csv_path: Path | None) -> dict[str, str]:
    """Invoke the solver on one instance and return its key=value summary.

    The instance is passed as a path relative to the repository root, and the
    solver is run from there. The solver records whatever path it was given,
    so this keeps absolute paths -- which name somebody's home directory and
    differ on every machine -- out of the published measurement CSV.
    """
    cmd = [
        str(SOLVER),
        f"--{solver}",
        "--no-model",
        "--quiet",
        "--adaptive",
        "--timeout",
        str(timeout),
    ]
    if csv_path is not None:
        cmd += ["--csv", str(csv_path)]
    cmd.append(relative_instance(instance))

    # A generous subprocess guard: the solver enforces its own timeout, so this
    # only fires if the process itself wedges.
    completed = subprocess.run(
        cmd, capture_output=True, text=True,
        timeout=timeout * 6 + 120,
        cwd=REPO_ROOT,
    )
    if completed.returncode not in (0,):
        sys.stderr.write(
            f"  !! {solver} {instance.name} exit={completed.returncode} "
            f"{completed.stderr.strip()}\n"
        )

    summary = {}
    for line in completed.stdout.splitlines():
        if line.startswith("status="):
            for token in line.split():
                if "=" in token:
                    key, value = token.split("=", 1)
                    summary[key] = value
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", default="results/csv/paper_results.csv")
    parser.add_argument("--timeout", type=float, default=300.0)
    parser.add_argument("--solvers", nargs="+", default=["dpll", "cdcl"])
    parser.add_argument("--families", nargs="+", default=None)
    parser.add_argument("--sw-limit", type=int, default=6)
    parser.add_argument("--flat-limit", type=int, default=100)
    parser.add_argument("--uf-limit", type=int, default=100)
    parser.add_argument("--beijing-limit", type=int, default=10)
    parser.add_argument("--resume", action="store_true",
                        help="skip (solver, instance) pairs already in the output CSV")
    args = parser.parse_args()

    if not SOLVER.exists():
        sys.stderr.write(f"Solver binary not found at {SOLVER}\n")
        return 1

    # Relative output paths resolve against the current working directory,
    # which is what a user passing a relative path expects.
    out_path = Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    done: set[tuple[str, str]] = set()
    if args.resume and out_path.exists():
        with out_path.open(newline="") as handle:
            for row in csv.DictReader(handle):
                done.add((row["solver"].lower(), row["instance"]))
        print(f"resuming: {len(done)} rows already present")

    selected = families(args.sw_limit, args.flat_limit, args.uf_limit,
                        args.beijing_limit)
    if args.families:
        wanted = {name.lower() for name in args.families}
        selected = [(n, p) for n, p in selected if n.lower() in wanted]

    started = time.time()
    for name, instances in selected:
        if not instances:
            print(f"[{name}] no instances found, skipping")
            continue
        print(f"\n[{name}] {len(instances)} instances x {len(args.solvers)} solvers")
        for instance in instances:
            # The resume key must be the identical string the solver writes to
            # the CSV, which is the path passed on its command line.
            key = relative_instance(instance)
            for solver in args.solvers:
                if (solver, key) in done:
                    continue

                result = run_once(solver, instance, args.timeout, out_path)

                print(
                    f"  {solver:4s} {instance.name:28s} "
                    f"{result.get('status', '?'):7s} "
                    f"{float(result.get('time_ms', 0)):10.3f} ms "
                    f"dec={result.get('decisions', '?'):>10s} "
                    f"prop={result.get('propagations', '?'):>11s} "
                    f"conf={result.get('conflicts', '?'):>9s} "
                    f"x{result.get('runs', '?')}",
                    flush=True,
                )

    print(f"\ndone in {time.time() - started:.1f}s -> {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
