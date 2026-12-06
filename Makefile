# Build for the DPLL/CDCL SAT solver and its test suite.
#
# Sources are listed explicitly rather than globbed. A wildcard over src/ picks
# up stray editor and download artifacts (for example a second copy of a solver
# file), which produces duplicate-symbol link errors that look like code faults
# but are not.

CXX      ?= c++
CXXSTD   ?= -std=c++17
OPT      ?= -O2
WARN     ?= -Wall -Wextra
CXXFLAGS ?= $(CXXSTD) $(OPT) $(WARN) -DNDEBUG

PRODUCT  := product
INCLUDE  := -I $(PRODUCT)/include
BIN      := $(PRODUCT)/bin

SOLVER_SRC := \
	$(PRODUCT)/src/dpll_solver.cpp \
	$(PRODUCT)/src/cdcl_solver.cpp \
	$(PRODUCT)/src/dimacs_parser.cpp \
	$(PRODUCT)/src/utils.cpp

MAIN_SRC := $(PRODUCT)/src/main.cpp
TEST_SRC := $(PRODUCT)/tests/test_runner.cpp

.PHONY: all solver tests check bench tables paper clean

all: solver tests

solver: $(BIN)/sat_solver

$(BIN)/sat_solver: $(MAIN_SRC) $(SOLVER_SRC) $(wildcard $(PRODUCT)/include/*.hpp)
	@mkdir -p $(BIN)
	$(CXX) $(CXXFLAGS) $(INCLUDE) $(MAIN_SRC) $(SOLVER_SRC) -o $@

tests: $(BIN)/test_runner

$(BIN)/test_runner: $(TEST_SRC) $(SOLVER_SRC) $(wildcard $(PRODUCT)/include/*.hpp)
	@mkdir -p $(BIN)
	$(CXX) $(CXXFLAGS) $(INCLUDE) $(TEST_SRC) $(SOLVER_SRC) -o $@

# The test suite resolves benchmark paths relative to the repository root, so it
# must be run from here.
check: tests
	./$(BIN)/test_runner

# Regenerate the measurement CSV the paper is built from. This takes hours;
# --resume skips rows already present.
bench: solver
	python3 $(PRODUCT)/scripts/run_benchmarks.py \
		--out $(PRODUCT)/results/csv/paper_results.csv \
		--timeout 300 --resume

# Regenerate every table, figure and in-text number in the paper.
tables:
	python3 $(PRODUCT)/scripts/make_paper_tables.py \
		--csv $(PRODUCT)/results/csv/paper_results.csv

paper: tables
	cd documents/paper && tectonic -X compile main.tex

clean:
	rm -f $(BIN)/sat_solver $(BIN)/test_runner
