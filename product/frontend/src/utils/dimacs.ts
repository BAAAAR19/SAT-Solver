// Client-side DIMACS checks catch common input mistakes before submission.
export interface DimacsValidationResult {
  isValid: boolean;
  errors: string[];
  summary?: {
    variables: number;
    declaredClauses: number;
    parsedClauses: number;
    literalCount: number;
  };
}

export const DIMACS_EXAMPLES = {
  sat: `c Simple satisfiable example
p cnf 3 2
1 -2 0
2 3 0`,
  unsat: `c Simple unsatisfiable example
p cnf 1 2
1 0
-1 0`,
};

export function validateDimacs(input: string): DimacsValidationResult {
  const trimmed = input.trim();

  if (!trimmed) {
    return {
      isValid: false,
      errors: ['Enter a DIMACS CNF formula before running the solver.'],
    };
  }

  const lines = input.split(/\r?\n/);
  const errors: string[] = [];
  let headerFound = false;
  let numVars = 0;
  let declaredClauses = 0;
  const clauseTokens: string[] = [];

  // Parse in a forgiving way so the user gets clear feedback, not just a failure.
  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index];
    const line = rawLine.trim();

    if (!line) {
      continue;
    }

    if (!headerFound) {
      if (line.startsWith('c')) {
        continue;
      }

      const headerMatch = line.match(/^p\s+cnf\s+(\d+)\s+(\d+)\s*$/i);

      if (!headerMatch) {
        errors.push(
          `Line ${index + 1}: expected a DIMACS header like "p cnf <variables> <clauses>".`,
        );
        break;
      }

      headerFound = true;
      numVars = Number(headerMatch[1]);
      declaredClauses = Number(headerMatch[2]);
      continue;
    }

    if (line.startsWith('c')) {
      continue;
    }

    clauseTokens.push(...line.split(/\s+/));
  }

  if (!headerFound) {
    return {
      isValid: false,
      errors: errors.length > 0 ? errors : ['A DIMACS header is required.'],
    };
  }

  let parsedClauses = 0;
  let literalCount = 0;
  let pendingClause = false;

  for (const token of clauseTokens) {
    if (!/^-?\d+$/.test(token)) {
      errors.push(`Token "${token}" is not a valid integer literal.`);
      continue;
    }

    const value = Number(token);

    if (value === 0) {
      parsedClauses += 1;
      pendingClause = false;
      continue;
    }

    literalCount += 1;
    pendingClause = true;

    if (Math.abs(value) > numVars) {
      errors.push(
        `Literal ${value} exceeds the declared variable range 1..${numVars}.`,
      );
    }
  }

  if (pendingClause) {
    errors.push('The final clause must be terminated with 0.');
  }

  if (parsedClauses !== declaredClauses) {
    errors.push(
      `The header declares ${declaredClauses} clauses, but ${parsedClauses} were parsed.`,
    );
  }

  return {
    isValid: errors.length === 0,
    errors,
    summary: {
      variables: numVars,
      declaredClauses,
      parsedClauses,
      literalCount,
    },
  };
}
