/* Shao Sudoku – puzzle engine: generator, solver, difficulty grader, seeded RNG.
   Grids are arrays of 81 numbers (0 = empty). Works in the browser and in Node. */
(function (root) {
  'use strict';

  // ---------- RNG ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashString(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  // ---------- Geometry ----------
  const ROW = [], COL = [], BOX = [], PEERS = [], UNITS = [];
  for (let i = 0; i < 81; i++) {
    ROW[i] = Math.floor(i / 9); COL[i] = i % 9;
    BOX[i] = Math.floor(ROW[i] / 3) * 3 + Math.floor(COL[i] / 3);
  }
  for (let u = 0; u < 9; u++) {
    const r = [], c = [], b = [];
    for (let i = 0; i < 81; i++) {
      if (ROW[i] === u) r.push(i);
      if (COL[i] === u) c.push(i);
      if (BOX[i] === u) b.push(i);
    }
    UNITS.push(r, c, b); // index: 3u = row, 3u+1 = col, 3u+2 = box
  }
  for (let i = 0; i < 81; i++) {
    const s = new Set();
    for (let j = 0; j < 81; j++) {
      if (j !== i && (ROW[i] === ROW[j] || COL[i] === COL[j] || BOX[i] === BOX[j])) s.add(j);
    }
    PEERS[i] = Array.from(s);
  }
  const ALL = 0x1FF;
  const bit = (d) => 1 << (d - 1);
  function popcount(m) { let c = 0; while (m) { m &= m - 1; c++; } return c; }
  function digitsOf(m) { const out = []; for (let d = 1; d <= 9; d++) if (m & bit(d)) out.push(d); return out; }
  function singleDigit(m) { return 32 - Math.clz32(m); } // m must have one bit set

  // ---------- Backtracking solver (count solutions) ----------
  function countSolutions(grid, limit, rng) {
    limit = limit || 2;
    const g = grid.slice();
    const rows = new Array(9).fill(0), cols = new Array(9).fill(0), boxes = new Array(9).fill(0);
    for (let i = 0; i < 81; i++) {
      const v = g[i];
      if (v) {
        const b = bit(v);
        if ((rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]) & b) return { count: 0, solution: null };
        rows[ROW[i]] |= b; cols[COL[i]] |= b; boxes[BOX[i]] |= b;
      }
    }
    let count = 0, solution = null;
    function rec() {
      // find empty cell with fewest candidates
      let best = -1, bestMask = 0, bestN = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = ALL & ~(rows[ROW[i]] | cols[COL[i]] | boxes[BOX[i]]);
        const n = popcount(m);
        if (n < bestN) { best = i; bestMask = m; bestN = n; if (n <= 1) break; }
      }
      if (best === -1) { count++; if (!solution) solution = g.slice(); return count >= limit; }
      if (bestN === 0) return false;
      let ds = digitsOf(bestMask);
      if (rng) shuffle(ds, rng);
      for (const d of ds) {
        const b = bit(d);
        g[best] = d; rows[ROW[best]] |= b; cols[COL[best]] |= b; boxes[BOX[best]] |= b;
        if (rec()) return true;
        g[best] = 0; rows[ROW[best]] &= ~b; cols[COL[best]] &= ~b; boxes[BOX[best]] &= ~b;
      }
      return false;
    }
    rec();
    return { count, solution };
  }

  function solve(grid) {
    const r = countSolutions(grid, 2);
    return r.count === 1 ? r.solution : null;
  }

  function fullGrid(rng) {
    const r = countSolutions(new Array(81).fill(0), 1, rng);
    return r.solution;
  }

  // ---------- Logical grader ----------
  // Returns { solved, level } where level: 1 = singles, 2 = locked candidates / pairs / triples, 3 = needs more.
  function grade(puzzle) {
    const g = puzzle.slice();
    const cand = new Array(81).fill(0);
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      let m = ALL;
      for (const p of PEERS[i]) if (g[p]) m &= ~bit(g[p]);
      cand[i] = m;
    }
    let level = 1;
    let remaining = g.filter((v) => !v).length;

    function place(i, d) {
      g[i] = d; cand[i] = 0; remaining--;
      const b = bit(d);
      for (const p of PEERS[i]) cand[p] &= ~b;
    }

    function singles() {
      // naked single
      for (let i = 0; i < 81; i++) {
        if (!g[i] && popcount(cand[i]) === 1) { place(i, singleDigit(cand[i])); return true; }
      }
      // hidden single
      for (const unit of UNITS) {
        for (let d = 1; d <= 9; d++) {
          const b = bit(d); let pos = -1, n = 0;
          for (const i of unit) { if (!g[i] && (cand[i] & b)) { pos = i; n++; if (n > 1) break; } }
          if (n === 1) { place(pos, d); return true; }
        }
      }
      return false;
    }

    function lockedCandidates() {
      let changed = false;
      // pointing: in a box, digit confined to one row/col -> remove from rest of that row/col
      for (let bx = 0; bx < 9; bx++) {
        const box = UNITS[bx * 3 + 2];
        for (let d = 1; d <= 9; d++) {
          const b = bit(d);
          const cells = box.filter((i) => !g[i] && (cand[i] & b));
          if (cells.length < 2) continue;
          const r = ROW[cells[0]], c = COL[cells[0]];
          if (cells.every((i) => ROW[i] === r)) {
            for (const i of UNITS[r * 3]) if (BOX[i] !== bx && !g[i] && (cand[i] & b)) { cand[i] &= ~b; changed = true; }
          }
          if (cells.every((i) => COL[i] === c)) {
            for (const i of UNITS[c * 3 + 1]) if (BOX[i] !== bx && !g[i] && (cand[i] & b)) { cand[i] &= ~b; changed = true; }
          }
        }
      }
      // claiming: in a row/col, digit confined to one box -> remove from rest of box
      for (let u = 0; u < 9; u++) {
        for (const unit of [UNITS[u * 3], UNITS[u * 3 + 1]]) {
          for (let d = 1; d <= 9; d++) {
            const b = bit(d);
            const cells = unit.filter((i) => !g[i] && (cand[i] & b));
            if (cells.length < 2) continue;
            const bx = BOX[cells[0]];
            if (cells.every((i) => BOX[i] === bx)) {
              for (const i of UNITS[bx * 3 + 2]) if (!unit.includes(i) && !g[i] && (cand[i] & b)) { cand[i] &= ~b; changed = true; }
            }
          }
        }
      }
      return changed;
    }

    function nakedSubsets() {
      let changed = false;
      for (const unit of UNITS) {
        const empty = unit.filter((i) => !g[i]);
        // pairs and triples
        for (let a = 0; a < empty.length; a++) {
          for (let b = a + 1; b < empty.length; b++) {
            const m2 = cand[empty[a]] | cand[empty[b]];
            if (popcount(m2) === 2) {
              for (const i of empty) if (i !== empty[a] && i !== empty[b] && (cand[i] & m2)) { cand[i] &= ~m2; changed = true; }
            }
            for (let c = b + 1; c < empty.length; c++) {
              const m3 = m2 | cand[empty[c]];
              if (popcount(m3) === 3) {
                for (const i of empty) if (i !== empty[a] && i !== empty[b] && i !== empty[c] && (cand[i] & m3)) { cand[i] &= ~m3; changed = true; }
              }
            }
          }
        }
      }
      return changed;
    }

    function hiddenPairs() {
      let changed = false;
      for (const unit of UNITS) {
        const where = [];
        for (let d = 1; d <= 9; d++) {
          const b = bit(d); const cells = [];
          for (const i of unit) if (!g[i] && (cand[i] & b)) cells.push(i);
          where[d] = cells;
        }
        for (let d1 = 1; d1 <= 9; d1++) {
          if (where[d1].length !== 2) continue;
          for (let d2 = d1 + 1; d2 <= 9; d2++) {
            if (where[d2].length !== 2) continue;
            if (where[d1][0] === where[d2][0] && where[d1][1] === where[d2][1]) {
              const keep = bit(d1) | bit(d2);
              for (const i of where[d1]) if (cand[i] & ~keep) { cand[i] &= keep; changed = true; }
            }
          }
        }
      }
      return changed;
    }

    for (;;) {
      if (remaining === 0) return { solved: true, level };
      for (let i = 0; i < 81; i++) if (!g[i] && cand[i] === 0) return { solved: false, level: 3 };
      if (singles()) continue;
      if (lockedCandidates() || nakedSubsets() || hiddenPairs()) { level = Math.max(level, 2); continue; }
      return { solved: false, level: 3 };
    }
  }

  // ---------- Generator ----------
  const DIFFICULTIES = {
    easy:    { label: 'Easy',    clues: 40, minLevel: 1, maxLevel: 1 },
    medium:  { label: 'Medium',  clues: 34, minLevel: 1, maxLevel: 1 },
    hard:    { label: 'Hard',    clues: 30, minLevel: 1, maxLevel: 2 },
    expert:  { label: 'Expert',  clues: 27, minLevel: 2, maxLevel: 2 },
    master:  { label: 'Master',  clues: 25, minLevel: 2, maxLevel: 3 },
    extreme: { label: 'Extreme', clues: 22, minLevel: 3, maxLevel: 3 },
  };
  const ORDER = ['easy', 'medium', 'hard', 'expert', 'master', 'extreme'];

  // Remove cells (symmetric pairs) from a solved grid down to the clue target while uniqueness holds.
  function carve(solution, targetClues, rng) {
    const puzzle = solution.slice();
    const order = shuffle([...Array(41).keys()], rng); // 0..40, cell i and its 180° twin 80-i
    let clues = 81;
    for (const i of order) {
      if (clues <= targetClues) break;
      const j = 80 - i;
      const a = puzzle[i], b = puzzle[j];
      puzzle[i] = 0; puzzle[j] = 0;
      const removed = i === j ? 1 : 2;
      if (countSolutions(puzzle, 2).count !== 1) { puzzle[i] = a; puzzle[j] = b; }
      else clues -= removed;
    }
    // second pass: single cells (breaks symmetry, needed for low clue counts)
    if (clues > targetClues) {
      for (const i of shuffle([...Array(81).keys()], rng)) {
        if (clues <= targetClues) break;
        if (!puzzle[i]) continue;
        const a = puzzle[i]; puzzle[i] = 0;
        if (countSolutions(puzzle, 2).count !== 1) puzzle[i] = a; else clues--;
      }
    }
    return puzzle;
  }

  function generate(difficulty, seedOrRng) {
    const cfg = DIFFICULTIES[difficulty] || DIFFICULTIES.medium;
    const rng = typeof seedOrRng === 'function' ? seedOrRng
      : mulberry32(seedOrRng == null ? (Math.random() * 2 ** 32) >>> 0 : seedOrRng);
    let best = null;
    const tries = cfg.minLevel >= 3 ? 40 : 25;
    for (let t = 0; t < tries; t++) {
      const solution = fullGrid(rng);
      const puzzle = carve(solution, cfg.clues, rng);
      const gr = grade(puzzle);
      const lvl = gr.level;
      const ok = lvl >= cfg.minLevel && lvl <= cfg.maxLevel;
      if (ok) return { puzzle, solution, difficulty, level: lvl, clues: puzzle.filter(Boolean).length };
      // keep the closest attempt as a fallback
      const dist = lvl < cfg.minLevel ? cfg.minLevel - lvl : lvl - cfg.maxLevel;
      if (!best || dist < best.dist) best = { dist, puzzle, solution, level: lvl };
    }
    return { puzzle: best.puzzle, solution: best.solution, difficulty, level: best.level, clues: best.puzzle.filter(Boolean).length };
  }

  // Daily challenge: same puzzle on every device for a given date string (YYYY-MM-DD).
  function dailyDifficulty(dateStr) {
    const pool = ['medium', 'hard', 'hard', 'expert', 'medium', 'expert', 'master'];
    const [y, m, d] = dateStr.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sun
    return pool[dow];
  }
  function generateDaily(dateStr) {
    const diff = dailyDifficulty(dateStr);
    return generate(diff, hashString('shao-sudoku-daily:' + dateStr));
  }

  const api = { mulberry32, hashString, shuffle, countSolutions, solve, grade, generate, generateDaily,
    dailyDifficulty, DIFFICULTIES, ORDER, ROW, COL, BOX, PEERS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Sudoku = api;
})(typeof self !== 'undefined' ? self : this);
