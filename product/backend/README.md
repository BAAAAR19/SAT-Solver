# SAT Solver Adapter Backend

Thin HTTP adapter around the existing C++ solver binary.

## Run

```bash
cd product/backend
npm start
```

Default port: `8000`

## Endpoints

- `GET /health`
- `GET /benchmark-families`
- `GET /benchmark?solver=dpll&dataset=satlib/flat50-115`
- `POST /solve`

## Notes

- Uses the existing `product/bin/sat_solver` binary.
- Discovers benchmark families dynamically from every `.cnf` directory under `product/benchmarks/`.
- `GET /benchmark-families` returns the available families and file counts.
- `GET /benchmark` accepts optional `timeoutMs`, `limit`, and `concurrency` query params.
- Large families can take time; hard instances return `TIMEOUT` when they hit the per-file timeout.
- The timeout is passed to the solver as `--timeout` rather than enforced by
  killing the process, so a timed-out run still returns the decisions,
  propagations and conflicts it accumulated. The `execFile` timeout remains
  only as an outer guard against a wedged process.
- `POST /solve` responses carry `model_verified`. It is `yes` only after the
  solver has checked the assignment against every clause.
