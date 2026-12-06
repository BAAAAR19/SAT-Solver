import csv
import os
import re
from pathlib import Path


SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
RESULTS_DIR = REPO_ROOT / "results"

# Matplotlib needs a writable config directory in this environment.
MPL_DIR = RESULTS_DIR / ".matplotlib"
MPL_DIR.mkdir(parents=True, exist_ok=True)
os.environ.setdefault("MPLCONFIGDIR", str(MPL_DIR))

import matplotlib.pyplot as plt


INPUT_CSV = RESULTS_DIR / "csv" / "results_pigeonhole_solver_comparison.csv"
OUTPUT_DIR = RESULTS_DIR / "plots"

DPLL_COLOR = "#C46A15"
CDCL_COLOR = "#0E7490"


def hole_n(path: str) -> int | None:
    match = re.search(r"hole(\d+)\.cnf", path)
    return int(match.group(1)) if match else None


# The measurement CSV schema changed when the harness was rewritten: columns
# became snake_case, runtimes became fractional, and both solvers began writing
# their propagation counts to the same column. These helpers accept either
# schema so the script works on the older result files and on anything
# produced by run_benchmarks.py.
COLUMN_ALIASES = {
    "numVars": ("numVars", "num_vars"),
    "numClauses": ("numClauses", "num_clauses"),
    "unit_props": ("unit_props", "unit_propagations"),
}


def field(row, name, default=None):
    for candidate in COLUMN_ALIASES.get(name, (name,)):
        if row.get(candidate) not in (None, ""):
            return row[candidate]
    return default


def as_int(row, name, default=0):
    value = field(row, name)
    return default if value is None else int(float(value))


def load_rows():
    rows = []
    with INPUT_CSV.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            parsed = dict(row)
            parsed["numVars"] = as_int(row, "numVars")
            parsed["numClauses"] = as_int(row, "numClauses")
            # Runtimes are fractional in the current schema; int() would
            # truncate every sub-millisecond measurement to zero.
            parsed["time_ms"] = float(field(row, "time_ms", 0) or 0)
            parsed["decisions"] = as_int(row, "decisions")
            parsed["unit_props"] = as_int(row, "unit_props")
            parsed["propagations"] = as_int(row, "propagations")
            parsed["conflicts"] = as_int(row, "conflicts")
            parsed["learned_clauses"] = as_int(row, "learned_clauses")
            parsed["hole_n"] = hole_n(row["instance"])
            if parsed["hole_n"] is None:
                continue
            # DPLL historically logged to unit_props and CDCL to propagations;
            # the current schema uses one column for both.
            parsed["propagation_count"] = (
                parsed["propagations"] or parsed["unit_props"]
                if parsed["solver"] != "DPLL"
                else parsed["unit_props"] or parsed["propagations"]
            )
            rows.append(parsed)
    return sorted(rows, key=lambda row: (row["hole_n"], row["solver"]))


def rows_for_solver(rows, solver_name):
    return [row for row in rows if row["solver"] == solver_name]


def runtime_line_plot(rows):
    dpll_rows = rows_for_solver(rows, "DPLL")
    cdcl_rows = rows_for_solver(rows, "CDCL")

    plt.figure(figsize=(9, 5.2))
    plt.plot(
        [row["hole_n"] for row in dpll_rows],
        [row["time_ms"] for row in dpll_rows],
        marker="o",
        linewidth=2.2,
        markersize=7,
        color=DPLL_COLOR,
        label="DPLL",
    )
    plt.plot(
        [row["hole_n"] for row in cdcl_rows],
        [row["time_ms"] for row in cdcl_rows],
        marker="s",
        linewidth=2.2,
        markersize=7,
        color=CDCL_COLOR,
        label="CDCL",
    )
    plt.yscale("log")
    plt.xlabel("Pigeonhole instance (n in holeN)")
    plt.ylabel("Runtime (ms, log scale)")
    plt.title("Pigeonhole Runtime Comparison: DPLL vs CDCL")
    plt.grid(True, which="both", linestyle="--", alpha=0.3)
    plt.legend()
    plt.tight_layout()
    plt.savefig(OUTPUT_DIR / "pigeonhole_runtime_line_comparison.png", dpi=220)
    plt.close()


def runtime_bar_plot(rows):
    dpll_rows = rows_for_solver(rows, "DPLL")
    cdcl_rows = rows_for_solver(rows, "CDCL")
    holes = [row["hole_n"] for row in dpll_rows]
    x = list(range(len(holes)))
    width = 0.38

    plt.figure(figsize=(9.4, 5.2))
    plt.bar(
        [value - width / 2 for value in x],
        [row["time_ms"] for row in dpll_rows],
        width=width,
        color=DPLL_COLOR,
        label="DPLL",
    )
    plt.bar(
        [value + width / 2 for value in x],
        [row["time_ms"] for row in cdcl_rows],
        width=width,
        color=CDCL_COLOR,
        label="CDCL",
    )
    plt.yscale("log")
    plt.xticks(x, [f"hole{hole}" for hole in holes])
    plt.xlabel("Benchmark instance")
    plt.ylabel("Runtime (ms, log scale)")
    plt.title("Pigeonhole Runtime Comparison by Instance")
    plt.grid(True, axis="y", which="both", linestyle="--", alpha=0.3)
    plt.legend()
    plt.tight_layout()
    plt.savefig(OUTPUT_DIR / "pigeonhole_runtime_bar_comparison.png", dpi=220)
    plt.close()


def propagation_plot(rows):
    dpll_rows = rows_for_solver(rows, "DPLL")
    cdcl_rows = rows_for_solver(rows, "CDCL")

    plt.figure(figsize=(9, 5.2))
    plt.plot(
        [row["hole_n"] for row in dpll_rows],
        [row["propagation_count"] for row in dpll_rows],
        marker="o",
        linewidth=2.2,
        markersize=7,
        color=DPLL_COLOR,
        label="DPLL unit propagations",
    )
    plt.plot(
        [row["hole_n"] for row in cdcl_rows],
        [row["propagation_count"] for row in cdcl_rows],
        marker="s",
        linewidth=2.2,
        markersize=7,
        color=CDCL_COLOR,
        label="CDCL propagations",
    )
    plt.yscale("log")
    plt.xlabel("Pigeonhole instance (n in holeN)")
    plt.ylabel("Propagation count (log scale)")
    plt.title("Pigeonhole Propagation Comparison")
    plt.grid(True, which="both", linestyle="--", alpha=0.3)
    plt.legend()
    plt.tight_layout()
    plt.savefig(OUTPUT_DIR / "pigeonhole_propagation_comparison.png", dpi=220)
    plt.close()


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    rows = load_rows()
    runtime_line_plot(rows)
    runtime_bar_plot(rows)
    propagation_plot(rows)

    print("Graphs generated:")
    print(f"- {OUTPUT_DIR / 'pigeonhole_runtime_line_comparison.png'}")
    print(f"- {OUTPUT_DIR / 'pigeonhole_runtime_bar_comparison.png'}")
    print(f"- {OUTPUT_DIR / 'pigeonhole_propagation_comparison.png'}")


if __name__ == "__main__":
    main()
