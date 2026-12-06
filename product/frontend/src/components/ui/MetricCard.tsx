import { MagnitudeBar } from './MagnitudeBar';

// Metric cards present one figure and a short explanation. A large count also
// carries a magnitude bar, so a reader scanning a row of metrics sees the
// relative scale before reading any digits.
interface MetricCardProps {
  label: string;
  value: string;
  description: string;
  /** Numeric form of `value`, when it is a count worth placing on a scale. */
  magnitude?: number | null;
  solver?: 'dpll' | 'cdcl';
}

export function MetricCard({
  label,
  value,
  description,
  magnitude,
  solver,
}: MetricCardProps) {
  return (
    <article className="metric-card">
      <span className="metric-card__label">{label}</span>
      <strong className="metric-card__value">{value}</strong>
      <MagnitudeBar value={magnitude} solver={solver} />
      <p className="metric-card__description">{description}</p>
    </article>
  );
}
