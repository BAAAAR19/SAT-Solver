import { Link } from 'react-router-dom';

import { Card } from '../components/ui/Card';

// Two measured results from the benchmark sweep in this repository, chosen
// because together they are the whole point of the project: the same pair of
// solvers, on two superficially similar crafted unsatisfiable formulas, with
// opposite outcomes. Figures come from product/results/csv/paper_results.csv.
const headlineRuns = [
  {
    family: 'PHP⁹',
    caption: 'pigeonhole, 90 variables',
    regime: 'both proof systems hard',
    rows: [
      { solver: 'DPLL', verdict: 'UNSAT', time: '2 857 ms', scale: 0.46 },
      { solver: 'CDCL', verdict: 'UNSAT', time: '20 043 ms', scale: 0.72 },
    ],
    note: 'CDCL closes the search in five times fewer steps and still takes seven times as long.',
  },
  {
    family: 'LOP₁₃',
    caption: 'ordering principle, 156 variables',
    regime: 'tree-like resolution exponentially longer',
    rows: [
      { solver: 'DPLL', verdict: 'no verdict', time: '> 300 s', scale: 1 },
      { solver: 'CDCL', verdict: 'UNSAT', time: '49 ms', scale: 0.19 },
    ],
    note: 'Here the same machinery wins by the whole time budget.',
  },
];

const concepts = [
  {
    title: 'The problem',
    description:
      'Given a formula in conjunctive normal form, decide whether any assignment of true and false to its variables satisfies every clause. It was the first problem shown NP-complete, and it is solved routinely at industrial scale.',
  },
  {
    title: 'DPLL, 1962',
    description:
      'Branch on a variable, propagate the consequences, and backtrack on a contradiction. Its search tree is a tree-like resolution refutation, which means its lower bounds are the proof system’s lower bounds.',
  },
  {
    title: 'CDCL, 1996',
    description:
      'On each conflict, derive a new clause explaining it and keep it. Retained clauses can be reused, which corresponds to general rather than tree-like resolution — exponentially stronger on some families.',
  },
  {
    title: 'What is measured here',
    description:
      'Both solvers share a parser, a clause representation, a timeout and an instrumentation path, so a difference between them is attributable to the inference mechanism rather than to engineering effort.',
  },
];

export function HomePage() {
  return (
    <div className="page page--home">
      <section className="hero">
        <div className="hero__copy">
          <h1>
            Two solvers.
            <br />
            One code base.
          </h1>
          <p className="hero__lede">
            A DPLL and a CDCL solver built on shared foundations, measured across
            290 instances, so that where they differ you can say which part of
            the algorithm is responsible.
          </p>
          <div className="hero__actions">
            <Link to="/solver" className="button button--primary button--md button--link">
              Run a formula
            </Link>
            <Link to="/dashboard" className="button button--secondary button--md button--link">
              Compare benchmarks
            </Link>
          </div>
        </div>

        {/* The hero's right side is the finding itself, not an illustration. */}
        <div className="verdict-board">
          {headlineRuns.map((run) => (
            <article key={run.family} className="verdict-board__case">
              <header className="verdict-board__head">
                <span className="verdict-board__family">{run.family}</span>
                <span className="verdict-board__caption">{run.caption}</span>
              </header>
              <p className="verdict-board__regime">{run.regime}</p>

              <table className="verdict-board__table">
                <tbody>
                  {run.rows.map((row) => (
                    <tr key={row.solver}>
                      <th scope="row" className={`solver-tag solver-tag--${row.solver.toLowerCase()}`}>
                        {row.solver}
                      </th>
                      <td
                        className={
                          row.verdict === 'UNSAT'
                            ? 'verdict-board__verdict is-unsat'
                            : 'verdict-board__verdict is-open'
                        }
                      >
                        {row.verdict}
                      </td>
                      <td className="verdict-board__time">{row.time}</td>
                      <td className="verdict-board__scale">
                        <span className={`magnitude magnitude--${row.solver.toLowerCase()}`}>
                          <span
                            className="magnitude__fill"
                            style={{ width: `${row.scale * 100}%` }}
                          />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <p className="verdict-board__note">{run.note}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="content-section">
        <div className="section-copy">
          <h2>Where clause learning pays, and where it does not</h2>
          <p>
            Propositional proof complexity predicts that CDCL should be
            exponentially faster than DPLL on formulas whose general-resolution
            refutations are much shorter than their tree-like ones, and no faster
            where both are exponentially hard. Those predictions are testable, and
            this project tests them.
          </p>
        </div>

        <div className="card-grid">
          {concepts.map((concept) => (
            <Card key={concept.title} title={concept.title} description={concept.description} />
          ))}
        </div>
      </section>

      <section className="content-section content-section--split">
        <Card
          title="Benchmark dashboard"
          description="Run a whole family and compare the two solvers across it."
          padding="lg"
          footer={
            <Link to="/dashboard" className="text-link">
              Open the dashboard
            </Link>
          }
        >
          <p>
            Families are discovered from the benchmark directory at startup, so
            anything added under <code>product/benchmarks/</code> appears without
            a code change. Timed-out runs report the search they completed rather
            than nothing at all.
          </p>
        </Card>

        <Card
          title="Interactive solver"
          description="Paste DIMACS CNF, pick a solver, and read the search back."
          padding="lg"
          footer={
            <Link to="/solver" className="text-link">
              Open the solver
            </Link>
          }
        >
          <p>
            Input is validated before it is sent. Every satisfying assignment is
            checked clause by clause against the formula before it is shown, and
            a run that exhausts its budget says so rather than reporting a
            verdict it did not reach.
          </p>
        </Card>
      </section>
    </div>
  );
}
