import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile as execFileCallback } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promises as fs } from 'node:fs';

// Lightweight HTTP adapter for the C++ solver binary and benchmark repository.
const execFile = promisify(execFileCallback);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Project paths and runtime defaults.
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const PRODUCT_ROOT = path.join(REPO_ROOT, 'product');
const BENCHMARKS_ROOT = path.join(PRODUCT_ROOT, 'benchmarks');
const SOLVER_BINARY = path.join(PRODUCT_ROOT, 'bin', 'sat_solver');
const PORT = Number(process.env.PORT || 8000);
const CPU_COUNT =
  typeof os.availableParallelism === 'function'
    ? os.availableParallelism()
    : os.cpus().length;
const DEFAULT_BENCHMARK_TIMEOUT_MS = Number(process.env.BENCH_TIMEOUT_MS || 2_000);
const DEFAULT_SOLVE_TIMEOUT_MS = Number(process.env.SOLVE_TIMEOUT_MS || 20_000);
const DEFAULT_BENCHMARK_CONCURRENCY = Math.max(1, Math.min(CPU_COUNT - 1, 8));
const MAX_BENCHMARK_TIMEOUT_MS = 120_000;
// Grace period for the outer process guard, on top of the budget the solver
// enforces for itself.
const OUTER_TIMEOUT_SLACK_MS = 5_000;
const MAX_SOLVE_TIMEOUT_MS = 120_000;
const MAX_BENCHMARK_CONCURRENCY = 12;
const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

// Simple in-memory caches keep repeated demo and benchmark requests responsive.
const benchmarkCache = new Map();
const solverRunCache = new Map();
let benchmarkCatalogPromise;

// -----------------------------------------------------------------------------
// Response helpers
// -----------------------------------------------------------------------------

function setJsonHeaders(response) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(response, statusCode, payload) {
  setJsonHeaders(response);
  response.statusCode = statusCode;
  response.end(JSON.stringify(payload));
}

function sendError(response, statusCode, message, details) {
  sendJson(response, statusCode, {
    message,
    ...(details ? { details } : {}),
  });
}

// -----------------------------------------------------------------------------
// Path, parsing, and validation helpers
// -----------------------------------------------------------------------------

function toPosixPath(value) {
  return value.split(path.sep).join('/');
}

function naturalCompare(left, right) {
  return collator.compare(left, right);
}

function humanizeCategory(segment) {
  if (segment === 'satlib') {
    return 'SATLIB';
  }

  if (segment === 'dimacs') {
    return 'DIMACS';
  }

  if (segment === 'sat-competition-bejing') {
    return 'SAT Competition Beijing';
  }

  return segment
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ');
}

function buildFamilyLabel(relativeDirectory) {
  const segments = relativeDirectory.split('/');
  const leaf = segments.at(-1) || relativeDirectory;

  if (segments.length === 1) {
    return humanizeCategory(leaf);
  }

  return `${humanizeCategory(segments[0])} / ${leaf}`;
}

async function ensureSolverBinary() {
  try {
    await fs.access(SOLVER_BINARY);
  } catch {
    throw new Error(`Solver binary not found at ${SOLVER_BINARY}. Build it first.`);
  }
}

function parsePositiveInteger(rawValue, fieldName) {
  const parsed = Number(rawValue);

  if (!Number.isFinite(parsed) || parsed <= 0 || !Number.isInteger(parsed)) {
    throw new Error(`${fieldName} must be a positive integer.`);
  }

  return parsed;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function parseTimeoutValue(rawValue, fallback, max, fieldName) {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return fallback;
  }

  return clamp(parsePositiveInteger(rawValue, fieldName), 1, max);
}

function parseLimitValue(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === '' || rawValue === 'all') {
    return null;
  }

  return parsePositiveInteger(rawValue, 'limit');
}

// -----------------------------------------------------------------------------
// Request parsing and solver output normalisation
// -----------------------------------------------------------------------------

async function parseJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalSize = 0;

    request.on('data', (chunk) => {
      totalSize += chunk.length;

      if (totalSize > 5 * 1024 * 1024) {
        reject(new Error('Request body too large.'));
        request.destroy();
        return;
      }

      chunks.push(chunk);
    });

    request.on('end', () => {
      try {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        resolve(rawBody ? JSON.parse(rawBody) : {});
      } catch {
        reject(new Error('Request body must be valid JSON.'));
      }
    });

    request.on('error', reject);
  });
}

function extractKeyValuePairs(line) {
  const values = {};

  // Runtimes are reported fractionally (microsecond resolution), so the value
  // pattern must admit a decimal part; an integer-only pattern silently
  // truncated sub-millisecond timings to zero. Non-numeric values such as
  // status=SAT and model_verified=yes are kept as strings.
  for (const match of line.matchAll(/([a-z_]+)=(-?\d+(?:\.\d+)?|[A-Za-z/]+)/g)) {
    const [, key, raw] = match;
    const numeric = Number(raw);
    values[key] = Number.isNaN(numeric) ? raw : numeric;
  }

  return values;
}

function parseSolverOutput(output) {
  // The CLI prints a mixed stream of status lines, assignments, and statistics.
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let result = null;
  const assignment = {};
  let stats = {};

  for (const line of lines) {
    // The verdict appears twice: once as a human-readable banner line and once
    // as status= on the machine-readable summary line. The summary line is
    // authoritative and is handled by the key/value parser below, so only the
    // banner is matched here, and only as a fallback.
    const banner = line.match(/^(SAT|UNSAT|TIMEOUT|CONFLICT_LIMIT|UNKNOWN)\b/);

    if (banner) {
      result = banner[1];
      continue;
    }

    const assignmentMatch = line.match(/^x(\d+)\s*=\s*(true|false)/i);

    if (assignmentMatch) {
      assignment[`x${assignmentMatch[1]}`] = assignmentMatch[2].toLowerCase() === 'true';
      continue;
    }

    if (line.includes('=')) {
      stats = {
        ...stats,
        ...extractKeyValuePairs(line),
      };
    }
  }

  // Prefer the machine-readable status over the banner: it is the field the
  // solver is contractually committed to, and it covers verdicts the banner
  // matcher above may not enumerate.
  if (typeof stats.status === 'string') {
    result = stats.status;
  }

  if (!result) {
    throw new Error('Solver output could not be parsed.');
  }

  // Anything that is not a verdict means the instance was not decided. Callers
  // must not read these as UNSAT.
  if (result !== 'SAT' && result !== 'UNSAT') {
    result = 'TIMEOUT';
  }

  return {
    result,
    assignment,
    stats: {
      runtime: stats.time_ms ?? null,
      decisions: stats.decisions ?? null,
      propagations: stats.propagations ?? stats.unit_propagations ?? null,
      unit_props: stats.unit_propagations ?? null,
      conflicts: stats.conflicts ?? null,
      learned_clauses: stats.learned_clauses ?? null,
      restarts: stats.restarts ?? null,
      nodes: stats.nodes ?? null,
      runs: stats.runs ?? null,
      // 'yes' once the reported model has been checked against the formula,
      // 'n/a' for UNSAT and timed-out runs.
      model_verified: stats.model_verified ?? null,
    },
  };
}

async function runSolver(filePath, solver, options = {}) {
  const solverFlag = solver === 'cdcl' ? '--cdcl' : '--dpll';
  const timeoutMs = options.timeoutMs ?? DEFAULT_SOLVE_TIMEOUT_MS;

  // The solver enforces this budget internally and returns a TIMEOUT status
  // together with the statistics accumulated so far. The execFile timeout below
  // stays as a slightly longer outer guard for a wedged process; previously it
  // was the only limit, so a timed-out run was killed and yielded no data.
  const args = [solverFlag, '--timeout', String(timeoutMs / 1000)];
  // Quiet benchmark runs write to a temporary CSV so the model is not dumped to stdout.
  const tempLogFile =
    options.quiet === true
      ? path.join(
          os.tmpdir(),
          `sat-benchmark-${process.pid}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2)}.csv`,
        )
      : null;

  if (tempLogFile) {
    args.push('--no-model', '--csv', tempLogFile);
  }

  args.push(filePath);

  try {
    const { stdout, stderr } = await execFile(SOLVER_BINARY, args, {
      cwd: REPO_ROOT,
      timeout: timeoutMs + OUTER_TIMEOUT_SLACK_MS,
      maxBuffer: 32 * 1024 * 1024,
    });

    if (stderr && stderr.trim()) {
      throw new Error(stderr.trim());
    }

    return parseSolverOutput(stdout);
  } catch (error) {
    if (
      error?.code === 'ETIMEDOUT' ||
      error?.killed === true ||
      error?.signal === 'SIGTERM'
    ) {
      if (options.allowTimeout) {
        return {
          result: 'TIMEOUT',
          assignment: {},
          stats: {
            runtime: null,
            decisions: null,
            propagations: null,
            unit_props: null,
            conflicts: null,
            learned_clauses: null,
          },
        };
      }

      throw new Error(`Solver timed out after ${timeoutMs} ms.`);
    }

    const stderrMessage =
      typeof error?.stderr === 'string' && error.stderr.trim()
        ? error.stderr.trim()
        : null;

    throw new Error(stderrMessage || error.message || 'Solver execution failed.');
  } finally {
    if (tempLogFile) {
      await fs.rm(tempLogFile, { force: true }).catch(() => {});
    }
  }
}

// -----------------------------------------------------------------------------
// Benchmark discovery and execution
// -----------------------------------------------------------------------------

async function listCnfFiles(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.cnf'))
    .map((entry) => path.join(directory, entry.name))
    .sort((left, right) => naturalCompare(path.basename(left), path.basename(right)));
}

async function discoverBenchmarkFamilies() {
  const families = [];

  async function walk(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const cnfFiles = entries.filter(
      (entry) => entry.isFile() && entry.name.endsWith('.cnf'),
    );
    const subdirectories = entries
      .filter((entry) => entry.isDirectory())
      .sort((left, right) => naturalCompare(left.name, right.name));

    if (cnfFiles.length > 0) {
      const relativeDirectory = toPosixPath(path.relative(BENCHMARKS_ROOT, directory));
      const category = relativeDirectory.split('/')[0] || 'benchmarks';

      families.push({
        id: relativeDirectory,
        label: buildFamilyLabel(relativeDirectory),
        path: relativeDirectory,
        category,
        categoryLabel: humanizeCategory(category),
        count: cnfFiles.length,
        absoluteDirectory: directory,
      });
    }

    for (const subdirectory of subdirectories) {
      await walk(path.join(directory, subdirectory.name));
    }
  }

  await walk(BENCHMARKS_ROOT);

  families.sort((left, right) => {
    const categoryCompare = naturalCompare(left.category, right.category);

    if (categoryCompare !== 0) {
      return categoryCompare;
    }

    return naturalCompare(left.path, right.path);
  });

  return families;
}

async function getBenchmarkCatalog() {
  // Cache the recursive directory walk until the process restarts.
  if (!benchmarkCatalogPromise) {
    benchmarkCatalogPromise = discoverBenchmarkFamilies().catch((error) => {
      benchmarkCatalogPromise = undefined;
      throw error;
    });
  }

  return benchmarkCatalogPromise;
}

async function getBenchmarkFamily(datasetId) {
  const families = await getBenchmarkCatalog();
  const family = families.find((entry) => entry.id === datasetId);

  if (!family) {
    throw new Error(`Unknown dataset "${datasetId}".`);
  }

  return family;
}

function createBenchmarkRecord(datasetId, solver, filePath, index, solverResult) {
  const instance = path.basename(filePath);

  return {
    id: `${datasetId}-${solver}-${index}`,
    instance,
    instancePath: toPosixPath(path.relative(REPO_ROOT, filePath)),
    solver,
    runtime: solverResult.stats.runtime,
    decisions: solverResult.stats.decisions,
    propagations: solverResult.stats.propagations,
    unit_props: solverResult.stats.unit_props,
    conflicts: solverResult.stats.conflicts,
    learned_clauses: solverResult.stats.learned_clauses,
    restarts: solverResult.stats.restarts,
    nodes: solverResult.stats.nodes,
    model_verified: solverResult.stats.model_verified,
    result: solverResult.result,
  };
}

async function runBenchmarkFile(filePath, solver, timeoutMs) {
  const cacheKey = `${filePath}:${solver}:${timeoutMs}`;

  if (solverRunCache.has(cacheKey)) {
    return solverRunCache.get(cacheKey);
  }

  const promise = runSolver(filePath, solver, {
    quiet: true,
    timeoutMs,
    allowTimeout: true,
  }).catch((error) => {
    solverRunCache.delete(cacheKey);
    throw error;
  });

  solverRunCache.set(cacheKey, promise);
  return promise;
}

async function mapWithConcurrency(items, concurrency, mapper) {
  // A small worker pool avoids launching too many solver processes at once.
  const results = new Array(items.length);
  let currentIndex = 0;

  async function worker() {
    while (currentIndex < items.length) {
      const itemIndex = currentIndex;
      currentIndex += 1;
      results[itemIndex] = await mapper(items[itemIndex], itemIndex);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

async function buildBenchmarkRecords(datasetId, solver, options) {
  const cacheKey = JSON.stringify({
    datasetId,
    solver,
    timeoutMs: options.timeoutMs,
    limit: options.limit ?? 'all',
    concurrency: options.concurrency,
  });

  if (benchmarkCache.has(cacheKey)) {
    return benchmarkCache.get(cacheKey);
  }

  const promise = (async () => {
    const family = await getBenchmarkFamily(datasetId);
    const allFiles = await listCnfFiles(family.absoluteDirectory);
    const selectedFiles =
      options.limit === null ? allFiles : allFiles.slice(0, options.limit);

    // Preserve file ordering while still processing several instances in parallel.
    const records = await mapWithConcurrency(
      selectedFiles,
      options.concurrency,
      async (filePath, index) =>
        createBenchmarkRecord(
          datasetId,
          solver,
          filePath,
          index,
          await runBenchmarkFile(filePath, solver, options.timeoutMs),
        ),
    );

    const timeoutCount = records.filter((record) => record.result === 'TIMEOUT').length;

    return {
      data: records,
      meta: {
        dataset: family.id,
        label: family.label,
        category: family.category,
        categoryLabel: family.categoryLabel,
        totalFiles: allFiles.length,
        returnedFiles: selectedFiles.length,
        timeoutMs: options.timeoutMs,
        concurrency: options.concurrency,
        limit: options.limit ?? 'all',
        solver,
        timeoutCount,
      },
    };
  })().catch((error) => {
    benchmarkCache.delete(cacheKey);
    throw error;
  });

  benchmarkCache.set(cacheKey, promise);
  return promise;
}

// -----------------------------------------------------------------------------
// Route handlers
// -----------------------------------------------------------------------------

async function handleHealth(_request, response) {
  await ensureSolverBinary();
  const families = await getBenchmarkCatalog();

  sendJson(response, 200, {
    status: 'ok',
    solverBinary: path.relative(REPO_ROOT, SOLVER_BINARY),
    familyCount: families.length,
  });
}

async function handleBenchmarkFamilies(_request, response) {
  await ensureSolverBinary();
  const families = await getBenchmarkCatalog();

  sendJson(
    response,
    200,
    families.map(({ absoluteDirectory, ...family }) => family),
  );
}

async function handleSolve(request, response) {
  await ensureSolverBinary();
  const payload = await parseJsonBody(request);
  const solver = payload?.solver;
  const cnf = payload?.cnf;

  if (solver !== 'dpll' && solver !== 'cdcl') {
    sendError(response, 400, 'Solver must be either "dpll" or "cdcl".');
    return;
  }

  if (typeof cnf !== 'string' || cnf.trim() === '') {
    sendError(response, 400, 'Request body must include a non-empty "cnf" string.');
    return;
  }

  const timeoutMs = parseTimeoutValue(
    payload?.timeoutMs,
    DEFAULT_SOLVE_TIMEOUT_MS,
    MAX_SOLVE_TIMEOUT_MS,
    'timeoutMs',
  );
  const tempDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'sat-solver-'));
  const tempFile = path.join(tempDirectory, 'input.cnf');

  try {
    // Solve requests write one temporary DIMACS file and clean it up afterwards.
    await fs.writeFile(tempFile, cnf, 'utf8');
    const solverResult = await runSolver(tempFile, solver, {
      timeoutMs,
    });

    sendJson(response, 200, solverResult);
  } finally {
    await fs.rm(tempDirectory, { recursive: true, force: true });
  }
}

async function handleBenchmark(request, response) {
  await ensureSolverBinary();
  const url = new URL(request.url, `http://${request.headers.host}`);
  const solver = url.searchParams.get('solver');
  const dataset = url.searchParams.get('dataset');

  if (solver !== 'dpll' && solver !== 'cdcl') {
    sendError(response, 400, 'Query param "solver" must be either "dpll" or "cdcl".');
    return;
  }

  if (!dataset) {
    sendError(response, 400, 'Query param "dataset" is required.');
    return;
  }

  const timeoutMs = parseTimeoutValue(
    url.searchParams.get('timeoutMs'),
    DEFAULT_BENCHMARK_TIMEOUT_MS,
    MAX_BENCHMARK_TIMEOUT_MS,
    'timeoutMs',
  );
  const limit = parseLimitValue(url.searchParams.get('limit'));
  const concurrency = clamp(
    parseTimeoutValue(
      url.searchParams.get('concurrency'),
      DEFAULT_BENCHMARK_CONCURRENCY,
      MAX_BENCHMARK_CONCURRENCY,
      'concurrency',
    ),
    1,
    MAX_BENCHMARK_CONCURRENCY,
  );

  const records = await buildBenchmarkRecords(dataset, solver, {
    timeoutMs,
    limit,
    concurrency,
  });

  sendJson(response, 200, records);
}

// -----------------------------------------------------------------------------
// Server bootstrap
// -----------------------------------------------------------------------------

const server = http.createServer(async (request, response) => {
  try {
    if (!request.url || !request.method) {
      sendError(response, 400, 'Invalid request.');
      return;
    }

    // Handle CORS preflight before routing normal API traffic.
    if (request.method === 'OPTIONS') {
      setJsonHeaders(response);
      response.statusCode = 204;
      response.end();
      return;
    }

    const url = new URL(request.url, `http://${request.headers.host}`);

    if (request.method === 'GET' && url.pathname === '/health') {
      await handleHealth(request, response);
      return;
    }

    if (request.method === 'GET' && url.pathname === '/benchmark-families') {
      await handleBenchmarkFamilies(request, response);
      return;
    }

    if (request.method === 'POST' && url.pathname === '/solve') {
      await handleSolve(request, response);
      return;
    }

    if (request.method === 'GET' && url.pathname === '/benchmark') {
      await handleBenchmark(request, response);
      return;
    }

    sendError(response, 404, 'Route not found.');
  } catch (error) {
    sendError(
      response,
      500,
      error instanceof Error ? error.message : 'Unexpected server error.',
    );
  }
});

server.listen(PORT, () => {
  console.log(`SAT adapter server running on http://localhost:${PORT}`);
});
