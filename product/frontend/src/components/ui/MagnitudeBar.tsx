// A bar whose width is proportional to log10 of the value.
//
// Counts in this interface span nine orders of magnitude: a satisfiable
// 20-variable instance takes 9 decisions, an unsatisfiable Dubois instance
// takes 109,051,903. On a linear scale every small number is an invisible
// sliver; on a log scale one order of magnitude is a fixed distance, so
// exponential growth across a column of rows reads as even steps.
//
// Rendered only above a threshold: on small numbers the bar carries no
// information and would be decoration.
interface MagnitudeBarProps {
  value: number | null | undefined;
  /** Upper bound of the scale, as a power of ten. */
  decades?: number;
  /** Below this value no bar is drawn. */
  threshold?: number;
  /** Tints the bar with a solver's identity colour. */
  solver?: 'dpll' | 'cdcl';
}

export function MagnitudeBar({
  value,
  decades = 9,
  threshold = 1000,
  solver,
}: MagnitudeBarProps) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }

  if (value < threshold) {
    return null;
  }

  const fraction = Math.min(1, Math.log10(value) / decades);
  const modifier = solver ? ` magnitude--${solver}` : '';

  return (
    <span
      className={`magnitude${modifier}`}
      role="img"
      aria-label={`order of magnitude ${Math.log10(value).toFixed(1)} of ${decades}`}
    >
      <span
        className="magnitude__fill"
        style={{ width: `${(fraction * 100).toFixed(1)}%` }}
      />
    </span>
  );
}
