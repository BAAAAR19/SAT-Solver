import { useState } from 'react';

import { SolverResultCard } from '../components/solver/SolverResultCard';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SelectInput } from '../components/ui/SelectInput';
import { StatusState } from '../components/ui/StatusState';
import { TextAreaInput } from '../components/ui/TextAreaInput';
import { useSolver } from '../hooks/useSolver';
import type { SolverName } from '../types/api';
import { DIMACS_EXAMPLES, validateDimacs } from '../utils/dimacs';
import { downloadJson } from '../utils/exports';
import { formatNumber } from '../utils/formatters';

// The solver page keeps one ready-to-run DIMACS sample in the editor.
const solverOptions = [
  { value: 'dpll', label: 'DPLL' },
  { value: 'cdcl', label: 'CDCL' },
];

const timeoutOptions = [
  { value: '5000', label: '5 seconds' },
  { value: '10000', label: '10 seconds' },
  { value: '20000', label: '20 seconds' },
  { value: '60000', label: '60 seconds' },
];

export function SolverPage() {
  const [solver, setSolver] = useState<SolverName>('cdcl');
  const [cnf, setCnf] = useState(DIMACS_EXAMPLES.sat);
  const [timeoutMs, setTimeoutMs] = useState(20_000);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const validation = cnf.trim() ? validateDimacs(cnf) : null;
  const validationMessage =
    hasAttemptedSubmit && validation && !validation.isValid
      ? validation.errors[0]
      : undefined;
  const { result, isLoading, error, runSolver, reset } = useSolver();
  const hasValidationSummary = Boolean(validation?.summary);

  function loadExample(example: string) {
    setCnf(example);
    setHasAttemptedSubmit(false);
    reset();
  }

  function clearInput() {
    setCnf('');
    setHasAttemptedSubmit(false);
    reset();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setHasAttemptedSubmit(true);

    // Do not call the backend unless the CNF passes the local validation step.
    if (!validation || !validation.isValid) {
      return;
    }

    try {
      await runSolver({
        solver,
        cnf,
        timeoutMs,
      });
    } catch {
      // The hook already captures and surfaces the error state.
    }
  }

  return (
    <div className="page">
      {/* The left side collects input, while the right side shows the backend result. */}
      <section className="page-header">
        <div className="section-copy">
          <span className="eyebrow">Interactive solver</span>
          <h1>Run a formula</h1>
          <p>
            Paste a CNF formula, choose the solving strategy, and review SAT or UNSAT
            results together with the backend statistics.
          </p>
        </div>
      </section>

      <div className="solver-layout">
        <Card
          title="Input formula"
          description="DIMACS CNF validation happens client-side before the request is sent."
          padding="lg"
        >
          <form className="solver-form" onSubmit={handleSubmit}>
            <SelectInput
              label="Solver"
              value={solver}
              options={solverOptions}
              helperText="Switch between the baseline DPLL approach and the CDCL solver."
              onChange={(event) => setSolver(event.target.value as SolverName)}
            />

            <SelectInput
              label="Execution timeout"
              value={String(timeoutMs)}
              options={timeoutOptions}
              helperText="Raised for larger hand-written formulas. Around 15-20 variables is reasonable for interactive experimentation, especially with CDCL."
              onChange={(event) => setTimeoutMs(Number(event.target.value))}
            />

            <TextAreaInput
              label="CNF input"
              value={cnf}
              onChange={(event) => setCnf(event.target.value)}
              rows={16}
              spellCheck={false}
              error={validationMessage}
              helperText="Expected format: comments with c, one DIMACS header, and clauses terminated by 0."
            />

            <div className="sample-row">
              <Button
                type="button"
                variant="ghost"
                onClick={() => loadExample(DIMACS_EXAMPLES.sat)}
              >
                Load SAT sample
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => loadExample(DIMACS_EXAMPLES.unsat)}
              >
                Load UNSAT sample
              </Button>
            </div>

            <div className="toolbar">
              <Button type="submit" isLoading={isLoading}>
                Run solver
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={clearInput}
              >
                Clear
              </Button>
            </div>
          </form>
        </Card>

        <div className="solver-side">
          <Card
            title="Validation summary"
            description="A quick structural check before the backend receives the payload."
          >
            {hasValidationSummary ? (
              <div className="validation-summary">
                <div>
                  <span>Variables</span>
                  <strong>{formatNumber(validation?.summary?.variables)}</strong>
                </div>
                <div>
                  <span>Declared clauses</span>
                  <strong>{formatNumber(validation?.summary?.declaredClauses)}</strong>
                </div>
                <div>
                  <span>Parsed clauses</span>
                  <strong>{formatNumber(validation?.summary?.parsedClauses)}</strong>
                </div>
                <div>
                  <span>Literals</span>
                  <strong>{formatNumber(validation?.summary?.literalCount)}</strong>
                </div>
              </div>
            ) : (
              <p className="muted-copy">Enter a DIMACS formula to see a live structural summary.</p>
            )}

            {hasValidationSummary ? (
              <p className="muted-copy">
                Interactive solving now uses up to {formatNumber(timeoutMs / 1000)} seconds per
                run. DPLL is best for smaller formulas, while CDCL will scale better once you get
                into the 15-20 variable range and beyond.
              </p>
            ) : null}

            {validation && hasAttemptedSubmit && !validation.isValid ? (
              <div className="error-list">
                {validation.errors.map((item) => (
                  <p key={item}>{item}</p>
                ))}
              </div>
            ) : null}
          </Card>

          {error ? (
            <StatusState
              variant="error"
              title="Solver request failed"
              description={error}
            />
          ) : null}

          {result ? (
            <>
              <SolverResultCard result={result} />
              <div className="toolbar toolbar--compact">
                <Button
                  variant="ghost"
                  onClick={() =>
                    downloadJson(`solver-result-${solver}.json`, {
                      solver,
                      cnf,
                      result,
                    })
                  }
                >
                  Export result JSON
                </Button>
              </div>
            </>
          ) : !isLoading ? (
            <StatusState
              variant="empty"
              title="No run submitted yet"
              description="Run a valid DIMACS instance to see SAT or UNSAT results and the returned statistics."
            />
          ) : (
            <StatusState
              variant="loading"
              title="Running solver"
              description="Waiting for the backend to finish processing the submitted formula."
            />
          )}
        </div>
      </div>
    </div>
  );
}
