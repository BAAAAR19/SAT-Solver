#!/usr/bin/env bash
# Measure DPLL's pure-literal assignment count on the pigeonhole family.
#
# The solver reports this on stdout but deliberately keeps it out of the shared
# CSV schema: it is a DPLL-only quantity with no CDCL counterpart. The paper
# needs it to compare *total implied assignments* between the two solvers
# honestly, since DPLL's propagation counter covers unit propagations only.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SOLVER="$REPO_ROOT/product/bin/sat_solver"
OUT="$REPO_ROOT/product/results/csv/pigeonhole_pure_literals.csv"
TIMEOUT="${TIMEOUT:-120}"

mkdir -p "$(dirname "$OUT")"
echo "n,status,unit_props,pure_literals,total_implied" > "$OUT"

for n in 6 7 8 9 10; do
  cnf="$REPO_ROOT/product/benchmarks/dimacs/pigeon-hole/hole$n.cnf"
  [ -f "$cnf" ] || continue

  line=$("$SOLVER" --dpll --quiet --no-model --timeout "$TIMEOUT" "$cnf" | tail -1)
  status=$(sed -n 's/.*status=\([A-Z]*\).*/\1/p' <<< "$line")
  props=$(sed -n 's/.* propagations=\([0-9]*\).*/\1/p' <<< "$line")
  pures=$(sed -n 's/.* pure_literals=\([0-9]*\).*/\1/p' <<< "$line")

  if [ "$status" = "UNSAT" ]; then
    echo "$n,$status,$props,$pures,$((props + pures))" >> "$OUT"
    printf "hole%-3s %-8s unit=%-12s pure=%-10s total=%s\n" \
      "$n" "$status" "$props" "$pures" "$((props + pures))"
  else
    printf "hole%-3s %-8s (excluded: not decided within %ss)\n" "$n" "$status" "$TIMEOUT"
  fi
done

echo "wrote $OUT"
