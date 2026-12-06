#!/usr/bin/env bash
# Run one solver over one benchmark family and print a terminal table.
#
# For a full, CSV-producing sweep across all families use
# product/scripts/run_benchmarks.py instead; this script is the quick look.
#
# Runtimes come from the solver's own timer rather than from `date` around the
# process. Most instances in these families finish in well under a millisecond,
# which is far below process start-up cost, so timing the process instead of the
# search measures mostly `exec`.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

SOLVER_BIN="$REPO_ROOT/product/bin/sat_solver"
SOLVER="${SOLVER:-dpll}"
DIR="${DIR:-$REPO_ROOT/product/benchmarks/satlib/uf20-91}"
TIMEOUT="${TIMEOUT:-60}"

usage() {
  cat >&2 <<USAGE
Usage: [SOLVER=dpll|cdcl] [DIR=<benchmark dir>] [TIMEOUT=<sec>] bash $0

  SOLVER   which solver to run           (default: dpll)
  DIR      directory of .cnf instances   (default: satlib/uf20-91)
  TIMEOUT  per-instance budget, seconds  (default: 60)

Example:
  SOLVER=cdcl DIR=$REPO_ROOT/product/benchmarks/dimacs/dubois TIMEOUT=10 bash $0
USAGE
}

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  usage
  exit 0
fi

if [ ! -x "$SOLVER_BIN" ]; then
  echo "error: solver not built. Run: bash product/scripts/build.sh" >&2
  exit 1
fi

if [ ! -d "$DIR" ]; then
  echo "error: no such directory: $DIR" >&2
  exit 1
fi

if [ "$SOLVER" != "dpll" ] && [ "$SOLVER" != "cdcl" ]; then
  echo "error: SOLVER must be dpll or cdcl, got '$SOLVER'" >&2
  exit 1
fi

echo "solver=$SOLVER  timeout=${TIMEOUT}s  dir=$DIR"
printf "%-28s %12s %10s %12s %12s\n" "File" "Time(ms)" "Result" "Decisions" "Props"
printf "%-28s %12s %10s %12s %12s\n" \
  "----------------------------" "------------" "----------" "------------" "------------"

solved=0
timedout=0
shopt -s nullglob

for file in "$DIR"/*.cnf; do
  # The solver enforces the budget itself and still reports the statistics it
  # accumulated, so a timed-out instance yields a usable row.
  line=$("$SOLVER_BIN" "--$SOLVER" --quiet --no-model --adaptive \
           --timeout "$TIMEOUT" "$file" 2>/dev/null | tail -1) || true

  if [ -z "$line" ]; then
    printf "%-28s %12s %10s %12s %12s\n" "$(basename "$file")" "-" "ERROR" "-" "-"
    continue
  fi

  # Pull the fields out of the solver's key=value summary line.
  status=$(sed -n 's/.*status=\([A-Z]*\).*/\1/p' <<< "$line")
  time_ms=$(sed -n 's/.*time_ms=\([0-9.]*\).*/\1/p' <<< "$line")
  decisions=$(sed -n 's/.* decisions=\([0-9]*\).*/\1/p' <<< "$line")
  props=$(sed -n 's/.* propagations=\([0-9]*\).*/\1/p' <<< "$line")

  if [ "$status" = "TIMEOUT" ]; then
    timedout=$((timedout + 1))
  else
    solved=$((solved + 1))
  fi

  printf "%-28s %12s %10s %12s %12s\n" \
    "$(basename "$file")" "${time_ms:--}" "${status:-?}" \
    "${decisions:--}" "${props:--}"
done

echo
echo "solved $solved, timed out $timedout"
