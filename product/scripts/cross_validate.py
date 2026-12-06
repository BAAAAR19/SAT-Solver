#!/usr/bin/env python3
"""Cross-validate the two solvers over complete benchmark families.

This is a correctness check, not a performance measurement, so it is safe to
run alongside other work: it records verdicts and model-verification status,
both of which are independent of how fast the machine happens to be.

Three properties are checked on every instance:

1. every model the solver reports satisfies the formula, clause by clause
   (the solver does this itself and exits non-zero if it fails);
2. the two solvers never disagree on a verdict they both reach;
3. no instance in a family known to be uniformly SAT or UNSAT comes back the
   other way, which is how a truncated benchmark file was caught.

Usage:
    python3 product/scripts/cross_validate.py
    python3 product/scripts/cross_validate.py --families uf20-91 flat50-115
    python3 product/scripts/cross_validate.py --timeout 5 --limit 200
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SOLVER = REPO / "product" / "bin" / "sat_solver"
BENCH = REPO / "product" / "benchmarks"

# Families whose satisfiability is documented, so an unexpected verdict is a
# finding rather than a result.
FAMILIES = {
    "uf20-91": (BENCH / "satlib" / "uf20-91", "SAT"),
    "flat50-115": (BENCH / "satlib" / "flat50-115", "SAT"),
    "flat30-60": (BENCH / "satlib" / "flat30-60", "SAT"),
    "pigeonhole": (BENCH / "dimacs" / "pigeon-hole", "UNSAT"),
    "ordering": (BENCH / "crafted" / "ordering", "UNSAT"),
    "tseitin": (BENCH / "crafted" / "tseitin", "UNSAT"),
    "chessboard": (BENCH / "crafted" / "chessboard", "UNSAT"),
    # Satisfiability varies with the clause ratio, so nothing is asserted.
    "random3sat": (BENCH / "crafted" / "random3sat", None),
    "dubois": (BENCH / "dimacs" / "dubois", "UNSAT"),
    "aim": (BENCH / "satlib" / "aim", None),
    "parity": (BENCH / "dimacs" / "parity", "SAT"),
    "sw100-8-7": (BENCH / "satlib" / "SW100-8-7", "SAT"),
}

DECIDED = ("SAT", "UNSAT")

# Instances the parser is expected to reject. Listing them keeps a known-bad
# file from being reported as a solver failure, while still exercising the
# check: if one of these ever parses, that is itself a regression.
EXPECTED_REJECTIONS = {
    # Truncated: declares 800 clauses and contains 598. The missing
    # constraints make it satisfiable, in a family that is otherwise
    # uniformly unsatisfiable.
    "dubois100.cnf",
}


def run(solver: str, instance: Path, timeout: float) -> dict[str, str]:
    completed = subprocess.run(
        [str(SOLVER), f"--{solver}", "--quiet", "--no-model",
         "--timeout", str(timeout), str(instance)],
        capture_output=True, text=True, timeout=timeout + 60,
    )
    summary: dict[str, str] = {"exit": str(completed.returncode)}
    for line in completed.stdout.splitlines():
        if line.startswith("status="):
            summary.update(
                dict(tok.split("=", 1) for tok in line.split() if "=" in tok))
    if completed.returncode not in (0,):
        summary["stderr"] = completed.stderr.strip()[:200]
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--families", nargs="+", default=None)
    parser.add_argument("--timeout", type=float, default=10.0)
    parser.add_argument("--limit", type=int, default=None,
                        help="check at most this many instances per family")
    parser.add_argument("--solvers", nargs="+", default=["dpll", "cdcl"])
    parser.add_argument("--report", default=None,
                        help="write a JSON summary to this path")
    args = parser.parse_args()

    if not SOLVER.exists():
        sys.exit(f"solver not built: {SOLVER}")

    selected = args.families or list(FAMILIES)
    problems: list[str] = []
    totals = {"checked": 0, "verified": 0, "undecided": 0, "agreements": 0,
              "rejected": 0}
    per_family = {}

    started = time.time()
    for name in selected:
        if name not in FAMILIES:
            problems.append(f"unknown family: {name}")
            continue
        directory, expected = FAMILIES[name]
        instances = sorted(directory.glob("*.cnf"))
        if args.limit:
            instances = instances[:args.limit]
        if not instances:
            print(f"[{name}] no instances found")
            continue

        stats = {"instances": len(instances), "verified": 0, "undecided": 0,
                 "disagreements": 0, "unexpected": 0, "errors": 0,
                 "rejected": 0}

        for instance in instances:
            verdicts = {}
            for solver in args.solvers:
                summary = run(solver, instance, args.timeout)
                status = summary.get("status", "ERROR")

                if summary.get("exit") not in ("0",):
                    if instance.name in EXPECTED_REJECTIONS:
                        # Correct behaviour: the parser refused a malformed
                        # file rather than silently solving a different
                        # formula. Counted, but not a problem.
                        stats["rejected"] += 1
                        totals["rejected"] += 1
                    else:
                        stats["errors"] += 1
                        problems.append(
                            f"{name}/{instance.name} {solver}: exit "
                            f"{summary.get('exit')} {summary.get('stderr', '')}")
                    continue

                totals["checked"] += 1
                if status == "SAT":
                    if summary.get("model_verified") == "yes":
                        stats["verified"] += 1
                        totals["verified"] += 1
                    else:
                        problems.append(
                            f"{name}/{instance.name} {solver}: SAT but model "
                            f"not verified")
                elif status not in DECIDED:
                    stats["undecided"] += 1
                    totals["undecided"] += 1

                if status in DECIDED:
                    verdicts[solver] = status
                    if expected and status != expected:
                        stats["unexpected"] += 1
                        problems.append(
                            f"{name}/{instance.name} {solver}: {status}, "
                            f"family is documented {expected}")

            if len(verdicts) == 2:
                if len(set(verdicts.values())) == 1:
                    totals["agreements"] += 1
                else:
                    stats["disagreements"] += 1
                    problems.append(
                        f"{name}/{instance.name}: DISAGREEMENT {verdicts}")

        per_family[name] = stats
        print(f"[{name:12s}] {stats['instances']:4d} instances  "
              f"verified={stats['verified']:4d}  "
              f"undecided={stats['undecided']:4d}  "
              f"disagreements={stats['disagreements']}  "
              f"unexpected={stats['unexpected']}  "
              f"rejected={stats['rejected']}  "
              f"errors={stats['errors']}", flush=True)

    print(f"\nchecked {totals['checked']} solver runs in "
          f"{time.time() - started:.1f}s")
    print(f"  {totals['verified']} satisfying assignments verified")
    print(f"  {totals['agreements']} instances where both solvers reached a "
          f"verdict, and agreed on all of them"
          if not any(s["disagreements"] for s in per_family.values())
          else f"  {totals['agreements']} agreements")
    print(f"  {totals['undecided']} runs hit the {args.timeout:g}s budget")
    if totals["rejected"]:
        print(f"  {totals['rejected']} runs on known-malformed files were "
              f"correctly rejected by the parser")

    if args.report:
        Path(args.report).write_text(json.dumps(
            {"totals": totals, "families": per_family, "problems": problems},
            indent=2))
        print(f"  report written to {args.report}")

    if problems:
        print(f"\n{len(problems)} PROBLEMS:")
        for problem in problems[:40]:
            print(f"  {problem}")
        if len(problems) > 40:
            print(f"  ... and {len(problems) - 40} more")
        return 1

    print("\nno problems found")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
