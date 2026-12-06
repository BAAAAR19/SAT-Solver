import type { BenchmarkRecord } from '../../types/api';
import { MagnitudeBar } from '../ui/MagnitudeBar';
import {
  formatNumber,
  formatRuntime,
  formatSolverLabel,
  formatVerification,
  getInstanceLabel,
} from '../../utils/formatters';

// The table gives a compact, sortable-looking view of raw run results.
interface BenchmarkTableProps {
  records: BenchmarkRecord[];
}

// A reported model means little unless it has been checked, so the check's
// outcome travels with the row rather than being left implicit.
function ModelCell({ record }: { record: BenchmarkRecord }) {
  if (record.result !== 'SAT') {
    return <span className="model-flag model-flag--none">—</span>;
  }

  const verified = record.modelVerified === 'yes';

  return (
    <span
      className={`model-flag model-flag--${verified ? 'ok' : 'warn'}`}
      title={formatVerification(record.modelVerified)}
    >
      {verified ? '\u2713 verified' : '\u26a0 unverified'}
    </span>
  );
}

export function BenchmarkTable({ records }: BenchmarkTableProps) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Instance</th>
            <th>Solver</th>
            <th>Runtime</th>
            <th>Decisions</th>
            <th>Propagations</th>
            <th>Conflicts</th>
            <th>Learned</th>
            <th>Result</th>
            <th>Model</th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <tr key={record.id}>
              <td title={record.instance}>{getInstanceLabel(record.instance)}</td>
              <td>{formatSolverLabel(record.solver)}</td>
              <td>{formatRuntime(record.runtime)}</td>
              <td>{formatNumber(record.decisions)}</td>
              <td>
                {formatNumber(record.propagations)}
                <MagnitudeBar value={record.propagations} solver={record.solver} />
              </td>
              <td>{formatNumber(record.conflicts)}</td>
              <td>{formatNumber(record.learnedClauses)}</td>
              <td>
                <span className={`result-pill result-pill--${(record.result || 'unknown').toLowerCase()}`}>
                  {record.result || '—'}
                </span>
              </td>
              <td><ModelCell record={record} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
