#!/usr/bin/env python3
"""Check the paper for undefined generated macros and unresolved references.

The paper takes every measurement from generated macros, which means a renamed
or missing macro shows up as a LaTeX "Undefined control sequence" rather than
as a wrong number. That is the safe failure mode, but it is easier to fix when
reported directly. This script also flags the reverse case: macros that are
generated but never used, which usually means a claim was dropped from the text.

Usage:
    python3 product/scripts/check_paper.py
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
PAPER = REPO / "documents" / "paper"
MAIN = PAPER / "main.tex"
NUMBERS = PAPER / "tables" / "numbers.tex"

# Macros defined in main.tex's preamble rather than generated.
LOCAL_MACROS = {"PHP", "DPLL", "CDCL", "doi"}


def defined_macros(path: Path) -> set[str]:
    if not path.exists():
        return set()
    return set(re.findall(r"\\newcommand\{\\(\w+)\}", path.read_text()))


def used_macros(sources: list[Path]) -> dict[str, list[str]]:
    """Map each custom macro name to the files that use it."""
    # Commands that are part of LaTeX, the document class or the loaded
    # packages. Anything else with no definition is a generation error.
    known = set("""
        documentclass usepackage input include includegraphics newcommand
        renewcommand begin end section subsection subsubsection paragraph
        title author date maketitle label ref cite textbf textit emph texttt
        textsc item newtheorem url href footnote caption centering small
        toprule midrule bottomrule cmidrule multicolumn frac mathrm Omega
        approx times cdot le ge gg ll sim bot vee bar dots dag
        bibitem thebibliography bibliography aa o O ss
        left right quad qquad hspace vspace noindent par
        maxItems hidelinks utf inputenc fontenc geometry
        amsmath amssymb amsthm booktabs graphicx microtype xcolor
        linewidth textwidth today
    """.split())

    uses: dict[str, list[str]] = {}
    for path in sources:
        text = path.read_text()
        # Strip comments so commented-out macros are not counted.
        text = re.sub(r"(?<!\\)%.*", "", text)
        for name in re.findall(r"\\([A-Za-z]+)", text):
            if name in known:
                continue
            uses.setdefault(name, [])
            if path.name not in uses[name]:
                uses[name].append(path.name)
    return uses


def main() -> int:
    if not MAIN.exists():
        sys.exit(f"paper not found: {MAIN}")

    generated = defined_macros(NUMBERS)
    local = defined_macros(MAIN) | LOCAL_MACROS

    sources = [MAIN] + sorted((PAPER / "tables").glob("*.tex"))
    sources = [p for p in sources if p.name != "numbers.tex"]
    uses = used_macros(sources)

    # A used macro is fine if it is generated, defined locally, or a LaTeX
    # command we did not enumerate. We can only report the first two
    # categories reliably, so we flag names that look like our own
    # camelCase generated macros.
    suspicious = []
    for name, files in sorted(uses.items()):
        if name in generated or name in local:
            continue
        # Our generated macros are camelCase with a lowercase first letter and
        # at least one internal capital; LaTeX primitives are not.
        if re.fullmatch(r"[a-z]+[A-Z]\w*", name):
            suspicious.append((name, files))

    unused = sorted(generated - set(uses))

    status = 0
    if suspicious:
        status = 1
        print("UNDEFINED generated macros (used in the paper, not generated):")
        for name, files in suspicious:
            print(f"  \\{name:32s} used in {', '.join(files)}")
    else:
        print(f"all generated macros used in the paper are defined "
              f"({len(generated)} generated)")

    if unused:
        print(f"\nnote: {len(unused)} generated macros are never used:")
        for name in unused:
            print(f"  \\{name}")

    # Over-escaped row breaks. Table bodies are built in f-strings (where a
    # LaTeX "\\" is written "\\\\") and table headers in raw strings (where it is
    # written "\\"). Mixing the two conventions produces four backslashes,
    # which LaTeX reads as two row breaks and which is easy to miss in a
    # generated file.
    escaping = []
    for path in sorted((PAPER / "tables").glob("*.tex")):
        text = path.read_text()
        for match in re.finditer(r"(?<!\\)\\{3,}(?!\\)", text):
            line = text.count("\n", 0, match.start()) + 1
            escaping.append(f"{path.name}:{line}: {len(match.group())} consecutive backslashes")

    if escaping:
        status = 1
        print("\nOVER-ESCAPED row breaks in generated tables:")
        for problem in escaping:
            print(f"  {problem}")
    else:
        print("table row-break escaping is correct")

    # Unresolved cross-references, detectable from the compiled log.
    log = PAPER / "main.log"
    if log.exists():
        text = log.read_text(errors="replace")
        undefined_refs = sorted(set(re.findall(
            r"Reference `([^']+)' on page \d+ undefined", text)))
        undefined_cites = sorted(set(re.findall(
            r"Citation `([^']+)' on page \d+ undefined", text)))
        if undefined_refs:
            status = 1
            print(f"\nUNDEFINED references in main.log: "
                  f"{', '.join(undefined_refs)}")
        if undefined_cites:
            status = 1
            print(f"\nUNDEFINED citations in main.log: "
                  f"{', '.join(undefined_cites)}")
        if not undefined_refs and not undefined_cites:
            print("no undefined references or citations in main.log")
        print("(main.log reflects the last compile; recompile twice to resolve "
              "forward references before trusting this)")

    return status


if __name__ == "__main__":
    raise SystemExit(main())
