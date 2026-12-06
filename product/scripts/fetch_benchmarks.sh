#!/usr/bin/env bash
# Download the third-party benchmark families used by the paper.
#
# This repository ships the families it generates itself (product/benchmarks/
# crafted/) in full, plus a small representative sample of each third-party
# family, so the test suite and a quick look at every regime work from a clean
# clone. The complete SATLIB, DIMACS and SAT Competition sets are other
# people's data and are fetched rather than redistributed here.
#
# Every URL below was checked against the live SATLIB mirror. If one 404s, the
# collection has moved: see https://www.cs.ubc.ca/~hoos/SATLIB/benchm.html
#
# Usage:
#   bash product/scripts/fetch_benchmarks.sh            # all families
#   bash product/scripts/fetch_benchmarks.sh uf20-91    # just one
#   bash product/scripts/fetch_benchmarks.sh --list
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BENCH="$REPO_ROOT/product/benchmarks"
SATLIB="https://www.cs.ubc.ca/~hoos/SATLIB/Benchmarks/SAT"

# name | destination (relative to product/benchmarks) | archive URL
FAMILIES=(
  "uf20-91|satlib/uf20-91|$SATLIB/RND3SAT/uf20-91.tar.gz"
  "flat50-115|satlib/flat50-115|$SATLIB/GCP/flat50-115.tar.gz"
  "flat30-60|satlib/flat30-60|$SATLIB/GCP/flat30-60.tar.gz"
  "aim|satlib/aim|$SATLIB/DIMACS/AIM/aim.tar.gz"
  "dubois|dimacs/dubois|$SATLIB/DIMACS/DUBOIS/dubois.tar.gz"
  "parity|dimacs/parity|$SATLIB/DIMACS/PARITY/parity.tar.gz"
  "pigeon-hole|dimacs/pigeon-hole|$SATLIB/DIMACS/PHOLE/pigeon-hole.tar.gz"
  "beijing|sat-competition-bejing|$SATLIB/Bejing/bejing.tar.gz"
)

usage() {
  cat <<USAGE
Usage: bash product/scripts/fetch_benchmarks.sh [family ...]

With no arguments, downloads every family below. Existing files are left
alone, so re-running is cheap and safe.

Families:
USAGE
  for entry in "${FAMILIES[@]}"; do
    IFS='|' read -r name dest _ <<< "$entry"
    printf "  %-14s -> product/benchmarks/%s\n" "$name" "$dest"
  done
  cat <<'USAGE'

Not fetched automatically:
  SW100-8-7      SATLIB's small-world graph-colouring set. We could not verify
                 a stable archive URL for it, so three representative
                 instances are bundled in the repository instead. The full set
                 is linked from https://www.cs.ubc.ca/~hoos/SATLIB/benchm.html

Already in the repository, no download needed:
  crafted/ordering, crafted/tseitin, crafted/chessboard, crafted/random3sat
  (regenerate with product/scripts/gen_ordering.py and gen_crafted.py)
USAGE
}

if [ "${1:-}" = "--list" ] || [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  usage
  exit 0
fi

command -v curl >/dev/null || { echo "error: curl is required" >&2; exit 1; }

wanted=("$@")
failed=0
fetched=0

for entry in "${FAMILIES[@]}"; do
  IFS='|' read -r name dest url <<< "$entry"

  if [ ${#wanted[@]} -gt 0 ]; then
    match=0
    for w in "${wanted[@]}"; do [ "$w" = "$name" ] && match=1; done
    [ "$match" = 1 ] || continue
  fi

  target="$BENCH/$dest"
  mkdir -p "$target"

  before=$(find "$target" -name '*.cnf' | wc -l | tr -d ' ')
  printf "%-14s " "$name"

  tmp="$(mktemp -d)"
  if ! curl -fsSL --max-time 300 "$url" -o "$tmp/archive.tar.gz"; then
    echo "DOWNLOAD FAILED ($url)"
    rm -rf "$tmp"
    failed=$((failed + 1))
    continue
  fi

  if ! tar -xzf "$tmp/archive.tar.gz" -C "$tmp" 2>/dev/null; then
    echo "EXTRACT FAILED"
    rm -rf "$tmp"
    failed=$((failed + 1))
    continue
  fi

  # Archives vary in whether they contain a top-level directory, so collect
  # the .cnf files wherever they landed. -n keeps instances already present,
  # which makes re-running idempotent.
  find "$tmp" -name '*.cnf' -exec cp -n {} "$target/" \; 2>/dev/null
  rm -rf "$tmp"

  after=$(find "$target" -name '*.cnf' | wc -l | tr -d ' ')
  echo "$after instances (+$((after - before)))"
  fetched=$((fetched + 1))
done

echo
echo "fetched $fetched families, $failed failed"
echo "total instances: $(find "$BENCH" -name '*.cnf' | wc -l | tr -d ' ')"

if [ "$failed" -gt 0 ]; then
  echo "see https://www.cs.ubc.ca/~hoos/SATLIB/benchm.html if a URL has moved" >&2
  exit 1
fi
