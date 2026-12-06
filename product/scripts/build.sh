#!/usr/bin/env bash
# Build the solver and test runner without depending on make.
#
# On macOS the system `make` and the default `c++` are Xcode shims that refuse
# to run until the Xcode licence has been accepted, even when the Command Line
# Tools are installed and sufficient. This script finds a working compiler and,
# if needed, an SDK to point it at.
#
# Sources are listed explicitly: a wildcard over src/ picks up stray editor and
# download artifacts, which link as duplicate symbols.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PRODUCT="$REPO_ROOT/product"
BIN="$PRODUCT/bin"

SOLVER_SRC=(
  "$PRODUCT/src/dpll_solver.cpp"
  "$PRODUCT/src/cdcl_solver.cpp"
  "$PRODUCT/src/dimacs_parser.cpp"
  "$PRODUCT/src/utils.cpp"
)

# Pick the first compiler that can actually compile something.
pick_compiler() {
  local probe candidate
  probe="$(mktemp "${TMPDIR:-/tmp}/satprobe.XXXXXX").cpp"
  printf 'int main(){return 0;}\n' > "$probe"

  for candidate in "${CXX:-}" /opt/homebrew/bin/g++-14 /opt/homebrew/bin/g++-13 \
                   /usr/bin/clang++ /Library/Developer/CommandLineTools/usr/bin/clang++ \
                   c++ g++; do
    [ -z "$candidate" ] && continue
    command -v "$candidate" >/dev/null 2>&1 || [ -x "$candidate" ] || continue

    # Try bare, then with each installed Command Line Tools SDK.
    if "$candidate" -std=c++17 "$probe" -o "${probe%.cpp}.out" >/dev/null 2>&1; then
      rm -f "$probe" "${probe%.cpp}.out"
      printf '%s\n' "$candidate"
      return 0
    fi
    local sdk
    for sdk in /Library/Developer/CommandLineTools/SDKs/MacOSX*.sdk; do
      [ -d "$sdk" ] || continue
      if "$candidate" -isysroot "$sdk" -std=c++17 "$probe" \
           -o "${probe%.cpp}.out" >/dev/null 2>&1; then
        rm -f "$probe" "${probe%.cpp}.out"
        printf '%s\t-isysroot\t%s\n' "$candidate" "$sdk"
        return 0
      fi
    done
  done

  rm -f "$probe"
  return 1
}

if ! IFS=$'\t' read -r -a picked <<< "$(pick_compiler)"; then
  echo "error: no working C++17 compiler found." >&2
  echo "On macOS, install the Command Line Tools with: xcode-select --install" >&2
  exit 1
fi

CXX_BIN="${picked[0]}"
SDK_FLAGS=("${picked[@]:1}")
CXXFLAGS=(-std=c++17 -O2 -Wall -Wextra -DNDEBUG "${SDK_FLAGS[@]}")

echo "compiler: $CXX_BIN ${SDK_FLAGS[*]}"

# Other scripts need the same toolchain without triggering a build.
if [ "${1:-}" = "--print-compiler" ]; then
  exit 0
fi

mkdir -p "$BIN"

echo "building $BIN/sat_solver"
"$CXX_BIN" "${CXXFLAGS[@]}" -I "$PRODUCT/include" \
  "$PRODUCT/src/main.cpp" "${SOLVER_SRC[@]}" -o "$BIN/sat_solver"

echo "building $BIN/test_runner"
"$CXX_BIN" "${CXXFLAGS[@]}" -I "$PRODUCT/include" \
  "$PRODUCT/tests/test_runner.cpp" "${SOLVER_SRC[@]}" -o "$BIN/test_runner"

echo "done. run the tests from the repository root:"
echo "  ./product/bin/test_runner"
