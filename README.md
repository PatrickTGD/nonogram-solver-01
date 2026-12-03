# Nonogram Solver — make.fun entry

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/PatrickTGD/nonogram-solver-01/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/PatrickTGD/nonogram-solver-01/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

An entry for the [nonogram-solver-01-run-20261202 bounty on make.fun](https://make.fun/bounty/nonogram-solver-01-run-20261202).

A from-scratch nonogram solver in a single TypeScript file (`main.ts`,
Node 22, no dependencies, no network).

## How it works

The grid is held as one byte per cell: unknown, filled, or empty.

1. **Exact line solving** — for each row and column, a dynamic program
   weighs every placement of the clue that fits the cells already fixed
   (forward table: which blocks fit in each prefix; backward table: which
   fit in each suffix). A cell is fixed when every placement agrees on it.
   Lines are re-solved only when a crossing line changed them, until
   nothing moves.
2. **Probing** — try every undecided cell both ways, in row-major order.
   A value that contradicts is ruled out (the other trial's grid is
   adopted); cells both trials agree on are kept and propagated at once;
   a trial that solves is adopted. The pass keeps going after an adoption
   instead of restarting, so each later trial sees a more informed grid.
   This is the workhorse: on these puzzles a single set cell rarely
   forces anything, so the trials have to run over the whole grid.
3. **Backtracking search** — depth-first, branching on the first undecided
   cell of the most constrained line (filled first), with probing at
   every node.

## Speed and determinism

Everything is budgeted in counted work (line solves), never by the wall
clock, so two runs write byte-identical outputs. Each puzzle gets a fixed
work budget by size, and the whole set shares a global cap, so no single
puzzle can eat the 60-second wall — the lesson of the Rubik's Cube entry,
which was fast here and still timed out on the grader.

If a puzzle is not solved inside its budget, the solver still writes a
well-formed grid (undecided cells left empty), so every instance counts
as answered.
