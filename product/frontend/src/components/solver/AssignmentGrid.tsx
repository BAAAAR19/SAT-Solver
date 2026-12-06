import { formatBoolean } from '../../utils/formatters';

interface AssignmentGridProps {
  assignment: Record<string, boolean>;
}

// Variable names are sorted naturally so x2 appears before x10.
function compareVariableNames(left: string, right: string) {
  const leftNumber = Number(left.replace(/[^\d]/g, ''));
  const rightNumber = Number(right.replace(/[^\d]/g, ''));

  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber) && leftNumber !== rightNumber) {
    return leftNumber - rightNumber;
  }

  return left.localeCompare(right);
}

export function AssignmentGrid({ assignment }: AssignmentGridProps) {
  const entries = Object.entries(assignment).sort(([left], [right]) =>
    compareVariableNames(left, right),
  );

  if (entries.length === 0) {
    return <p className="assignment-empty">No assignment values were returned for this SAT result.</p>;
  }

  return (
    <div className="assignment-grid">
      {entries.map(([variable, value]) => (
        <article key={variable} className={`assignment-chip assignment-chip--${value ? 'true' : 'false'}`}>
          <span>{variable}</span>
          <strong>{formatBoolean(value)}</strong>
        </article>
      ))}
    </div>
  );
}
