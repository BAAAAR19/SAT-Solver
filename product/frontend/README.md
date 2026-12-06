# SAT Solver Frontend

React + Vite frontend for the SAT Solver project. It adds:

- A project overview homepage
- A benchmark comparison dashboard for DPLL and CDCL
- An interactive DIMACS solver workspace

## Structure

```text
product/frontend/
├── public/
├── src/
│   ├── components/
│   │   ├── benchmark/
│   │   ├── layout/
│   │   ├── solver/
│   │   └── ui/
│   ├── hooks/
│   ├── pages/
│   ├── services/
│   ├── styles/
│   ├── types/
│   └── utils/
├── .env.example
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Setup

1. Start the adapter backend from the repository root:

   ```bash
   cd product/backend
   npm start
   ```

2. In a second terminal, move into the frontend directory:

   ```bash
   cd product/frontend
   ```

3. Install dependencies:

   ```bash
   npm install
   ```

4. Start the dev server:

   ```bash
   npm run dev
   ```

5. Build for production:

   ```bash
   npm run build
   ```

## Environment

Create a `.env` file in `product/frontend/` if needed:

```bash
VITE_API_BASE_URL=
VITE_PROXY_TARGET=http://localhost:8000
```

- `VITE_API_BASE_URL`: Optional absolute base URL for production or cross-origin backends
- `VITE_PROXY_TARGET`: Dev-only Vite proxy target for `/solve` and `/benchmark`

## Backend Assumptions

This repository now includes a thin adapter backend in `product/backend/` that exposes the required endpoints on `http://localhost:8000`.

The UI assumes the backend exposes:

### Solve endpoint

`POST /solve`

```json
{
  "solver": "dpll",
  "cnf": "p cnf 1 1\n1 0"
}
```

```json
{
  "result": "SAT",
  "assignment": { "x1": true },
  "stats": {
    "runtime": 12,
    "decisions": 4,
    "propagations": 22,
    "conflicts": 0
  }
}
```

### Benchmark endpoint

`GET /benchmark-families`

```json
[
  {
    "id": "satlib/flat50-115",
    "label": "SATLIB / flat50-115",
    "path": "satlib/flat50-115",
    "category": "satlib",
    "categoryLabel": "SATLIB",
    "count": 999
  }
]
```

`GET /benchmark?solver=cdcl&dataset=satlib/flat50-115&timeoutMs=2000&limit=all`

```json
{
  "data": [
    {
      "instance": "flat50-1.cnf",
      "solver": "cdcl",
      "runtime": 120,
      "decisions": 340,
      "propagations": 2000,
      "conflicts": 50
    }
  ],
  "meta": {
    "dataset": "satlib/flat50-115",
    "totalFiles": 999,
    "returnedFiles": 999,
    "timeoutMs": 2000
  }
}
```

The frontend also normalizes a few alternative field names already used in this repository, such as:

- `time_ms` -> `runtime`
- `unit_props` / `unit_propagations` -> propagation metrics
- `file` -> `instance`
- `learned_clauses` -> learned clause count

## Local Development Notes

- Frontend dev server: `http://localhost:5173`
- Adapter backend: `http://localhost:8000`
- Optional helper command from `product/frontend/`: `npm run dev:api`
- The interactive solver now supports configurable execution timeouts up to 60 seconds from the UI.

## Editing `vite.config.ts`

Read the comment on the proxy block before changing it. Two things make it
easy to break, and neither fails loudly:

1. **Vite matches `req.url`, including the query string.** `'^/benchmark$'`
   misses `/benchmark?dataset=…`.
2. **A bare prefix matches more than it looks.** `'/solve'` also matches the
   client-side route `/solver`, which sends a deep link to the page straight
   to the backend.

A route that fails to match does not error. It falls through to the SPA
fallback and returns `index.html` with status 200, and the client then fails
to parse it as JSON. Verify with content types, not status codes:

```bash
curl -sD- -o /dev/null http://localhost:5173/benchmark-families | grep -i content-type
# application/json   -> proxied correctly
# text/html          -> fell through to the SPA fallback
```

There must also never be a `vite.config.js` beside `vite.config.ts`. Vite
resolves the `.js` first, so a stale compiled copy silently overrides every
edit to the real config. `tsconfig.node.json` redirects its emit into
`node_modules/.tmp` to prevent `tsc -b` from creating one, and CI asserts the
file is absent.

## Design conventions

Numbers are set in a monospaced face with tabular figures so columns of counts
compare by eye, and counts above a threshold carry a bar whose width is
proportional to log₁₀ of the value — the measurements here span nine orders of
magnitude.

The verdict colours are reserved: green means SAT, red UNSAT, amber "no
verdict reached". They are never reused decoratively. The two solver colours
match the figures in the paper, so a reader moving between them sees the same
solver in the same colour.
