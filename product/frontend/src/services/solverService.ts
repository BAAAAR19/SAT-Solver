import type { SolveApiResponse, SolveRequest, SolveResult } from '../types/api';
import { apiRequest } from './apiClient';

// Solver responses are reshaped here so the UI sees one consistent format.
function normalizeNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function normalizeBoolean(value: boolean | string | number) {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    return value !== 0;
  }

  return ['true', '1', 'yes', 'sat'].includes(value.toLowerCase());
}

export async function solveFormula(payload: SolveRequest): Promise<SolveResult> {
  const response = await apiRequest<SolveApiResponse>('/solve', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  // The backend may return assignment values in a few different primitive forms.
  const assignmentEntries = Object.entries(response.assignment ?? {}).map(
    ([variable, value]) => [variable, normalizeBoolean(value)] as const,
  );

  // Expose one stable result shape to the rest of the frontend.
  return {
    result: response.result,
    assignment: Object.fromEntries(assignmentEntries),
    stats: {
      runtime: normalizeNumber(response.stats?.runtime ?? response.stats?.time_ms),
      decisions: normalizeNumber(response.stats?.decisions),
      propagations: normalizeNumber(
        response.stats?.propagations ??
          response.stats?.unit_props ??
          response.stats?.unit_propagations,
      ),
      unitPropagations: normalizeNumber(
        response.stats?.unit_props ?? response.stats?.unit_propagations,
      ),
      conflicts: normalizeNumber(response.stats?.conflicts),
      learnedClauses: normalizeNumber(
        response.stats?.learned_clauses ?? response.stats?.learnedClauses,
      ),
      restarts: normalizeNumber(response.stats?.restarts),
      nodes: normalizeNumber(response.stats?.nodes),
      runs: normalizeNumber(response.stats?.runs),
      modelVerified:
        typeof response.stats?.model_verified === 'string'
          ? response.stats.model_verified
          : null,
    },
  };
}
