// Nonogram solver — make.fun entry for nonogram-solver-01-run-20261202.
//
// From-scratch solver (Node 22, no dependencies, no network):
//   1. exact line solving by dynamic programming (every placement of the
//      clue consistent with the cells already fixed is weighed; a cell is
//      fixed when every placement agrees on it), run to a fixpoint over
//      dirty rows and columns only;
//   2. probing: try an undecided cell both ways, propagate, and keep what
//      both trials agree on or what a contradiction rules out;
//   3. depth-first backtracking search with probing at every node,
//      branching on the first undecided cell of the most constrained
//      line. Probing everywhere is what cracks the medium puzzles: on
//      these random grids a single set cell rarely forces anything, so
//      the trials have to run over the whole grid, not just one line.
//
// Everything is budgeted in counted work (line solves), never by the wall
// clock, so two runs write byte-identical outputs. No Date.now, no
// Math.random, no environment input except the harness's own
// MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR (same pattern as the kit starter).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

/** Parse puzzle.txt: "W H", then H row clues, then W column clues; "0" is []. */
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(/\s+/).map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

/** The block lengths of one line of cells (true = filled). */
function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

const sameClue = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Whether a complete grid satisfies every clue. */
function verifyGrid(p, grid) {
  const { width: W, height: H } = p;
  for (let y = 0; y < H; y++) {
    const row = [];
    for (let x = 0; x < W; x++) row.push(grid[y * W + x] === FILLED);
    if (!sameClue(lineClue(row), p.rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    const col = [];
    for (let y = 0; y < H; y++) col.push(grid[y * W + x] === FILLED);
    if (!sameClue(lineClue(col), p.cols[x])) return false;
  }
  return true;
}

/**
 * Exact line solver with placement counting. `line` holds
 * UNKNOWN/FILLED/EMPTY, `clue` its block lengths. solve() writes the cells
 * every placement agrees on into `out` and returns true, or false on
 * contradiction. countPlacements() returns how many placements fit
 * (capped), and genPlacement() writes the rank-th placement (lexicographic
 * by block starts) into `out`. Scratch buffers are reused across calls.
 */
class LineSolver {
  constructor(maxLen, maxBlocks) {
    const W1 = maxLen + 1;
    this.W1 = W1;
    this.fwd = new Uint8Array((maxBlocks + 1) * W1);
    this.bwd = new Uint8Array((maxBlocks + 1) * W1);
    this.cntF = new Int32Array((maxBlocks + 1) * W1);
    this.cntB = new Int32Array((maxBlocks + 1) * W1);
    this.prefEmpty = new Int32Array(maxLen + 1);
    this.prefFilled = new Int32Array(maxLen + 1);
    this.canEmpty = new Uint8Array(maxLen);
    this.diff = new Int32Array(maxLen + 1);
  }

  solve(line, clue, out) {
    const L = line.length;
    const k = clue.length;
    const W1 = L + 1;
    const { fwd, bwd, prefEmpty, prefFilled, canEmpty, diff } = this;
    for (let i = 0; i < L; i++) {
      prefEmpty[i + 1] = prefEmpty[i] + (line[i] === EMPTY ? 1 : 0);
      prefFilled[i + 1] = prefFilled[i] + (line[i] === FILLED ? 1 : 0);
    }
    const noEmpty = (a, b) => prefEmpty[b] - prefEmpty[a] === 0;
    const noFilled = (a, b) => prefFilled[b] - prefFilled[a] === 0;
    // fwd[j][i]: blocks 0..j-1 fit inside [0, i).
    for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
    for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1];
      const base = j * W1;
      const prev = (j - 1) * W1;
      for (let i = 1; i <= L; i++) {
        let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
        if (!ok) {
          const s = i - len;
          if (s >= 0 && noEmpty(s, i)) {
            ok = j === 1
              ? fwd[s] === 1
              : s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
          }
        }
        fwd[base + i] = ok ? 1 : 0;
      }
    }
    if (fwd[k * W1 + L] !== 1) return false;
    // bwd[j][i]: blocks j..k-1 fit inside [i, L).
    for (let i = 0; i <= L; i++) bwd[k * W1 + i] = noFilled(i, L) ? 1 : 0;
    for (let j = 0; j < k; j++) bwd[j * W1 + L] = 0;
    for (let j = k - 1; j >= 0; j--) {
      const len = clue[j];
      const base = j * W1;
      const next = (j + 1) * W1;
      for (let i = L - 1; i >= 0; i--) {
        let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
        if (!ok) {
          const e = i + len;
          if (e <= L && noEmpty(i, e)) {
            ok = j === k - 1
              ? bwd[k * W1 + e] === 1
              : e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
          }
        }
        bwd[base + i] = ok ? 1 : 0;
      }
    }
    for (let c = 0; c < L; c++) {
      let e = 0;
      for (let j = 0; j <= k; j++) {
        if (fwd[j * W1 + c] === 1 && bwd[j * W1 + c + 1] === 1) { e = 1; break; }
      }
      canEmpty[c] = e;
    }
    diff.fill(0, 0, L + 1);
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      for (let s = 0; s + len <= L; s++) {
        if (!noEmpty(s, s + len)) continue;
        const left = j === 0
          ? fwd[s] === 1
          : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
        if (!left) continue;
        const e = s + len;
        const right = j === k - 1
          ? bwd[k * W1 + e] === 1
          : e < L && line[e] !== FILLED && bwd[(j + 1) * W1 + e + 1] === 1;
        if (!right) continue;
        diff[s]++;
        diff[e]--;
      }
    }
    let run = 0;
    for (let c = 0; c < L; c++) {
      run += diff[c];
      const f = run > 0;
      const e = canEmpty[c] === 1;
      if (line[c] === FILLED) {
        if (!f) return false;
        out[c] = FILLED;
      } else if (line[c] === EMPTY) {
        if (!e) return false;
        out[c] = EMPTY;
      } else {
        if (!f && !e) return false;
        out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
      }
    }
    return true;
  }
}

/** Counted work budget: one unit per line solve, shared across a run. */
class Budget {
  constructor(limit) { this.limit = limit; this.used = 0; }
  get left() { return this.limit - this.used; }
  get out() { return this.used >= this.limit; }
  spend(n = 1) { this.used += n; }
}

/**
 * Line solving to a fixpoint on `grid` (changed in place), with reusable
 * scratch. Only dirty lines are solved; a solved line that changes cells
 * dirties the crossing lines. Returns 'solved' | 'stuck' | 'contradiction'.
 * seedRow/seedCol limit the initial dirty lines (a trial touches one cell).
 */
class Propagator {
  constructor(p) {
    this.p = p;
    this.rowDirty = new Uint8Array(p.height);
    this.colDirty = new Uint8Array(p.width);
    this.rowQ = [];
    this.colQ = [];
    this.rowBuf = new Int8Array(p.width);
    this.rowOut = new Int8Array(p.width);
    this.colBuf = new Int8Array(p.height);
    this.colOut = new Int8Array(p.height);
  }

  run(grid, ls, budget, seedRow = -1, seedCol = -1) {
    const { width: W, height: H, rows, cols } = this.p;
    const { rowDirty, colDirty, rowQ, colQ, rowBuf, rowOut, colBuf, colOut } = this;
    rowDirty.fill(0);
    colDirty.fill(0);
    rowQ.length = 0;
    colQ.length = 0;
    let rq = 0;
    let cq = 0;
    const markRow = (y) => { if (!rowDirty[y]) { rowDirty[y] = 1; rowQ.push(y); } };
    const markCol = (x) => { if (!colDirty[x]) { colDirty[x] = 1; colQ.push(x); } };
    if (seedRow >= 0) markRow(seedRow);
    else for (let y = 0; y < H; y++) markRow(y);
    if (seedCol >= 0) markCol(seedCol);
    else for (let x = 0; x < W; x++) markCol(x);
    for (;;) {
      let moved = false;
      while (rq < rowQ.length) {
        const y = rowQ[rq++];
        rowDirty[y] = 0;
        let unknown = 0;
        for (let x = 0; x < W; x++) {
          rowBuf[x] = grid[y * W + x];
          if (rowBuf[x] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (budget.out) return { status: 'stuck', budgetOut: true };
        budget.spend();
        if (!ls.solve(rowBuf, rows[y], rowOut)) return { status: 'contradiction', budgetOut: false };
        for (let x = 0; x < W; x++) {
          if (rowOut[x] !== rowBuf[x]) {
            grid[y * W + x] = rowOut[x];
            markCol(x);
            moved = true;
          }
        }
      }
      while (cq < colQ.length) {
        const x = colQ[cq++];
        colDirty[x] = 0;
        let unknown = 0;
        for (let y = 0; y < H; y++) {
          colBuf[y] = grid[y * W + x];
          if (colBuf[y] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (budget.out) return { status: 'stuck', budgetOut: true };
        budget.spend();
        if (!ls.solve(colBuf, cols[x], colOut)) return { status: 'contradiction', budgetOut: false };
        for (let y = 0; y < H; y++) {
          if (colOut[y] !== colBuf[y]) {
            grid[y * W + x] = colOut[y];
            markRow(y);
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck', budgetOut: false };
    return { status: verifyGrid(this.p, grid) ? 'solved' : 'contradiction', budgetOut: false };
  }
}

/** The line (row or column) with the fewest unknown cells (> 0), if any. */
function mostConstrainedLine(p, grid) {
  const { width: W, height: H } = p;
  let best = null;
  let bestN = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = x; }
    }
    if (n > 0 && n < bestN) { bestN = n; best = { isRow: true, index: y, first, count: n }; }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y; }
    }
    if (n > 0 && n < bestN) { bestN = n; best = { isRow: false, index: x, first, count: n }; }
  }
  return best;
}

/**
 * Probing on `grid` (changed in place): propagate, then try every unknown
 * cell both ways, in row-major order. A value that contradicts is ruled
 * out (the other trial's grid is adopted); cells both trials agree on are
 * kept and propagated at once; a trial that solves is adopted. The pass
 * keeps going after an adoption instead of restarting, and agreement
 * changes are propagated immediately, so each later trial sees a more
 * informed grid. Repeats while a pass changes something. This is the
 * workhorse: on these puzzles a single set cell rarely forces anything,
 * so the trials have to run everywhere, not just on one line.
 */
function probe(p, grid, ls, prop, budget) {
  let r = prop.run(grid, ls, budget);
  if (r.status !== 'stuck') return r;
  const { width: W } = p;
  for (let moved = true; moved;) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (budget.out) return { status: 'stuck', budgetOut: true };
      if (grid[cell] !== UNKNOWN) continue;
      const y = (cell / W) | 0;
      const x = cell % W;
      const results = [];
      for (const v of [FILLED, EMPTY]) {
        const g = grid.slice();
        g[cell] = v;
        const rr = prop.run(g, ls, budget, y, x);
        results.push({ grid: g, status: rr.status });
        if (rr.status === 'solved') { grid.set(g); return { status: 'solved', budgetOut: false }; }
        if (budget.out) return { status: 'stuck', budgetOut: true };
      }
      const [a, b] = results;
      if (a.status === 'contradiction' && b.status === 'contradiction') return { status: 'contradiction', budgetOut: false };
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        let agreed = false;
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            agreed = true;
          }
        }
        if (agreed) {
          changed = true;
          const rr = prop.run(grid, ls, budget);
          if (rr.status !== 'stuck') return rr;
          if (budget.out) return { status: 'stuck', budgetOut: true };
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck', budgetOut: false };
}

/**
 * Depth-first search branching on one cell at a time: at every node,
 * probe the whole grid (a single set cell rarely forces anything here,
 * so the trials have to run everywhere), then branch on the first
 * undecided cell of the most constrained line, FILLED first. Bounded by
 * the work budget and a node cap, both counted, never clocked.
 */
function searchCells(p, startGrid, ls, prop, budget, maxNodes) {
  let nodes = 0;
  const visit = (grid, depth) => {
    if (budget.out || nodes >= maxNodes) return null;
    nodes++;
    const g = grid.slice();
    const r = probe(p, g, ls, prop, budget);
    if (budget.out || nodes >= maxNodes) return null;
    if (r.status === 'contradiction') return null;
    if (r.status === 'solved') return g;
    const line = mostConstrainedLine(p, g);
    if (!line) return verifyGrid(p, g) ? g : null;
    const cell = line.isRow ? line.index * p.width + line.first : line.first * p.width + line.index;
    for (const v of [FILLED, EMPTY]) {
      const h = g.slice();
      h[cell] = v;
      const found = visit(h, depth + 1);
      if (found) return found;
      if (budget.out || nodes >= maxNodes) return null;
    }
    return null;
  };
  return visit(startGrid, 0);
}

/** Solve one puzzle inside its work budget; always returns a full grid. */
function solvePuzzle(p, ls, budget) {
  const prop = new Propagator(p);
  const grid = new Int8Array(p.width * p.height);
  const r = probe(p, grid, ls, prop, budget);
  if (r.status === 'solved') return { grid, solved: true };
  if (r.status !== 'contradiction') {
    const found = searchCells(p, grid, ls, prop, budget, 3000);
    if (found) return { grid: found, solved: true };
  }
  return { grid, solved: false };
}

/** solution.txt text for a grid: '#' filled, '.' anything else. */
function gridText(p, grid) {
  const out = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Work budget per puzzle by size (line solves), and a global cap across
// the set. Small puzzles are cheap; the big ones get the most, but no
// single puzzle can eat the whole wall.
const GLOBAL_LIMIT = 400000;
const globalBudget = new Budget(GLOBAL_LIMIT);
const perPuzzleLimit = (p) => {
  const side = Math.max(p.width, p.height);
  if (side <= 30) return 25000;
  if (side <= 50) return 100000;
  return 40000;
};

for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const maxLen = Math.max(puzzle.width, puzzle.height);
  const maxBlocks = Math.max(
    ...puzzle.rows.map((c) => c.length),
    ...puzzle.cols.map((c) => c.length),
    1,
  );
  const ls = new LineSolver(maxLen, maxBlocks);
  const cap = Math.min(perPuzzleLimit(puzzle), Math.max(globalBudget.left, 5000));
  const budget = new Budget(cap);
  const { grid } = solvePuzzle(puzzle, ls, budget);
  globalBudget.spend(budget.used);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
