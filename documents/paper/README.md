# When Clause Learning Pays and When It Does Not

Source for the preprint. **No quantitative claim in `main.tex` is typed by
hand** — every table, figure and in-text number is generated from the
measurement CSV, so the text cannot drift away from the data.

## Layout

| Path | Generated? | What it is |
| --- | --- | --- |
| `main.tex` | hand-written | the paper; contains no measured numbers, only macro references |
| `tables/numbers.tex` | generated | ~190 `\newcommand` macros, one per in-text figure |
| `tables/*.tex` | generated | one `booktabs` table per benchmark family |
| `figures/*.pdf` | generated | scaling plots |
| `crossval.json` | generated | cross-validation report (correctness, not timing) |
| `equivalence_cases.txt` | generated | number of cases the equivalence check compared |
| `reproducible_rows.txt` | generated | number of rows the reproducibility check re-derived |
| `tables/_stubs.tex` | temporary | placeholder macros while a measurement is pending — **delete before publishing** |

Everything in the "generated" rows is reproduced by
`product/scripts/make_paper_tables.py` from
`product/results/csv/paper_results.csv`.

## Build

From the repository root:

```bash
python3 product/scripts/make_paper_tables.py \
    --csv product/results/csv/paper_results.csv
python3 product/scripts/check_paper.py
cd documents/paper && tectonic -X compile main.tex
```

or simply `make paper`.

`check_paper.py` is worth running first. It catches the two failure modes this
setup is prone to: a macro the text references but the generator no longer
emits (which LaTeX reports as an undefined control sequence, far from the
cause), and over-escaped row breaks in a generated table.

## Before posting

1. Re-run the measurements if the solver changed — see *Reproducing the Paper*
   in the top-level `README.md`.
2. Delete `tables/_stubs.tex` and remove its `\input` from `main.tex`. Any
   remaining `??` in the PDF means a measurement is missing.
3. Replace `REPLACE-ME` in the artifact URL (`\ARTIFACTURL` in the preamble).
4. Check the compile log: `grep -c Overfull main.log` should stay small, and
   `check_paper.py` should report no undefined references or citations.

## Why it is built this way

The study it replaces had nine transcription errors between its data and its
prose, including a runtime quoted five times too low and a growth rate that did
not match its own table. Generating the numbers removes that entire class of
error: the text and the data cannot disagree, because there is only one copy.
