# Documentation

| Document | What it covers |
| --- | --- |
| [architecture.md](architecture.md) | How each solver works, what they share, what is deliberately absent, and why |
| [benchmarks.md](benchmarks.md) | Every family, what region of the proof-complexity landscape it probes, and two benchmark traps |
| [reproducing.md](reproducing.md) | Rebuilding every number in the paper from a clean clone |
| [verification.md](verification.md) | The five checks the results rest on, and what each would catch |

The preprint itself lives in [`../documents/paper/`](../documents/paper/).
Its own README explains how it is built — in short, `main.tex` contains no
measured numbers, only macro references to figures generated from the
measurement CSV.
