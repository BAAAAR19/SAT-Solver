import type { SolveResult } from '../../types/api';
import {
  formatResultLabel,
  formatRuntime,
  formatNumber,
  formatVerification,
} from '../../utils/formatters';
import { AssignmentGrid } from './AssignmentGrid';
import { Card } from '../ui/Card';
import { MetricCard } from '../ui/MetricCard';

interface SolverResultCardProps {
  result: SolveResult;
}

// Show the headline result first, then the supporting solver statistics.
export function SolverResultCard({ result }: SolverResultCardProps) {
  return (
    <Card
      title="Solver result"
      description="The backend response is normalized into a consistent runtime and statistics view."
      padding="lg"
    >
      <div className="solver-result">
        <div className={`result-banner result-banner--${result.result.toLowerCase()}`}>
          <span className="result-banner__eyebrow">Outcome</span>
          <strong>{formatResultLabel(result.result)}</strong>
          {result.result === 'SAT' ? (
            // A reported model means little unless it has been checked, so the
            // verification status travels with the verdict rather than being
            // buried among the statistics.
            <span
              className={`result-banner__badge result-banner__badge--${
                result.stats.modelVerified === 'yes' ? 'ok' : 'warn'
              }`}
            >
              {formatVerification(result.stats.modelVerified)}
            </span>
          ) : null}
        </div>

        <div className="stats-grid stats-grid--solver">
          <MetricCard
            label="Runtime"
            value={formatRuntime(result.stats.runtime)}
            description="Elapsed backend runtime for the submitted CNF instance."
          />
          <MetricCard
            label="Decisions"
            value={formatNumber(result.stats.decisions)}
            magnitude={result.stats.decisions}
            description="Branching decisions made during search."
          />
          <MetricCard
            label="Propagations"
            value={formatNumber(result.stats.propagations)}
            magnitude={result.stats.propagations}
            description="Literals assigned by implication rather than by decision."
          />
          <MetricCard
            label="Conflicts"
            value={formatNumber(result.stats.conflicts)}
            magnitude={result.stats.conflicts}
            description="Dead ends reached and backtracked from."
          />
        </div>

        {result.result === 'SAT' ? (
          // Only SAT runs should display a model grid.
          <div className="assignment-panel">
            <div className="section-copy">
              <h3>Variable assignments</h3>
              <p>
                Every clause of the formula was checked against this assignment
                before it was returned.
              </p>
            </div>
            <AssignmentGrid assignment={result.assignment} />
          </div>
        ) : result.result === 'UNSAT' ? (
          <div className="assignment-panel assignment-panel--unsat">
            <div className="section-copy">
              <h3>No satisfying assignment</h3>
              <p>
                The formula is unsatisfiable, so there is no model to display.
                This verdict is not independently certified: the solver does not
                yet emit a DRAT proof.
              </p>
            </div>
          </div>
        ) : (
          <div className="assignment-panel assignment-panel--timeout">
            <div className="section-copy">
              <h3>No verdict within the time budget</h3>
              <p>
                The solver exhausted its wall-clock budget before deciding the
                instance. The statistics above describe the search it completed;
                they are not evidence either way about satisfiability.
              </p>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
