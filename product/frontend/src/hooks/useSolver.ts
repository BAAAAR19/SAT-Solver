import { useState } from 'react';

import type { SolveRequest, SolveResult } from '../types/api';
import { solveFormula } from '../services/solverService';

// This hook keeps the solver request state in one place.
export function useSolver() {
  const [result, setResult] = useState<SolveResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runSolver(payload: SolveRequest) {
    setIsLoading(true);
    setError(null);

    try {
      // Replace the previous result with the latest completed solver run.
      const nextResult = await solveFormula(payload);
      setResult(nextResult);
      return nextResult;
    } catch (runError) {
      const message =
        runError instanceof Error ? runError.message : 'Unable to run the solver.';
      setError(message);
      throw runError;
    } finally {
      setIsLoading(false);
    }
  }

  return {
    result,
    isLoading,
    error,
    runSolver,
    reset: () => {
      setResult(null);
      setError(null);
    },
  };
}
