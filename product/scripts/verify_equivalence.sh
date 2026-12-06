#!/usr/bin/env bash
# Check that the current solvers explore exactly the same search as a reference
# revision.
#
# Several optimisations in this repository are intended to change constant
# factors only: removing a provably redundant full-formula scan from DPLL's
# propagation loop, reusing CDCL's conflict-analysis buffers instead of
# allocating them per conflict, and replacing a per-candidate scan in clause
# reduction with a single marking pass. "Intended to" is not evidence, so this
# script tests it: for every instance it compares the verdict and the decision
# and propagation counts between the two builds. Any difference means the
# optimisation changed the search and the speedup is not a constant factor.
#
# Usage:
#   bash product/scripts/verify_equivalence.sh <git-ref> [instance-list-file]
#
# Example:
#   bash product/scripts/verify_equivalence.sh HEAD~1
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
REF="${1:-}"
LIST="${2:-}"

if [ -z "$REF" ]; then
  echo "usage: bash product/scripts/verify_equivalence.sh <git-ref> [instance-list]" >&2
  exit 2
fi

CURRENT="$REPO_ROOT/product/bin/sat_solver"
if [ ! -x "$CURRENT" ]; then
  echo "error: current solver not built. Run: bash product/scripts/build.sh" >&2
  exit 1
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/sat_equiv.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

echo "extracting reference revision $REF ..."
if ! git -C "$REPO_ROOT" rev-parse --verify --quiet "$REF" > /dev/null; then
  echo "error: no such git revision: $REF" >&2
  exit 1
fi
git -C "$REPO_ROOT" archive "$REF" product/src product/include | tar -x -C "$WORK"

echo "building reference solver ..."
# Reuse the main build's compiler detection without triggering a build.
CXX_LINE=$(bash "$REPO_ROOT/product/scripts/build.sh" --print-compiler 2>&1 | head -1) || true
COMPILER=$(sed -n 's/^compiler: \([^ ]*\).*/\1/p' <<< "$CXX_LINE")
SDK=$(sed -n 's/^compiler: [^ ]* -isysroot \(.*\)$/\1/p' <<< "$CXX_LINE")
[ -n "$COMPILER" ] || COMPILER=c++
SDK_FLAGS=()
[ -n "$SDK" ] && SDK_FLAGS=(-isysroot "$SDK")

"$COMPILER" "${SDK_FLAGS[@]}" -std=c++17 -O2 -DNDEBUG \
  -I "$WORK/product/include" \
  "$WORK/product/src/main.cpp" \
  "$WORK/product/src/dpll_solver.cpp" \
  "$WORK/product/src/cdcl_solver.cpp" \
  "$WORK/product/src/dimacs_parser.cpp" \
  "$WORK/product/src/utils.cpp" \
  -o "$WORK/sat_solver_ref" || { echo "reference build failed" >&2; exit 1; }

# Default battery: instances that the *reference* build can finish quickly.
#
# The reference revision predates the timeout, so an instance the baseline
# cannot decide would hang this script indefinitely. That rules out
# SW100-8-7 entirely, where DPLL never finishes. Dubois is represented by its
# smallest member, which takes about 45 s per build.
if [ -z "$LIST" ]; then
  LIST="$WORK/battery.txt"
  {
    ls "$REPO_ROOT"/product/benchmarks/dimacs/pigeon-hole/hole[678].cnf 2>/dev/null
    ls "$REPO_ROOT"/product/benchmarks/dimacs/dubois/dubois20.cnf 2>/dev/null
    ls "$REPO_ROOT"/product/benchmarks/crafted/ordering/ordering0[6789].cnf 2>/dev/null
    ls "$REPO_ROOT"/product/benchmarks/dimacs/parity/par8-*.cnf 2>/dev/null
    ls "$REPO_ROOT"/product/benchmarks/satlib/uf20-91/uf20-0[1-9].cnf 2>/dev/null
    ls "$REPO_ROOT"/product/benchmarks/satlib/flat30-60/flat30-[1-5].cnf 2>/dev/null
    ls "$REPO_ROOT"/product/benchmarks/satlib/flat50-115/flat50-[1-5].cnf 2>/dev/null
    ls "$REPO_ROOT"/product/benchmarks/satlib/aim/aim-50-1_6-no-1.cnf 2>/dev/null
    ls "$REPO_ROOT"/product/benchmarks/sat-competition-bejing/2bitcomp_5.cnf 2>/dev/null
    ls "$REPO_ROOT"/product/tests/cnf/*.cnf 2>/dev/null
  } > "$LIST"
fi

extract() {  # $1 = output line, $2 = key
  sed -n "s/.*[ =]$2=\([0-9]*\).*/\1/p" <<< " $1"
}

pass=0
fail=0
cd "$REPO_ROOT"

while read -r cnf; do
  [ -n "$cnf" ] && [ -f "$cnf" ] || continue
  for mode in dpll cdcl; do
    # The reference revision may predate --quiet/--no-model, so fall back to
    # its original positional invocation when the flags are rejected.
    new_line=$("$CURRENT" "--$mode" --quiet --no-model "$cnf" 2>/dev/null | tail -1)
    ref_line=$("$WORK/sat_solver_ref" "--$mode" --quiet --no-model "$cnf" 2>/dev/null | tail -1)
    if [ -z "$ref_line" ]; then
      ref_line=$("$WORK/sat_solver_ref" "--$mode" "$cnf" 2>/dev/null | tail -1)
      ref_verdict=$("$WORK/sat_solver_ref" "--$mode" "$cnf" 2>/dev/null \
                    | grep -oE '^(SAT|UNSAT)' | head -1)
    else
      ref_verdict=$(sed -n 's/.*status=\([A-Z_]*\).*/\1/p' <<< "$ref_line")
    fi

    new_verdict=$(sed -n 's/.*status=\([A-Z_]*\).*/\1/p' <<< "$new_line")
    new_dec=$(extract "$new_line" decisions)
    ref_dec=$(extract "$ref_line" decisions)
    if [ "$mode" = "dpll" ]; then
      new_prop=$(extract "$new_line" propagations)
      ref_prop=$(extract "$ref_line" unit_propagations)
      [ -n "$ref_prop" ] || ref_prop=$(extract "$ref_line" propagations)
    else
      new_prop=$(extract "$new_line" propagations)
      ref_prop=$(extract "$ref_line" propagations)
    fi

    if [ "$new_verdict" = "$ref_verdict" ] && [ "$new_dec" = "$ref_dec" ] \
       && [ "$new_prop" = "$ref_prop" ]; then
      pass=$((pass + 1))
    else
      fail=$((fail + 1))
      printf "  DIFFERS %-5s %-26s ref[%s dec=%s prop=%s]  new[%s dec=%s prop=%s]\n" \
        "$mode" "$(basename "$cnf")" \
        "$ref_verdict" "$ref_dec" "$ref_prop" \
        "$new_verdict" "$new_dec" "$new_prop"
    fi
  done
done < "$LIST"

echo
echo "equivalence vs $REF: $pass identical, $fail differing"
if [ "$fail" -gt 0 ]; then
  echo "the optimisations changed the search; speedups are NOT constant-factor" >&2
  exit 1
fi
echo "verdict, decision and propagation counts are identical on every case"
echo "$pass" > "$REPO_ROOT/documents/paper/equivalence_cases.txt"
echo "(count written to documents/paper/equivalence_cases.txt)"
