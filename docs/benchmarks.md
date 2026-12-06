# Benchmarks

Every family here exists to probe a specific region of the proof-complexity
landscape, or to act as a control. This page says what each one is, why it is
included, and what the two solvers do on it.

## The three regimes

A complete solver's run on an unsatisfiable formula is a refutation, so DPLL
is bounded below by tree-like resolution and CDCL by general resolution. That
gives three cases, and the families are chosen to populate all of them.

| Regime | Families | Expectation |
| --- | --- | --- |
| General resolution exponentially shorter | `ordering` | CDCL wins outright |
| Both systems exponentially hard | `pigeonhole`, `tseitin`, `chessboard` | no separation — but see below |
| Satisfiable | `uf20-91`, `flat50-115`, `SW100-8-7`, `parity`, `random3sat` | no refutation, so bounds are silent |

The middle row is the interesting one. A theorem that both proof systems are
hard rules out a *separation*; it does **not** say which solver is faster.
Within that regime this project observes both outcomes — CDCL wins
comfortably on Tseitin and the chessboard, and loses on pigeonhole.

## Generated families

Four families are generated rather than downloaded. Their satisfiability
follows from the construction, so a wrong answer is detectable without
trusting a label, and the generators are seeded, so the instances are
reproducible byte for byte.

```bash
python3 product/scripts/gen_ordering.py --min 6 --max 16
python3 product/scripts/gen_crafted.py all
```

### `ordering` — linear ordering principle (UNSAT)

`LOP_n` asserts that a finite linear order on n elements has no minimal
element. Variables are `x_{i,j}` meaning "i < j", with antisymmetry,
transitivity, totality, and a "no minimum" clause per element.

General resolution refutes it in `O(n^3)` (Stålmarck 1996); tree-like
resolution requires `2^Ω(n)` (Bonet and Galesi 2001). **This is the canonical
separator**, and the family on which the DPLL/CDCL gap should be largest.

It is also where the strongest available theoretical statement about these two
algorithms lives: Samar, Vinyals and Ganesh (2026) prove that a deterministic
CDCL configuration decides the ordering principle in polynomial time, and that
this separates it exponentially from every DPLL configuration.

Measured: DPLL's search effort fits an exponential (R² = 0.998, base 6.8 per
increment) and times out from n = 12. CDCL's fits a power law (R² = 0.992,
about n^6.1) and reaches n = 16 in 154 ms.

> CDCL's exponent sits well above the `O(n^3)` bound on the *shortest* general
> refutation. There is no contradiction — the number of conflicts a solver
> needs is not the size of the optimal proof — but it is a concrete instance
> of the gap between having access to a proof system and realising its power.

### `tseitin` — parity formulas over expanders (UNSAT)

One variable per edge of a random 3-regular graph; each vertex demands that
the parity of its incident edges equal its charge. Summing all the constraints
counts every edge twice, so the formula is satisfiable exactly when the total
charge is even — the generator forces it odd.

On expanders these require `2^Ω(n)` **general** resolution (Urquhart 1987), so
both solvers must scale exponentially. Measured: they do. Both fit
exponentials — DPLL R² = 0.998, CDCL R² = 0.960 — with bases 1.38 and 1.14
per added vertex. In the committed family DPLL times out from n = 50 and CDCL from n = 80.

Two reasons this family earns its place:

1. A second instance of the hard-for-both regime guards against reading one
   family's behaviour as the regime's. Pigeonhole alone would have supported
   the false generalisation that clause learning always costs more than it
   saves when both systems are hard.
2. **These are the formulas SATLIB's `par*` instances are commonly mistaken
   for.** Having the real thing alongside makes the distinction concrete.

### `chessboard` — mutilated chessboard (UNSAT)

Tile an `n × n` board with dominoes after removing two opposite corners. The
removed corners share a colour, so the two colour classes have unequal size
while every domino covers one of each. Resolution cannot state that argument
compactly (Alekhnovich 2004).

A counting obstruction rather than pigeonhole's symmetry obstruction.
Measured: DPLL times out from a 10×10 board; CDCL reaches 14×14.

### `random3sat` — the satisfiability threshold (mixed)

Uniform random 3-SAT on 150 variables at clause-to-variable ratios from 3.0 to
6.0, three instances per ratio. The threshold lies near 4.26: below it
instances are satisfiable with high probability, above it unsatisfiable, and
difficulty peaks at the crossing.

This is a **control**. It varies difficulty along an axis that has nothing to
do with refutation structure, so a solver pair differing only through proof
complexity should show no interesting pattern here — and none appears. The
easy–hard–easy curve is textbook, with the SAT/UNSAT flip landing exactly at
4.26.

## Third-party families

Shipped as a representative sample; fetch the full sets with:

```bash
bash product/scripts/fetch_benchmarks.sh --list
bash product/scripts/fetch_benchmarks.sh
```

| Family | Status | Note |
| --- | --- | --- |
| `dimacs/pigeon-hole` | UNSAT | `PHP^{n+1}_n`. Exponential for general resolution (Haken 1985) — hard for both. The family where CDCL *loses*. |
| `dimacs/dubois` | UNSAT | Crafted chain formulas. CDCL decides all in under a millisecond; DPLL manages only the two smallest. |
| `dimacs/parity` | **SAT** | See the warning below. |
| `satlib/uf20-91` | SAT | Random 3-SAT at the threshold, 20 variables. |
| `satlib/flat50-115` | SAT | Flat graph colouring: 50 vertices, 115 edges, 1000 instances. |
| `satlib/SW100-8-7` | SAT | Small-world graph colouring: **500 variables, 3100 clauses**. |
| `satlib/aim` | mixed | Artificially generated 3-SAT. |
| `sat-competition-bejing` | mixed | The largest instances here, up to 22 500 variables. |

## Two traps

Both produce plausible numbers for the wrong question, and neither announces
itself. Of the 3 355 benchmark files originally in this project, two had
headers that disagreed with their bodies.

### `par*` is not Tseitin

SATLIB's `par8`/`par16`/`par32` instances are **not** Tseitin parity formulas
over expanders. They are Crawford's encodings of the problem of *learning* a
parity function from examples, and they are **satisfiable** — a fact recorded
in the comment header of every file.

Resolution lower bounds are therefore irrelevant to them: neither solver
constructs a refutation, so no separation between tree-like and general
resolution can be observed on this family, whatever the measured runtime gap.
They remain a useful satisfiable benchmark and are reported as one.

Tseitin formulas over expanders would not serve as a separator either —
Urquhart's bound makes them exponentially hard for *general* resolution too,
which puts them with pigeonhole rather than with the ordering principle.

### `dubois100.cnf` is truncated

As distributed it declares 800 clauses and contains 598. The missing
constraints make it **satisfiable**, in a family that is otherwise uniformly
unsatisfiable, and both solvers duly report SAT with a verified model.

A truncated formula is a well-formed smaller formula, so nothing looks wrong:
the solver answers the question it was actually given. The parser now rejects
any file whose header disagrees with its body, and the CI validates every
benchmark file on each run.

## Size is not difficulty

The Beijing sample makes a point none of the crafted families can. Its largest
instance, `ewddr2-10-by-5-8`, has 22 500 variables and 123 329 clauses, and
CDCL decides it in 70 ms after 15 conflicts. The hardest, `2bitadd_10`, has
590 variables — one thirty-eighth as many — and takes 3.7 s, 101 047 conflicts
and 5.3 million propagations. It is also the one unsatisfiable instance in the
sample.

What makes an instance hard is the structure of the reasoning it demands, not
its dimensions.
