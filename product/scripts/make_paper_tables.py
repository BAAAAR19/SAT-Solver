#!/usr/bin/env python3
"""Generate every table, figure and in-text number used by the paper.

The paper contains no hand-transcribed measurement. This script reads the
measurement CSV produced by run_benchmarks.py and emits:

    documents/paper/tables/numbers.tex   LaTeX macros for in-text scalars
    documents/paper/tables/*.tex         booktabs tables, one per family
    documents/paper/figures/*.pdf        log-scale scaling plots

Run it after any change to the measurement data, then recompile the paper.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

REPO = Path(__file__).resolve().parents[2]
CSV = REPO / "product" / "results" / "csv" / "paper_results.csv"
TABLES = REPO / "documents" / "paper" / "tables"
FIGURES = REPO / "documents" / "paper" / "figures"

TIMEOUT_LABEL = r"\textsc{to}"

# A run is "decided" only if it returned a verdict. Anything else -- a
# wall-clock timeout, a conflict limit -- means the instance was not decided,
# and must never be counted as one.
DECIDED = ("SAT", "UNSAT")

# Categorical slots 1, 2 and 7 of a palette validated for colour-vision
# deficiency: worst adjacent CVD separation dE 24.7 (protan), normal-vision
# dE 33.6, all three above 3:1 contrast against a white page. Series are also
# separated by marker shape and dash pattern, so identity never rests on hue
# alone -- which also keeps the figures readable printed in greyscale.
SERIES_BLUE = "#2a78d6"
SERIES_ORANGE = "#eb6834"
SERIES_VIOLET = "#4a3aa7"
INK_MUTED = "#6b6a63"

DPLL_STYLE = dict(color=SERIES_BLUE, marker="o", linestyle="-",
                  linewidth=2.0, markersize=6.5, label="DPLL")
CDCL_STYLE = dict(color=SERIES_ORANGE, marker="s", linestyle="--",
                  linewidth=2.0, markersize=6.0, label="CDCL")


def style_axes(ax, xs=None):
    """Recessive grid and spines; integer ticks where the x axis counts."""
    ax.grid(alpha=0.22, linewidth=0.5)
    ax.set_axisbelow(True)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color("#c9c8c1")
    ax.tick_params(colors=INK_MUTED, labelsize=8.5, length=3)
    ax.xaxis.label.set_size(9)
    ax.yaxis.label.set_size(9)
    # The family parameter n is an integer, so fractional ticks are meaningless.
    if xs is not None and len(xs):
        ticks = sorted({int(v) for v in xs})
        ax.set_xticks(ticks)


def mark_timeouts(ax, xs, budget_ms, color):
    """Plot timed-out runs at the budget so the reader sees where data stops."""
    if len(xs) == 0:
        return
    ax.scatter(xs, [budget_ms] * len(xs), marker="x", s=70, linewidths=1.8,
               color=color, zorder=5)


# ----------------------------------------------------------------------------
# Loading and classification
# ----------------------------------------------------------------------------

def family_of(instance: str) -> str:
    """Map an instance path to its benchmark family."""
    if "pigeon-hole" in instance:
        return "pigeonhole"
    if "ordering" in instance:
        return "ordering"
    if "crafted/tseitin" in instance:
        return "tseitin"
    if "chessboard" in instance:
        return "chessboard"
    if "random3sat" in instance:
        return "random3sat"
    if "parity" in instance:
        return "parity"
    if "dubois" in instance:
        return "dubois"
    if "flat50-115" in instance:
        return "flat50-115"
    if "uf20-91" in instance:
        return "uf20-91"
    if "SW100-8-7" in instance:
        return "sw100-8-7"
    if "bejing" in instance:
        return "beijing"
    return "other"


def load(csv_path: Path) -> pd.DataFrame:
    if not csv_path.exists():
        sys.exit(f"measurement CSV not found: {csv_path}")
    df = pd.read_csv(csv_path)
    df["family"] = df["instance"].apply(family_of)
    df["name"] = df["instance"].apply(lambda p: Path(p).stem)
    df["solver"] = df["solver"].str.upper()
    # Keep the last measurement of each (solver, instance) pair, so a resumed or
    # re-run sweep supersedes earlier rows rather than duplicating them.
    df = df.drop_duplicates(subset=["solver", "instance"], keep="last")
    return df


def pivot(df: pd.DataFrame, family: str, column: str) -> pd.DataFrame:
    sub = df[df["family"] == family]
    return sub.pivot_table(index="name", columns="solver", values=column,
                           aggfunc="last")


# ----------------------------------------------------------------------------
# Formatting helpers
# ----------------------------------------------------------------------------

def fmt_ms(row: pd.Series) -> str:
    """Format a runtime cell, showing TIMEOUT rather than a misleading number."""
    if row["status"] not in DECIDED:
        return TIMEOUT_LABEL
    value = float(row["time_ms"])
    if value < 1:
        return f"{value:.3f}"
    if value < 1000:
        return f"{value:.1f}"
    return f"{value:,.0f}".replace(",", r"\,")


def fmt_int(value) -> str:
    if pd.isna(value):
        return "---"
    return f"{int(value):,}".replace(",", r"\,")


def fmt_ratio(a: float, b: float) -> str:
    if b == 0:
        return "---"
    return f"{a / b:.1f}"


def hole_n(name: str) -> int:
    match = re.search(r"hole(\d+)", name)
    return int(match.group(1)) if match else 0


def ordering_n(name: str) -> int:
    match = re.search(r"ordering(\d+)", name)
    return int(match.group(1)) if match else 0


# ----------------------------------------------------------------------------
# Tables
# ----------------------------------------------------------------------------

def table_pigeonhole(df: pd.DataFrame) -> str:
    sub = df[df["family"] == "pigeonhole"].copy()
    sub["n"] = sub["name"].apply(hole_n)
    rows = []
    for n in sorted(sub["n"].unique()):
        block = sub[sub["n"] == n]
        d = block[block["solver"] == "DPLL"]
        c = block[block["solver"] == "CDCL"]
        if d.empty or c.empty:
            continue
        d, c = d.iloc[0], c.iloc[0]

        if d["status"] not in DECIDED or c["status"] not in DECIDED:
            ratio = (r"$>$" + fmt_ratio(float(c["time_ms"]), float(d["time_ms"]))
                     if c["status"] not in DECIDED and d["status"] in DECIDED
                     else "---")
        else:
            ratio = fmt_ratio(float(c["time_ms"]), float(d["time_ms"]))

        rows.append(
            f"{n} & {int(d['num_vars'])} & {int(d['num_clauses'])} & "
            f"{fmt_ms(d)} & {fmt_int(d['nodes'])} & {fmt_int(d['propagations'])} & "
            f"{fmt_ms(c)} & {fmt_int(c['conflicts'])} & {fmt_int(c['propagations'])} & "
            f"{ratio} \\\\"
        )

    return r"""\begin{table}[t]
\centering
\small
\caption{Pigeonhole family $\PHP{n}$. Both proof systems are exponentially hard
here~\cite{haken1985}, so neither solver can avoid exponential scaling. The
right-hand column is the \CDCL/\DPLL\ runtime ratio: \CDCL\ is slower
throughout, and increasingly so. \textsc{to} marks a run that exhausted the
""" + f"{TIMEOUT_SECONDS:g}" + r"""\,s budget.}
\label{tab:pigeonhole}
\begin{tabular}{@{}rrr rrr rrr r@{}}
\toprule
& & & \multicolumn{3}{c}{\DPLL} & \multicolumn{3}{c}{\CDCL} & \\
\cmidrule(lr){4-6}\cmidrule(lr){7-9}
$n$ & vars & clauses & ms & nodes & props & ms & conflicts & props
& $\frac{\text{\CDCL}}{\text{\DPLL}}$ \\
\midrule
""" + "\n".join(rows) + r"""
\bottomrule
\end{tabular}
\end{table}
"""


def table_ordering(df: pd.DataFrame) -> str:
    sub = df[df["family"] == "ordering"].copy()
    sub["n"] = sub["name"].apply(ordering_n)
    rows = []
    for n in sorted(sub["n"].unique()):
        block = sub[sub["n"] == n]
        d = block[block["solver"] == "DPLL"]
        c = block[block["solver"] == "CDCL"]
        if d.empty or c.empty:
            continue
        d, c = d.iloc[0], c.iloc[0]

        if d["status"] not in DECIDED and c["status"] in DECIDED:
            ratio = r"$>$" + fmt_ratio(float(d["time_ms"]), float(c["time_ms"]))
        elif d["status"] not in DECIDED or c["status"] not in DECIDED:
            ratio = "---"
        else:
            ratio = fmt_ratio(float(d["time_ms"]), float(c["time_ms"]))

        rows.append(
            f"{n} & {int(d['num_vars'])} & {int(d['num_clauses'])} & "
            f"{fmt_ms(d)} & {fmt_int(d['nodes'])} & "
            f"{fmt_ms(c)} & {fmt_int(c['conflicts'])} & "
            f"{fmt_int(c['learned_clauses'])} & {ratio} \\\\"
        )

    return r"""\begin{table}[t]
\centering
\small
\caption{Linear ordering principle $\mathrm{LOP}_n$. General resolution refutes
this family in size $O(n^3)$~\cite{stalmarck1996}; tree-like resolution requires
$2^{\Omega(n)}$~\cite{bonet2001}. The right-hand column is the
\DPLL/\CDCL\ runtime ratio --- the opposite orientation to
Table~\ref{tab:pigeonhole}, because here \DPLL\ is the slower solver.
\textsc{to} marks a run that exhausted the """ + f"{TIMEOUT_SECONDS:g}" + r"""\,s
budget.}
\label{tab:ordering}
\begin{tabular}{@{}rrr rr rrr r@{}}
\toprule
& & & \multicolumn{2}{c}{\DPLL} & \multicolumn{3}{c}{\CDCL} & \\
\cmidrule(lr){4-5}\cmidrule(lr){6-8}
$n$ & vars & clauses & ms & nodes & ms & conflicts & learned
& $\frac{\text{\DPLL}}{\text{\CDCL}}$ \\
\midrule
""" + "\n".join(rows) + r"""
\bottomrule
\end{tabular}
\end{table}
"""


def table_scaling(df: pd.DataFrame, family: str, label: str, caption: str,
                   index_from: str, index_label: str) -> str:
    """Two-solver table for a family indexed by a single size parameter."""
    sub = df[df["family"] == family].copy()
    if sub.empty:
        return ""
    sub["n"] = sub["name"].str.extract(index_from).astype(int)

    rows = []
    for n in sorted(sub["n"].unique()):
        block = sub[sub["n"] == n]
        d = block[block["solver"] == "DPLL"]
        c = block[block["solver"] == "CDCL"]
        if d.empty or c.empty:
            continue
        d, c = d.iloc[0], c.iloc[0]

        if d["status"] not in DECIDED and c["status"] in DECIDED:
            ratio = r"$>$" + fmt_ratio(float(d["time_ms"]), float(c["time_ms"]))
        elif d["status"] not in DECIDED or c["status"] not in DECIDED:
            ratio = "---"
        else:
            ratio = fmt_ratio(float(d["time_ms"]), float(c["time_ms"]))

        rows.append(
            f"{n} & {int(d['num_vars'])} & {int(d['num_clauses'])} & "
            f"{fmt_ms(d)} & {fmt_int(d['nodes'])} & "
            f"{fmt_ms(c)} & {fmt_int(c['conflicts'])} & {ratio} \\\\"
        )

    if not rows:
        return ""

    return r"""\begin{table}[t]
\centering
\small
\caption{""" + caption + r"""}
\label{tab:""" + label + r"""}
\begin{tabular}{@{}rrr rr rr r@{}}
\toprule
& & & \multicolumn{2}{c}{\DPLL} & \multicolumn{2}{c}{\CDCL} & \\
\cmidrule(lr){4-5}\cmidrule(lr){6-7}
""" + index_label + r""" & vars & clauses & ms & nodes & ms & conflicts
& $\frac{\text{\DPLL}}{\text{\CDCL}}$ \\
\midrule
""" + "\n".join(rows) + r"""
\bottomrule
\end{tabular}
\end{table}
"""


def table_two_solver(df: pd.DataFrame, family: str, label: str,
                     caption: str, order=None) -> str:
    sub = df[df["family"] == family]
    names = sorted(sub["name"].unique(), key=order) if order else sorted(
        sub["name"].unique())
    rows = []
    for name in names:
        block = sub[sub["name"] == name]
        d = block[block["solver"] == "DPLL"]
        c = block[block["solver"] == "CDCL"]
        if d.empty or c.empty:
            continue
        d, c = d.iloc[0], c.iloc[0]
        status = d["status"] if d["status"] in DECIDED else c["status"]
        rows.append(
            f"\\texttt{{{name.replace('_', '-')}}} & {int(d['num_vars'])} & "
            f"{int(d['num_clauses'])} & {status} & "
            f"{fmt_ms(d)} & {fmt_int(d['propagations'])} & "
            f"{fmt_ms(c)} & {fmt_int(c['conflicts'])} & "
            f"{fmt_int(c['learned_clauses'])} & {fmt_int(c['propagations'])} \\\\"
        )

    return r"""\begin{table}[t]
\centering
\small
\caption{""" + caption + r"""}
\label{tab:""" + label + r"""}
\begin{tabular}{@{}l rr l rr rrrr@{}}
\toprule
& & & & \multicolumn{2}{c}{\DPLL} & \multicolumn{4}{c}{\CDCL} \\
\cmidrule(lr){5-6}\cmidrule(lr){7-10}
instance & vars & clauses & result & ms & props & ms & conflicts & learned & props \\
\midrule
""" + "\n".join(rows) + r"""
\bottomrule
\end{tabular}
\end{table}
"""


def table_summary(df: pd.DataFrame) -> str:
    """Per-family aggregate: solved counts and median runtimes."""
    order = ["pigeonhole", "tseitin", "chessboard", "ordering", "dubois",
             "parity", "random3sat", "flat50-115", "uf20-91", "sw100-8-7",
             "beijing"]
    regime = {
        "pigeonhole": "both systems hard",
        "tseitin": "both systems hard",
        "chessboard": "both systems hard",
        "random3sat": "threshold sweep",
        "ordering": "tree-like $\\gg$ general",
        "parity": "satisfiable",
        "dubois": "crafted \\textsc{unsat}",
        "flat50-115": "satisfiable",
        "uf20-91": "satisfiable",
        "sw100-8-7": "satisfiable",
        "beijing": "mixed",
    }
    rows = []
    for family in order:
        sub = df[df["family"] == family]
        if sub.empty:
            continue
        d = sub[sub["solver"] == "DPLL"]
        c = sub[sub["solver"] == "CDCL"]
        n = sub["instance"].nunique()
        d_solved = int((d["status"].isin(DECIDED)).sum())
        c_solved = int((c["status"].isin(DECIDED)).sum())

        # Medians are taken over the instances *both* solvers decided. Taking
        # each solver's median over its own solved set would compare them on
        # different instances, and the solver that timed out more would be
        # flattered by having had the hard instances removed from its average.
        both = (set(d[d["status"].isin(DECIDED)]["instance"])
                & set(c[c["status"].isin(DECIDED)]["instance"]))
        d_med = d[d["instance"].isin(both)]["time_ms"].median()
        c_med = c[c["instance"].isin(both)]["time_ms"].median()

        rows.append(
            f"{family} & {n} & {regime[family]} & "
            f"{d_solved}/{n} & {c_solved}/{n} & {len(both)} & "
            f"{'---' if pd.isna(d_med) else f'{d_med:.2f}'} & "
            f"{'---' if pd.isna(c_med) else f'{c_med:.2f}'} \\\\"
        )

    return r"""\begin{table}[t]
\centering
\small
\caption{Per-family summary. ``Solved'' counts instances decided within the
""" + f"{TIMEOUT_SECONDS:g}" + r"""\,s budget. The medians are taken over the
``both'' column --- the instances \emph{both} solvers decided --- so that the
two are compared on the same instances; a per-solver median over its own solved
set would flatter whichever solver timed out more, by removing the hard
instances from its average. Where ``both'' is small or zero the solved counts,
not the medians, carry the result. The regime column states which part of the
proof-complexity landscape each family is chosen to probe.}
\label{tab:summary}
\begin{tabular}{@{}l r l rr r rr@{}}
\toprule
& & & \multicolumn{2}{c}{solved} & &
\multicolumn{2}{c}{median ms (both solved)} \\
\cmidrule(lr){4-5}\cmidrule(lr){7-8}
family & $|{\cdot}|$ & regime & \DPLL & \CDCL & both & \DPLL & \CDCL \\
\midrule
""" + "\n".join(rows) + r"""
\bottomrule
\end{tabular}
\end{table}
"""


# ----------------------------------------------------------------------------
# Figures
# ----------------------------------------------------------------------------

def figure_pigeonhole(df: pd.DataFrame) -> None:
    sub = df[df["family"] == "pigeonhole"].copy()
    sub["n"] = sub["name"].apply(hole_n)
    budget = TIMEOUT_SECONDS * 1000

    fig, (ax_time, ax_tree) = plt.subplots(1, 2, figsize=(9.4, 3.6))

    for solver, style in (("DPLL", DPLL_STYLE), ("CDCL", CDCL_STYLE)):
        block = sub[(sub["solver"] == solver)
                    & (sub["status"].isin(DECIDED))].sort_values("n")
        ax_time.plot(block["n"], block["time_ms"], **style)
        to = sub[(sub["solver"] == solver) & ~sub["status"].isin(DECIDED)]
        mark_timeouts(ax_time, to["n"].tolist(), budget, style["color"])

    ax_time.axhline(budget, color=INK_MUTED, linewidth=0.8, linestyle=":")
    ax_time.text(0.015, budget * 1.5, "timeout", fontsize=7.5, color=INK_MUTED,
                 transform=ax_time.get_yaxis_transform())
    ax_time.set_yscale("log")
    ax_time.set_xlabel("$n$ in $\\mathrm{PHP}^{n+1}_{n}$")
    ax_time.set_ylabel("runtime (ms, log scale)")
    ax_time.set_title("CDCL loses, and by more at each step", fontsize=9.5)
    # Upper left is occupied by the timeout rule and its label.
    ax_time.legend(frameon=False, fontsize=8.5, loc="lower right")
    style_axes(ax_time, sub["n"])

    # Measured tree size against the factorial prediction. The prediction is
    # drawn as a wide pale band behind the measurement rather than a line on
    # top of it: the two agree so closely that an equally thin line would be
    # completely hidden, and a hidden reference line reads as no reference.
    dpll = sub[(sub["solver"] == "DPLL")
               & (sub["status"].isin(DECIDED))].sort_values("n")
    if len(dpll) > 1:
        base_n = int(dpll["n"].iloc[0])
        running = float(dpll["nodes"].iloc[0])
        predicted = []
        for n in dpll["n"]:
            if int(n) > base_n:
                running *= int(n)
            predicted.append(running)
        ax_tree.plot(dpll["n"], predicted, color=SERIES_BLUE, alpha=0.28,
                     linewidth=7.0, solid_capstyle="round",
                     label=f"predicted $N_{{{base_n}}}\\cdot\\prod n$")
    ax_tree.plot(dpll["n"], dpll["nodes"], color=SERIES_BLUE, marker="o",
                 markersize=6.5, linestyle="none", label="measured nodes")
    ax_tree.set_yscale("log")
    ax_tree.set_xlabel("$n$ in $\\mathrm{PHP}^{n+1}_{n}$")
    ax_tree.set_ylabel("DPLL search nodes (log scale)")
    ax_tree.set_title("Tree size grows by exactly $\\times n$", fontsize=9.5)
    ax_tree.legend(frameon=False, fontsize=8.5, loc="upper left")
    style_axes(ax_tree, sub["n"])

    fig.tight_layout()
    fig.savefig(FIGURES / "pigeonhole.pdf")
    plt.close(fig)


def figure_ordering(df: pd.DataFrame) -> None:
    sub = df[df["family"] == "ordering"].copy()
    if sub.empty:
        return
    sub["n"] = sub["name"].apply(ordering_n)
    budget = TIMEOUT_SECONDS * 1000

    fig, (ax_time, ax_work) = plt.subplots(1, 2, figsize=(9.4, 3.6))

    for solver, style in (("DPLL", DPLL_STYLE), ("CDCL", CDCL_STYLE)):
        block = sub[(sub["solver"] == solver)
                    & (sub["status"].isin(DECIDED))].sort_values("n")
        ax_time.plot(block["n"], block["time_ms"], **style)
        to = sub[(sub["solver"] == solver) & ~sub["status"].isin(DECIDED)]
        mark_timeouts(ax_time, to["n"].tolist(), budget, style["color"])

    ax_time.axhline(budget, color=INK_MUTED, linewidth=0.8, linestyle=":")
    ax_time.text(0.015, budget * 1.5, "timeout", fontsize=7.5, color=INK_MUTED,
                 transform=ax_time.get_yaxis_transform())
    ax_time.set_yscale("log")
    ax_time.set_xlabel("$n$ in $\\mathrm{LOP}_n$")
    ax_time.set_ylabel("runtime (ms, log scale)")
    ax_time.set_title("DPLL exponential, CDCL not", fontsize=9.5)
    ax_time.legend(frameon=False, fontsize=8.5, loc="lower right")
    style_axes(ax_time, sub["n"])

    dpll = sub[(sub["solver"] == "DPLL")
               & (sub["status"].isin(DECIDED))].sort_values("n")
    cdcl = sub[(sub["solver"] == "CDCL")
               & (sub["status"].isin(DECIDED))].sort_values("n")
    ax_work.plot(dpll["n"], dpll["nodes"],
                 **{**DPLL_STYLE, "label": "DPLL search nodes"})
    ax_work.plot(cdcl["n"], cdcl["conflicts"],
                 **{**CDCL_STYLE, "label": "CDCL conflicts"})
    if len(cdcl) > 2:
        # A fitted power law, not a theoretical bound: Stalmarck's O(n^3) bounds
        # the size of the shortest general-resolution proof, which is a
        # different quantity from the number of conflicts this solver needs.
        ns = cdcl["n"].astype(float).to_numpy()
        ys = cdcl["conflicts"].astype(float).to_numpy()
        logn = [math.log(v) for v in ns]
        logy = [math.log(v) for v in ys]
        count = len(logn)
        mx, my = sum(logn) / count, sum(logy) / count
        sxy = sum((a - mx) * (b - my) for a, b in zip(logn, logy))
        sxx = sum((a - mx) ** 2 for a in logn)
        degree = sxy / sxx if sxx else 0.0
        intercept = my - degree * mx
        fitted = [math.exp(intercept) * (v ** degree) for v in ns]
        ax_work.plot(ns, fitted, color=INK_MUTED, linestyle=":",
                     linewidth=1.3, label=f"fit $\\propto n^{{{degree:.1f}}}$")
    ax_work.set_yscale("log")
    ax_work.set_xlabel("$n$ in $\\mathrm{LOP}_n$")
    ax_work.set_ylabel("search steps (log scale)")
    ax_work.set_title("Exponential vs polynomial work", fontsize=9.5)
    ax_work.legend(frameon=False, fontsize=8.5, loc="upper left")
    style_axes(ax_work, sub["n"])

    fig.tight_layout()
    fig.savefig(FIGURES / "ordering.pdf")
    plt.close(fig)


def figure_tseitin(df: pd.DataFrame) -> None:
    """Tseitin: both solvers exponential, on visibly different slopes.

    Deliberately the same axes as the ordering figure, so the two can be read
    against each other: there CDCL's curve bends away from the straight line,
    here both stay straight and only the gradient differs.
    """
    sub = df[df["family"] == "tseitin"].copy()
    if sub.empty:
        return
    sub["n"] = sub["name"].str.extract(r"tseitin(\d+)").astype(int)
    budget = TIMEOUT_SECONDS * 1000

    fig, (ax_time, ax_work) = plt.subplots(1, 2, figsize=(9.4, 3.6))

    for solver, style in (("DPLL", DPLL_STYLE), ("CDCL", CDCL_STYLE)):
        block = sub[(sub["solver"] == solver)
                    & sub["status"].isin(DECIDED)].sort_values("n")
        ax_time.plot(block["n"], block["time_ms"], **style)
        to = sub[(sub["solver"] == solver) & ~sub["status"].isin(DECIDED)]
        mark_timeouts(ax_time, to["n"].tolist(), budget, style["color"])

    ax_time.axhline(budget, color=INK_MUTED, linewidth=0.8, linestyle=":")
    ax_time.text(0.015, budget * 1.5, "timeout", fontsize=7.5, color=INK_MUTED,
                 transform=ax_time.get_yaxis_transform())
    ax_time.set_yscale("log")
    ax_time.set_xlabel("vertices $n$ in the Tseitin graph")
    ax_time.set_ylabel("runtime (ms, log scale)")
    ax_time.set_title("Both exponential; CDCL far shallower", fontsize=9.5)
    ax_time.legend(frameon=False, fontsize=8.5, loc="lower right")
    style_axes(ax_time, sub["n"])

    dpll = sub[(sub["solver"] == "DPLL")
               & sub["status"].isin(DECIDED)].sort_values("n")
    cdcl = sub[(sub["solver"] == "CDCL")
               & sub["status"].isin(DECIDED)].sort_values("n")
    ax_work.plot(dpll["n"], dpll["nodes"],
                 **{**DPLL_STYLE, "label": "DPLL search nodes"})
    ax_work.plot(cdcl["n"], cdcl["conflicts"],
                 **{**CDCL_STYLE, "label": "CDCL conflicts"})
    ax_work.set_yscale("log")
    ax_work.set_xlabel("vertices $n$ in the Tseitin graph")
    ax_work.set_ylabel("search steps (log scale)")
    ax_work.set_title("Straight on a log axis: two exponentials", fontsize=9.5)
    ax_work.legend(frameon=False, fontsize=8.5, loc="lower right")
    style_axes(ax_work, sub["n"])

    fig.tight_layout()
    fig.savefig(FIGURES / "tseitin.pdf")
    plt.close(fig)


def figure_sat_scatter(df: pd.DataFrame) -> None:
    """Per-instance DPLL vs CDCL propagation counts on the satisfiable families."""
    fig, ax = plt.subplots(figsize=(4.8, 4.4))
    # Marker shape carries family identity alongside hue, so the three groups
    # stay separable in greyscale and under colour-vision deficiency.
    series = [
        ("flat50-115", "o", SERIES_BLUE),
        ("uf20-91", "^", SERIES_ORANGE),
        ("sw100-8-7", "s", SERIES_VIOLET),
    ]

    lo, hi = None, None
    for family, marker, colour in series:
        pairs = pivot(df[df["status"].isin(DECIDED)], family, "propagations")
        if pairs.empty or "DPLL" not in pairs or "CDCL" not in pairs:
            continue
        pairs = pairs.dropna()
        if pairs.empty:
            continue
        ax.scatter(pairs["DPLL"], pairs["CDCL"], s=26, alpha=0.7,
                   marker=marker, color=colour, edgecolors="none",
                   label=f"{family} ($n={len(pairs)}$)")
        low = float(pairs.min().min()) * 0.55
        high = float(pairs.max().max()) * 1.8
        lo = low if lo is None else min(lo, low)
        hi = high if hi is None else max(hi, high)

    if lo is None:
        plt.close(fig)
        return

    ax.plot([lo, hi], [lo, hi], color=INK_MUTED, linewidth=0.9, linestyle=":",
            zorder=0)
    ax.annotate("equal work", xy=(hi * 0.35, hi * 0.35), fontsize=7.5,
                color=INK_MUTED, rotation=45, rotation_mode="anchor",
                ha="right", va="bottom")
    ax.annotate("CDCL does less", xy=(0.97, 0.06), xycoords="axes fraction",
                fontsize=7.5, color=INK_MUTED, ha="right")

    ax.set_xscale("log")
    ax.set_yscale("log")
    ax.set_xlim(lo, hi)
    ax.set_ylim(lo, hi)
    ax.set_aspect("equal", adjustable="box")
    ax.set_xlabel("DPLL propagations (log scale)")
    ax.set_ylabel("CDCL propagations (log scale)")
    ax.set_title("Satisfiable families: a constant factor,\nnot a separation",
                 fontsize=9.5)
    ax.legend(frameon=False, fontsize=8, loc="upper left")
    style_axes(ax)
    fig.tight_layout()
    fig.savefig(FIGURES / "sat_scatter.pdf")
    plt.close(fig)


# ----------------------------------------------------------------------------
# In-text numbers
# ----------------------------------------------------------------------------


def fit_quality(xs, ys):
    """Fit an exponential and a power law; return which describes the data.

    Returns (exp_base, poly_degree, r2_exponential, r2_polynomial). The fits
    are descriptive. A handful of points cannot establish an asymptotic rate,
    and nothing here claims one; what they support is the weaker statement
    that two solvers are on visibly different curves.
    """
    if len(xs) < 3:
        return None
    if any(y <= 0 for y in ys):
        return None
    logy = [math.log(y) for y in ys]
    logx = [math.log(x) for x in xs]

    def linfit(a, b):
        count = len(a)
        ma, mb = sum(a) / count, sum(b) / count
        sab = sum((x - ma) * (y - mb) for x, y in zip(a, b))
        saa = sum((x - ma) ** 2 for x in a)
        sbb = sum((y - mb) ** 2 for y in b)
        slope = sab / saa if saa else 0.0
        r2 = (sab * sab) / (saa * sbb) if saa and sbb else 0.0
        return slope, r2

    exp_slope, r2_exp = linfit(xs, logy)
    poly_slope, r2_poly = linfit(logx, logy)
    return math.exp(exp_slope), poly_slope, r2_exp, r2_poly


def macro(name: str, value) -> str:
    return f"\\newcommand{{\\{name}}}{{{value}}}\n"


def write_numbers(df: pd.DataFrame) -> None:
    out = ["% Generated by product/scripts/make_paper_tables.py -- do not edit.\n"]

    instances = df["instance"].nunique()
    out.append(macro("numInstances", instances))
    out.append(macro("numRuns", len(df)))
    out.append(macro("timeoutSeconds", f"{TIMEOUT_SECONDS:g}"))

    # Timeout fidelity. The budget is polled once every 1024 search steps, so a
    # run whose steps are individually expensive can overshoot. Reporting the
    # worst observed overshoot is more useful than asserting the limit is exact.
    undecided = df[~df["status"].isin(DECIDED)]
    if not undecided.empty and TIMEOUT_SECONDS > 0:
        budget_ms = TIMEOUT_SECONDS * 1000.0
        worst = float(undecided["time_ms"].max())
        out.append(macro("timeoutRuns", fmt_int(len(undecided))))
        out.append(macro("timeoutWorstMs", f"{worst:,.0f}".replace(",", "\\,")))
        out.append(macro("timeoutWorstPercent",
                         f"{(worst / budget_ms - 1.0) * 100:.1f}"))

    sat_rows = df[df["status"] == "SAT"]
    out.append(macro("satInstances", len(sat_rows)))
    verified = int((sat_rows["model_verified"] == "yes").sum())
    out.append(macro("satVerified", verified))

    equiv = (REPO / "documents" / "paper" / "equivalence_cases.txt")
    out.append(macro("equivCases", equiv.read_text().strip()))

    repro = (REPO / "documents" / "paper" / "reproducible_rows.txt")
    if repro.exists():
        out.append(macro("reproRows", repro.read_text().strip()))

    # Cross-validation over complete families (scripts/cross_validate.py).
    # This is a correctness result, independent of the timing sweep, so it
    # covers every instance of each family rather than the timed sample.
    xval_path = REPO / "documents" / "paper" / "crossval.json"
    if xval_path.exists():
        xval = json.loads(xval_path.read_text())
        totals = xval["totals"]
        families = xval["families"]
        out.append(macro("xvRuns", fmt_int(totals["checked"])))
        out.append(macro("xvVerified", fmt_int(totals["verified"])))
        out.append(macro("xvAgreements", fmt_int(totals["agreements"])))
        out.append(macro("xvUndecided", fmt_int(totals["undecided"])))
        out.append(macro("xvFamilies", len(families)))
        out.append(macro("xvInstances",
                         fmt_int(sum(f["instances"] for f in families.values()))))
        out.append(macro("xvDisagreements",
                         fmt_int(sum(f["disagreements"] for f in families.values()))))
        out.append(macro("xvUnexpected",
                         fmt_int(sum(f["unexpected"] for f in families.values()))))
        out.append(macro("xvProblems", fmt_int(len(xval["problems"]))))
        out.append(macro("xvRejected", fmt_int(totals.get("rejected", 0))))

    # Component sizes, counted from the sources rather than transcribed, so the
    # figures in the paper cannot drift out of date.
    def loc(*relative: str) -> int:
        total = 0
        for rel in relative:
            path = REPO / rel
            if path.exists():
                total += len(path.read_text().splitlines())
        return total

    out.append(macro("sharedLoc", loc(
        "product/include/sat_types.hpp",
        "product/include/solver_budget.hpp",
        "product/include/dimacs_parser.hpp",
        "product/include/utils.hpp",
        "product/src/dimacs_parser.cpp",
        "product/src/utils.cpp",
        "product/src/main.cpp",
    )))
    out.append(macro("dpllLoc", loc(
        "product/include/dpll_solver.hpp",
        "product/src/dpll_solver.cpp",
    )))
    out.append(macro("cdclLoc", loc(
        "product/include/cdcl_solver.hpp",
        "product/src/cdcl_solver.cpp",
    )))

    # Pigeonhole ratios.
    ph = df[df["family"] == "pigeonhole"].copy()
    ph["n"] = ph["name"].apply(hole_n)
    names = {6: "holeSix", 7: "holeSeven", 8: "holeEight", 9: "holeNine",
             10: "holeTen"}
    for n, prefix in names.items():
        block = ph[ph["n"] == n]
        d = block[block["solver"] == "DPLL"]
        c = block[block["solver"] == "CDCL"]
        if d.empty or c.empty:
            continue
        d, c = d.iloc[0], c.iloc[0]
        out.append(macro(prefix + "DpllMs", f"{float(d['time_ms']):,.0f}".replace(",", "\\,")))
        out.append(macro(prefix + "CdclMs", f"{float(c['time_ms']):,.0f}".replace(",", "\\,")))
        out.append(macro(prefix + "Ratio", fmt_ratio(float(c["time_ms"]), float(d["time_ms"]))))
        out.append(macro(prefix + "DpllNodes", fmt_int(d["nodes"])))
        out.append(macro(prefix + "DpllProps", fmt_int(d["propagations"])))
        out.append(macro(prefix + "DpllDecisions", fmt_int(d["decisions"])))
        out.append(macro(prefix + "CdclConflicts", fmt_int(c["conflicts"])))
        out.append(macro(prefix + "CdclProps", fmt_int(c["propagations"])))
        out.append(macro(prefix + "CdclDecisions", fmt_int(c["decisions"])))
        out.append(macro(prefix + "Status", "undecided" if c["status"] not in DECIDED else "decided"))
        # How many fewer search steps CDCL needs to close the same instance:
        # its conflict count against the baseline's node count.
        if float(c["conflicts"]) > 0:
            out.append(macro(prefix + "StepRatio",
                             fmt_ratio(float(d["nodes"]), float(c["conflicts"]))))

    # Pigeonhole DPLL search-tree growth factors. The claim in the text is that
    # the tree grows by a factor of exactly n per increment of n, so the factors
    # are emitted rather than transcribed.
    ph_d = ph[(ph["solver"] == "DPLL")
              & ph["status"].isin(DECIDED)].sort_values("n")
    if len(ph_d) > 1:
        nodes = ph_d["nodes"].astype(float).values
        ns = ph_d["n"].astype(int).values
        factors = nodes[1:] / nodes[:-1]
        out.append(macro("holeGrowthFactors",
                         ", ".join(f"{f:.2f}" for f in factors)))
        out.append(macro("holeGrowthPredicted",
                         ", ".join(str(int(n)) for n in ns[1:])))
        # Worst-case relative deviation of the measured factor from n.
        deviation = max(abs(f - n) / n for f, n in zip(factors, ns[1:]))
        out.append(macro("holeGrowthMaxDeviation", f"{deviation * 100:.3f}"))

    # DPLL's pure-literal assignments, measured separately (see
    # scripts/measure_pure_literals.sh). They are implied assignments that the
    # propagation counter does not include and that CDCL has no analogue for, so
    # the honest comparison of "total implied assignments" needs them.
    pure_path = REPO / "product" / "results" / "csv" / "pigeonhole_pure_literals.csv"
    if pure_path.exists():
        pure = pd.read_csv(pure_path)
        for _, row in pure.iterrows():
            n = int(row["n"])
            if n not in names:
                continue
            prefix = names[n]
            unit = int(row["unit_props"])
            pures = int(row["pure_literals"])
            out.append(macro(prefix + "PureLits", fmt_int(pures)))
            out.append(macro(prefix + "TotalImplied", fmt_int(unit + pures)))
            cdcl_row = ph[(ph["n"] == n) & (ph["solver"] == "CDCL")]
            if not cdcl_row.empty:
                cdcl_props = float(cdcl_row.iloc[0]["propagations"])
                out.append(macro(prefix + "ImpliedRatio",
                                 fmt_ratio(float(unit + pures), cdcl_props)))

    # Ordering principle.
    op = df[df["family"] == "ordering"].copy()
    if not op.empty:
        op["n"] = op["name"].apply(ordering_n)
        op_d = op[op["solver"] == "DPLL"]
        op_c = op[op["solver"] == "CDCL"]
        out.append(macro("orderingCount", op["instance"].nunique()))
        out.append(macro("orderingMinN", int(op["n"].min())))
        out.append(macro("orderingMaxN", int(op["n"].max())))
        d_to = op_d[~op_d["status"].isin(DECIDED)]
        out.append(macro("orderingDpllSolved", int((op_d["status"].isin(DECIDED)).sum())))
        out.append(macro("orderingCdclSolved", int((op_c["status"].isin(DECIDED)).sum())))
        out.append(macro("orderingDpllTotal", len(op_d)))
        if not d_to.empty:
            out.append(macro("orderingDpllFirstTimeout", int(d_to["n"].min())))
        c_done = op_c[op_c["status"].isin(DECIDED)]
        if not c_done.empty:
            biggest = c_done.sort_values("n").iloc[-1]
            out.append(macro("orderingCdclMaxN", int(biggest["n"])))
            out.append(macro("orderingCdclMaxMs", f"{float(biggest['time_ms']):.1f}"))
            out.append(macro("orderingCdclMaxConflicts", fmt_int(biggest["conflicts"])))
        d_done = op_d[op_d["status"].isin(DECIDED)].sort_values("n")
        if len(d_done) > 1:
            factors = (d_done["nodes"].values[1:] / d_done["nodes"].values[:-1])
            out.append(macro("orderingDpllGrowth", f"{factors.mean():.1f}"))
            biggest_d = d_done.iloc[-1]
            out.append(macro("orderingDpllMaxN", int(biggest_d["n"])))
            out.append(macro("orderingDpllMaxMs", f"{float(biggest_d['time_ms']):,.0f}".replace(",", "\\,")))
            out.append(macro("orderingDpllMaxNodes", fmt_int(biggest_d["nodes"])))
        # Growth models. The question this family is chosen to answer is whether
        # each solver's effort is exponential or polynomial in n, so we fit both
        # models to each and report which describes the data better. The fits
        # are descriptive: eleven points cannot establish an asymptotic rate,
        # and are not claimed to.
        def _unused_fit_quality(xs, ys):
            # Returns (exp_base, poly_degree, r2_exponential, r2_polynomial).
            if len(xs) < 3:
                return None
            logy = [math.log(y) for y in ys if y > 0]
            if len(logy) != len(ys):
                return None
            logx = [math.log(x) for x in xs]

            def linfit(a, b):
                count = len(a)
                ma, mb = sum(a) / count, sum(b) / count
                sab = sum((x - ma) * (y - mb) for x, y in zip(a, b))
                saa = sum((x - ma) ** 2 for x in a)
                sbb = sum((y - mb) ** 2 for y in b)
                slope = sab / saa if saa else 0.0
                r2 = (sab * sab) / (saa * sbb) if saa and sbb else 0.0
                return slope, r2

            exp_slope, r2_exp = linfit(xs, logy)
            poly_slope, r2_poly = linfit(logx, logy)
            return math.exp(exp_slope), poly_slope, r2_exp, r2_poly

        d_fit = fit_quality(list(d_done["n"].astype(float)),
                            list(d_done["nodes"].astype(float)))
        if d_fit:
            base, degree, r2e, r2p = d_fit
            out.append(macro("orderingDpllExpBase", f"{base:.1f}"))
            out.append(macro("orderingDpllExpR", f"{r2e:.3f}"))
            out.append(macro("orderingDpllPolyR", f"{r2p:.3f}"))
            out.append(macro("orderingDpllPolyDegree", f"{degree:.1f}"))

        c_fit = fit_quality(list(c_done["n"].astype(float)),
                            list(c_done["conflicts"].astype(float)))
        if c_fit:
            base, degree, r2e, r2p = c_fit
            out.append(macro("orderingCdclExpBase", f"{base:.2f}"))
            out.append(macro("orderingCdclExpR", f"{r2e:.3f}"))
            out.append(macro("orderingCdclPolyR", f"{r2p:.3f}"))
            out.append(macro("orderingCdclPolyDegree", f"{degree:.1f}"))

        # Largest n where both solvers finished, and the ratio there.
        both = set(d_done["n"]) & set(c_done["n"])
        if both:
            n = max(both)
            dv = float(d_done[d_done["n"] == n]["time_ms"].iloc[0])
            cv = float(c_done[c_done["n"] == n]["time_ms"].iloc[0])
            out.append(macro("orderingBothMaxN", int(n)))
            out.append(macro("orderingBothRatio", fmt_ratio(dv, cv)))

    # Tseitin and mutilated chessboard. Both are families where the theory
    # says neither solver can escape exponential scaling, so for each we fit
    # both an exponential and a power law and report which describes the data.
    def emit_scaling_family(family: str, tag: str, pattern: str) -> None:
        block = df[df["family"] == family].copy()
        if block.empty:
            return
        block["n"] = block["name"].str.extract(pattern).astype(int)
        out.append(macro(tag + "Count", block["instance"].nunique()))
        out.append(macro(tag + "MinN", int(block["n"].min())))
        out.append(macro(tag + "MaxN", int(block["n"].max())))

        for solver, suffix in (("DPLL", "Dpll"), ("CDCL", "Cdcl")):
            rows = block[block["solver"] == solver]
            done = rows[rows["status"].isin(DECIDED)].sort_values("n")
            undone = rows[~rows["status"].isin(DECIDED)]
            out.append(macro(f"{tag}{suffix}Solved", len(done)))
            out.append(macro(f"{tag}{suffix}Total", len(rows)))
            if not undone.empty:
                out.append(macro(f"{tag}{suffix}FirstTimeout",
                                 int(undone["n"].min())))
            if done.empty:
                continue
            biggest = done.iloc[-1]
            out.append(macro(f"{tag}{suffix}MaxDecidedN", int(biggest["n"])))
            out.append(macro(f"{tag}{suffix}MaxMs",
                             f"{float(biggest['time_ms']):,.0f}".replace(",", "\\,")))

            effort = "nodes" if solver == "DPLL" else "conflicts"
            fit = fit_quality(list(done["n"].astype(float)),
                              list(done[effort].astype(float)))
            if fit:
                base, degree, r2e, r2p = fit
                out.append(macro(f"{tag}{suffix}ExpBase", f"{base:.2f}"))
                out.append(macro(f"{tag}{suffix}ExpR", f"{r2e:.3f}"))
                out.append(macro(f"{tag}{suffix}PolyR", f"{r2p:.3f}"))
                out.append(macro(f"{tag}{suffix}PolyDegree", f"{degree:.1f}"))

    emit_scaling_family("tseitin", "tseitin", r"tseitin(\d+)")
    emit_scaling_family("chessboard", "chess", r"chess(\d+)")

    # Random 3-SAT across the satisfiability threshold.
    rnd = df[df["family"] == "random3sat"].copy()
    if not rnd.empty:
        rnd["ratio"] = (rnd["name"].str.extract(r"-r(\d+)-")[0].astype(float) / 100)
        cdcl = rnd[(rnd["solver"] == "CDCL") & rnd["status"].isin(DECIDED)]
        out.append(macro("rndCount", rnd["instance"].nunique()))
        out.append(macro("rndVars", fmt_int(rnd["num_vars"].max())))
        if not cdcl.empty:
            out.append(macro("rndMinRatio", f"{cdcl['ratio'].min():.1f}"))
            out.append(macro("rndMaxRatio", f"{cdcl['ratio'].max():.1f}"))
            # The ratio at which the median CDCL runtime peaks.
            by_ratio = cdcl.groupby("ratio")["time_ms"].median()
            peak = by_ratio.idxmax()
            out.append(macro("rndPeakRatio", f"{peak:.2f}"))
            out.append(macro("rndPeakMs", f"{by_ratio.max():.1f}"))
            out.append(macro("rndEasyMs", f"{by_ratio.min():.2f}"))
            out.append(macro("rndPeakFactor",
                             f"{by_ratio.max() / max(by_ratio.min(), 1e-9):.0f}"))
            # Where the family flips from satisfiable to unsatisfiable.
            sat_ratios = sorted(cdcl[cdcl["status"] == "SAT"]["ratio"].unique())
            unsat_ratios = sorted(cdcl[cdcl["status"] == "UNSAT"]["ratio"].unique())
            if sat_ratios:
                out.append(macro("rndLastSatRatio", f"{max(sat_ratios):.2f}"))
            if unsat_ratios:
                out.append(macro("rndFirstUnsatRatio", f"{min(unsat_ratios):.2f}"))
            out.append(macro("rndSatCount", int((cdcl["status"] == "SAT").sum())))
            out.append(macro("rndUnsatCount", int((cdcl["status"] == "UNSAT").sum())))

    # Dubois.
    db = df[df["family"] == "dubois"]
    db_dpll = db[db["solver"] == "DPLL"]
    db_cdcl = db[db["solver"] == "CDCL"]
    solved = db_dpll[db_dpll["status"].isin(DECIDED)]
    out.append(macro("duboisDpllSolved", len(solved)))
    # Named explicitly rather than taken as "the fastest solved instance": which
    # instances a solver happens to finish depends on the timeout, so a
    # positional reference would silently change meaning between sweeps.
    smallest = db_dpll[db_dpll["name"] == "dubois20"]
    if not smallest.empty:
        row = smallest.iloc[0]
        out.append(macro("duboisTwentyDpllSeconds",
                         f"{float(row['time_ms']) / 1000:.0f}"))
        out.append(macro("duboisTwentyDpllNodes", fmt_int(row["nodes"])))
        out.append(macro("duboisTwentyDpllStatus", row["status"]))
    smallest_c = db_cdcl[db_cdcl["name"] == "dubois20"]
    if not smallest_c.empty:
        out.append(macro("duboisTwentyCdclMs",
                         f"{float(smallest_c.iloc[0]['time_ms']):.3f}"))
    out.append(macro("duboisCount", db_dpll["instance"].nunique()))
    if not db_cdcl.empty:
        out.append(macro("duboisMaxCdclMs", f"{db_cdcl['time_ms'].max():.1f}"))
        out.append(macro("duboisMaxLearned", fmt_int(db_cdcl["learned_clauses"].max())))

    # Parity: plain vs simplified encoding.
    par = df[df["family"] == "parity"].copy()
    par["simplified"] = par["name"].str.endswith("-c")
    par["size"] = par["name"].str.extract(r"par(\d+)").astype(int)
    for size in sorted(par["size"].unique()):
        tag = "parEight" if size == 8 else "parSixteen"
        block = par[par["size"] == size]
        for solver in ("DPLL", "CDCL"):
            s = block[block["solver"] == solver]
            done = s[s["status"].isin(DECIDED)]
            out.append(macro(f"{tag}{solver.title()}Solved", len(done)))
            out.append(macro(f"{tag}{solver.title()}Total", len(s)))
            if not done.empty:
                out.append(macro(f"{tag}{solver.title()}MedianMs",
                                 f"{done['time_ms'].median():.1f}"))

    # The plain-vs-simplified comparison on par16, done per matched pair rather
    # than on family medians: the medians can hide the fact that the two solvers
    # respond to simplification in opposite directions on the same instance.
    p16 = par[(par["size"] == 16) & (par["status"].isin(DECIDED))]
    for solver in ("DPLL", "CDCL"):
        sub = p16[p16["solver"] == solver]
        plain = sub[~sub["simplified"]]["time_ms"].median()
        simp = sub[sub["simplified"]]["time_ms"].median()
        if not pd.isna(plain):
            out.append(macro(f"parSixteen{solver.title()}PlainMs", f"{plain:.0f}"))
        if not pd.isna(simp):
            out.append(macro(f"parSixteen{solver.title()}SimpMs", f"{simp:.0f}"))

    p16_all = par[par["size"] == 16]
    if not p16_all.empty:
        out.append(macro("parSixteenVars", fmt_int(p16_all["num_vars"].max())))
        out.append(macro("parSixteenClauses",
                         fmt_int(p16_all["num_clauses"].max())))
        p16_d = p16_all[p16_all["solver"] == "DPLL"]
        if not p16_d.empty:
            out.append(macro("parSixteenDpllMedDecisions",
                             fmt_int(p16_d["decisions"].median())))
            rate = (p16_d["propagations"] / p16_d["time_ms"].clip(lower=1e-6)
                    * 1000).median()
            out.append(macro("parSixteenDpllPropRate", f"{rate / 1000:.0f}"))

    pairs = 0
    opposite = 0
    dpll_helped = 0
    for base in sorted({n[:-2] if n.endswith("-c") else n
                        for n in p16["name"].unique()}):
        cell = {}
        for solver in ("DPLL", "CDCL"):
            sub = p16[p16["solver"] == solver]
            plain = sub[sub["name"] == base]["time_ms"]
            simp = sub[sub["name"] == base + "-c"]["time_ms"]
            if plain.empty or simp.empty:
                cell = {}
                break
            # True when the simplified encoding is the faster of the two.
            cell[solver] = float(simp.iloc[0]) < float(plain.iloc[0])
        if len(cell) != 2:
            continue
        pairs += 1
        if cell["DPLL"] != cell["CDCL"]:
            opposite += 1
            if cell["DPLL"]:
                dpll_helped += 1
    out.append(macro("paritySimpPairs", pairs))
    out.append(macro("paritySimpOpposite", opposite))
    out.append(macro("paritySimpDpllHelped", dpll_helped))

    # Satisfiable families: propagation ratio.
    for family, tag in (("flat50-115", "flatFifty"), ("uf20-91", "ufTwenty"),
                        ("sw100-8-7", "swHundred")):
        p = pivot(df[df["status"].isin(DECIDED)], family, "propagations").dropna()
        sub = df[df["family"] == family]
        d_solved = int(sub[sub["solver"] == "DPLL"]["status"].isin(DECIDED).sum())
        c_solved = int(sub[sub["solver"] == "CDCL"]["status"].isin(DECIDED).sum())
        out.append(macro(f"{tag}Count", sub["instance"].nunique()))
        out.append(macro(f"{tag}DpllSolved", d_solved))
        out.append(macro(f"{tag}CdclSolved", c_solved))
        if not p.empty and "DPLL" in p and "CDCL" in p:
            out.append(macro(f"{tag}PropRatio",
                             f"{(p['DPLL'] / p['CDCL'].clip(lower=1)).median():.1f}"))
            out.append(macro(f"{tag}DpllMedProps", fmt_int(p["DPLL"].median())))
            out.append(macro(f"{tag}CdclMedProps", fmt_int(p["CDCL"].median())))
        cd = sub[(sub["solver"] == "CDCL") & (sub["status"].isin(DECIDED))]
        if not cd.empty:
            out.append(macro(f"{tag}CdclZeroConflict",
                             int((cd["conflicts"] == 0).sum())))
            out.append(macro(f"{tag}CdclMedianMs", f"{cd['time_ms'].median():.3f}"))
        dd = sub[(sub["solver"] == "DPLL") & (sub["status"].isin(DECIDED))]
        if not dd.empty:
            out.append(macro(f"{tag}DpllMedianMs", f"{dd['time_ms'].median():.3f}"))

        # Instance dimensions, and the search effort each solver spends. On the
        # families where one solver times out these are what distinguish a
        # search failure from a per-step cost problem, so both are emitted.
        if not sub.empty:
            out.append(macro(f"{tag}Vars", fmt_int(sub["num_vars"].max())))
            out.append(macro(f"{tag}Clauses", fmt_int(sub["num_clauses"].max())))
        all_d = sub[sub["solver"] == "DPLL"]
        if not all_d.empty:
            out.append(macro(f"{tag}DpllMedDecisions",
                             fmt_int(all_d["decisions"].median())))
            # Propagations per second, which isolates per-node cost from the
            # number of nodes the search needed.
            rate = (all_d["propagations"] / all_d["time_ms"].clip(lower=1e-6)
                    * 1000).median()
            out.append(macro(f"{tag}DpllPropRate", f"{rate / 1000:.0f}"))
        if not cd.empty:
            out.append(macro(f"{tag}CdclMedDecisions",
                             fmt_int(cd["decisions"].median())))

    # Beijing: hardest instance CDCL decided.
    bj = df[(df["family"] == "beijing") & (df["solver"] == "CDCL")]
    bj_done = bj[bj["status"].isin(DECIDED)]
    out.append(macro("beijingCount", df[df['family'] == 'beijing']["instance"].nunique()))
    out.append(macro("beijingCdclSolved", len(bj_done)))
    bj_dpll = df[(df["family"] == "beijing") & (df["solver"] == "DPLL")]
    out.append(macro("beijingDpllSolved", int((bj_dpll["status"].isin(DECIDED)).sum())))
    if not bj_done.empty:
        # The largest instance by variable count, which is not the hardest one.
        biggest = bj_done.sort_values("num_vars").iloc[-1]
        out.append(macro("beijingBiggestName",
                         r"\texttt{" + biggest["name"].replace("_", "-") + "}"))
        out.append(macro("beijingBiggestVars", fmt_int(biggest["num_vars"])))
        out.append(macro("beijingBiggestClauses", fmt_int(biggest["num_clauses"])))
        out.append(macro("beijingBiggestMs", f"{float(biggest['time_ms']):.0f}"))
        out.append(macro("beijingBiggestConflicts", fmt_int(biggest["conflicts"])))

        hardest = bj_done.sort_values("time_ms").iloc[-1]
        out.append(macro("beijingHardestName",
                         r"\texttt{" + hardest["name"].replace("_", "-") + "}"))
        out.append(macro("beijingHardestMs", f"{float(hardest['time_ms']):,.0f}".replace(",", "\\,")))
        out.append(macro("beijingHardestConflicts", fmt_int(hardest["conflicts"])))
        out.append(macro("beijingHardestProps", fmt_int(hardest["propagations"])))
        out.append(macro("beijingHardestVars", fmt_int(hardest["num_vars"])))
        out.append(macro("beijingHardestStatus", hardest["status"]))

    (TABLES / "numbers.tex").write_text("".join(out))
    print(f"wrote {TABLES / 'numbers.tex'} ({len(out) - 1} macros)")


# ----------------------------------------------------------------------------

TIMEOUT_SECONDS = 300.0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", default=str(CSV),
                        help="measurement CSV to read (default: %(default)s)")
    args = parser.parse_args()

    TABLES.mkdir(parents=True, exist_ok=True)
    FIGURES.mkdir(parents=True, exist_ok=True)

    df = load(Path(args.csv).resolve())
    global TIMEOUT_SECONDS
    if "timeout_s" in df and not df["timeout_s"].dropna().empty:
        TIMEOUT_SECONDS = float(df["timeout_s"].dropna().mode().iloc[0])

    print(f"loaded {len(df)} rows, {df['instance'].nunique()} instances, "
          f"timeout {TIMEOUT_SECONDS:g}s")
    for family, block in df.groupby("family"):
        print(f"  {family:12s} {block['instance'].nunique():4d} instances, "
              f"{len(block):4d} rows")

    write_numbers(df)

    (TABLES / "pigeonhole.tex").write_text(table_pigeonhole(df))
    (TABLES / "ordering.tex").write_text(table_ordering(df))
    (TABLES / "tseitin.tex").write_text(table_scaling(
        df, "tseitin", "tseitin",
        r"Tseitin parity formulas over random 3-regular graphs on $n$ "
        r"vertices, odd total charge. Urquhart~\cite{urquhart1987} shows these "
        r"require $2^{\Omega(n)}$ \emph{general} resolution on expanders, so "
        r"neither solver can avoid exponential scaling --- the same regime as "
        r"pigeonhole, and the opposite outcome. \textsc{to} marks a run that "
        r"exhausted the " + f"{TIMEOUT_SECONDS:g}" + r"\,s budget.",
        r"tseitin(\d+)", "$n$"))
    (TABLES / "chessboard.tex").write_text(table_scaling(
        df, "chessboard", "chessboard",
        r"Mutilated chessboard on an $n \times n$ board with two opposite "
        r"corners removed. The obstruction is a counting argument on a "
        r"two-colouring, which resolution cannot state "
        r"compactly~\cite{alekhnovich2004}.",
        r"chess(\d+)", "$n$"))
    (TABLES / "parity.tex").write_text(table_two_solver(
        df, "parity", "parity",
        r"SATLIB \texttt{par*} instances, plain and pre-simplified "
        r"(\texttt{-c}) encodings. These are Crawford's parity-\emph{learning} "
        r"problems and are satisfiable, not Tseitin expander formulas "
        r"(Section~\ref{sec:misidentification}); no refutation is constructed, "
        r"so the gap here measures search guidance rather than proof-system "
        r"power. Note that simplification moves the two solvers in opposite "
        r"directions on every matched pair; see Section~\ref{sec:parity}.",
        order=lambda n: (int(re.search(r"par(\d+)", n).group(1)),
                         n.endswith("-c"), n)))
    (TABLES / "dubois.tex").write_text(table_two_solver(
        df, "dubois", "dubois",
        r"Dubois chain formulas. \CDCL\ decides the whole family in "
        r"milliseconds; \DPLL\ needs tens of seconds on the smallest member "
        r"and exceeds the budget on the rest.",
        order=lambda n: int(re.search(r"(\d+)", n).group(1))))
    (TABLES / "beijing.tex").write_text(table_two_solver(
        df, "beijing", "beijing",
        r"SAT Competition Beijing sample: the largest and least structured "
        r"instances in the study."))
    (TABLES / "summary.tex").write_text(table_summary(df))

    figure_pigeonhole(df)
    figure_ordering(df)
    figure_tseitin(df)
    figure_sat_scatter(df)
    print(f"wrote tables to {TABLES} and figures to {FIGURES}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
