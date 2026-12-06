from pathlib import Path
import re

import matplotlib.pyplot as plt
import pandas as pd


SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
INPUT_CSV = REPO_ROOT / "results" / "csv" / "results_pigeonhole_dpll.csv"
OUTPUT_DIR = REPO_ROOT / "results" / "plots"

# The measurement CSV schema changed from camelCase to snake_case column names
# when the harness was rewritten. Accept either, so these scripts work on both
# the older result files and anything produced by run_benchmarks.py.
COLUMN_ALIASES = {
    "num_vars": "numVars",
    "num_clauses": "numClauses",
    "unit_props": "unit_propagations",
}


def normalise_columns(frame):
    for new_name, old_name in COLUMN_ALIASES.items():
        if new_name in frame.columns and old_name not in frame.columns:
            frame[old_name] = frame[new_name]
    return frame


df = normalise_columns(pd.read_csv(INPUT_CSV))

def hole_n(path):
    m = re.search(r"hole(\d+)\.cnf", str(path))
    return int(m.group(1)) if m else None

df["hole_n"] = df["instance"].apply(hole_n)

# 1) Runtime vs clauses
plt.figure()
plt.scatter(df["numClauses"], df["time_ms"])
plt.yscale("log")
plt.xlabel("Number of clauses")
plt.ylabel("Runtime (ms, log scale)")
plt.title("DPLL runtime vs clauses (Pigeonhole)")
plt.tight_layout()
plt.savefig(OUTPUT_DIR / "time_vs_clauses.png", dpi=200)

# 2) Runtime vs variables
plt.figure()
plt.scatter(df["numVars"], df["time_ms"])
plt.yscale("log")
plt.xlabel("Number of variables")
plt.ylabel("Runtime (ms, log scale)")
plt.title("DPLL runtime vs variables (Pigeonhole)")
plt.tight_layout()
plt.savefig(OUTPUT_DIR / "time_vs_vars.png", dpi=200)

# 3) Runtime vs hole size
plt.figure()
plt.plot(df["hole_n"], df["time_ms"], marker="o")
plt.yscale("log")
plt.xlabel("Pigeonhole instance (n in holeN)")
plt.ylabel("Runtime (ms, log scale)")
plt.title("DPLL runtime vs pigeonhole size")
plt.tight_layout()
plt.savefig(OUTPUT_DIR / "time_vs_holeN.png", dpi=200)

print("Graphs generated:")
print(f"- {OUTPUT_DIR / 'time_vs_clauses.png'}")
print(f"- {OUTPUT_DIR / 'time_vs_vars.png'}")
print(f"- {OUTPUT_DIR / 'time_vs_holeN.png'}")
