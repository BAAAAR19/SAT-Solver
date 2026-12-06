#!/usr/bin/env python3
"""Re-run measured instances and check the search statistics are reproducible.

Both solvers are deterministic, so re-running an instance must reproduce its
decision, propagation and conflict counts exactly. Runtimes will differ; the
counts must not. This script re-runs a sample of the rows in the measurement CSV
with the current binary and reports any disagreement.

It is the control for two things the paper depends on:

* that the statistics in the CSV are a property of the source rather than of a
  particular build -- relevant because the binary may be rebuilt between
  measurement and publication;
* that the solvers really are deterministic, which is what licenses reporting a
  median runtime over repeated runs without also reporting count variance.

Timed-out rows are skipped: where a run stopped depends on the clock, so its
counts are legitimately not reproducible.

Usage:
    python3 product/scripts/verify_reproducible.py            # 40-row sample
    python3 product/scripts/verify_reproducible.py --all
    python3 product/scripts/verify_reproducible.py --max-seconds 10
"""

from __future__ import annotations

import argparse
import random
import subprocess
import sys
from pathlib import Path

import pandas as pd

REPO = Path(__file__).resolve().parents[2]
SOLVER = REPO / "product" / "bin" / "sat_solver"
CSV = REPO / "product" / "results" / "csv" / "paper_results.csv"

CHECKED = ["decisions", "propagations", "conflicts"]


def rerun(solver: str, instance: str, timeout: float) -> dict[str, str] | None:
    # Instance paths in the CSV are relative to the repository root, so the
    # solver is run from there. Absolute paths recorded by older sweeps still
    # work unchanged.
    result = subprocess.run(
        [str(SOLVER), f"--{solver.lower()}", "--quiet", "--no-model",
         "--timeout", str(timeout), instance],
        capture_output=True, text=True, timeout=timeout + 120,
        cwd=REPO,
    )
    for line in result.stdout.splitlines():
        if line.startswith("status="):
            return dict(
                token.split("=", 1) for token in line.split() if "=" in token
            )
    sys.stderr.write(f"  !! no summary line for {solver} {instance}\n")
    return None


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", default=str(CSV))
    parser.add_argument("--sample", type=int, default=40,
                        help="rows to check (default: %(default)s)")
    parser.add_argument("--all", action="store_true", help="check every row")
    parser.add_argument("--max-seconds", type=float, default=30.0,
                        help="skip rows whose recorded runtime exceeds this")
    parser.add_argument("--seed", type=int, default=20260415)
    args = parser.parse_args()

    csv_path = Path(args.csv).resolve()
    if not csv_path.exists():
        sys.exit(f"measurement CSV not found: {csv_path}")
    if not SOLVER.exists():
        sys.exit(f"solver not built: {SOLVER}")

    df = pd.read_csv(csv_path)
    df = df.drop_duplicates(subset=["solver", "instance"], keep="last")

    eligible = df[(df["status"] != "TIMEOUT")
                  & (df["time_ms"] <= args.max_seconds * 1000)]
    skipped = len(df) - len(eligible)

    rows = eligible if args.all else eligible.sample(
        n=min(args.sample, len(eligible)), random_state=args.seed)
    rows = rows.sort_values(["solver", "instance"])

    print(f"checking {len(rows)} of {len(df)} rows "
          f"({skipped} skipped: timed out or slower than "
          f"{args.max_seconds:g}s)\n")

    mismatches = []
    for _, row in rows.iterrows():
        got = rerun(row["solver"], row["instance"], args.max_seconds * 4)
        name = Path(row["instance"]).name
        if got is None:
            mismatches.append((row["solver"], name, "no output"))
            continue

        problems = []
        if got.get("status") != row["status"]:
            problems.append(f"status {row['status']} -> {got.get('status')}")
        for field in CHECKED:
            if field not in got:
                continue
            if int(got[field]) != int(row[field]):
                problems.append(f"{field} {row[field]} -> {got[field]}")

        if problems:
            mismatches.append((row["solver"], name, "; ".join(problems)))
            print(f"  MISMATCH {row['solver']:4s} {name:28s} {'; '.join(problems)}")
        else:
            print(f"  ok       {row['solver']:4s} {name:28s} "
                  f"{row['status']:7s} dec={int(row['decisions']):>10d} "
                  f"prop={int(row['propagations']):>11d}")

    print()
    if mismatches:
        print(f"FAILED: {len(mismatches)} of {len(rows)} rows did not reproduce")
        return 1

    print(f"all {len(rows)} checked rows reproduce exactly "
          f"({', '.join(CHECKED)} and status)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
