/* Motor de sudoku: resolver, generar, graduar dificultad y pistas.
   Funciona en el navegador (window.SudokuEngine) y en Node (require). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SudokuEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ROW = [], COL = [], BOX = [];
  const UNITS = [];      // 27 unidades: 9 filas, 9 columnas, 9 cajas
  const CELL_UNITS = []; // [fila, columna, caja] de cada casilla
  const PEERS = [];      // 20 vecinas de cada casilla

  for (let i = 0; i < 81; i++) {
    ROW[i] = Math.floor(i / 9);
    COL[i] = i % 9;
    BOX[i] = Math.floor(ROW[i] / 3) * 3 + Math.floor(COL[i] / 3);
  }
  for (let r = 0; r < 9; r++) { const u = []; for (let c = 0; c < 9; c++) u.push(r * 9 + c); UNITS.push(u); }
  for (let c = 0; c < 9; c++) { const u = []; for (let r = 0; r < 9; r++) u.push(r * 9 + c); UNITS.push(u); }
  for (let b = 0; b < 9; b++) {
    const br = Math.floor(b / 3) * 3, bc = (b % 3) * 3, u = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) u.push((br + r) * 9 + bc + c);
    UNITS.push(u);
  }
  for (let i = 0; i < 81; i++) {
    CELL_UNITS[i] = [ROW[i], 9 + COL[i], 18 + BOX[i]];
    const s = new Set();
    for (const u of CELL_UNITS[i]) for (const j of UNITS[u]) if (j !== i) s.add(j);
    PEERS[i] = [...s];
  }

  const ALL = 0x3fe; // bits 1..9
  const bit = (d) => 1 << d;
  function popcount(m) { let c = 0; while (m) { m &= m - 1; c++; } return c; }
  function digitsOf(m) { const a = []; for (let d = 1; d <= 9; d++) if (m & (1 << d)) a.push(d); return a; }
  function firstDigit(m) { for (let d = 1; d <= 9; d++) if (m & (1 << d)) return d; return 0; }

  // ---------- RNG con semilla ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // ---------- Resolver por backtracking ----------
  // Devuelve hasta `limit` soluciones (cuenta) y, opcionalmente, la primera.
  function search(grid, limit, rng) {
    const g = grid.slice();
    const rowM = new Array(9).fill(0), colM = new Array(9).fill(0), boxM = new Array(9).fill(0);
    for (let i = 0; i < 81; i++) {
      const d = g[i];
      if (!d) continue;
      const b = bit(d);
      if ((rowM[ROW[i]] | colM[COL[i]] | boxM[BOX[i]]) & b) return { count: 0, solution: null };
      rowM[ROW[i]] |= b; colM[COL[i]] |= b; boxM[BOX[i]] |= b;
    }
    let count = 0, solution = null;
    const order = [1, 2, 3, 4, 5, 6, 7, 8, 9];

    function rec() {
      let best = -1, bestMask = 0, bestCount = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = ALL & ~(rowM[ROW[i]] | colM[COL[i]] | boxM[BOX[i]]);
        const c = popcount(m);
        if (c < bestCount) { best = i; bestMask = m; bestCount = c; if (c <= 1) break; }
      }
      if (best === -1) {
        count++;
        if (!solution) solution = g.slice();
        return count >= limit;
      }
      if (bestCount === 0) return false;
      const digits = rng ? shuffle(order.slice(), rng) : order;
      for (const d of digits) {
        const b = bit(d);
        if (!(bestMask & b)) continue;
        g[best] = d; rowM[ROW[best]] |= b; colM[COL[best]] |= b; boxM[BOX[best]] |= b;
        if (rec()) return true;
        g[best] = 0; rowM[ROW[best]] &= ~b; colM[COL[best]] &= ~b; boxM[BOX[best]] &= ~b;
      }
      return false;
    }
    rec();
    return { count, solution };
  }

  function countSolutions(grid, limit = 2) { return search(grid, limit).count; }
  function solve(grid) { return search(grid, 1).solution; }

  // ---------- Candidatos y técnicas humanas ----------
  function makeCandidates(g) {
    const cand = new Array(81).fill(0);
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      let m = ALL;
      for (const p of PEERS[i]) if (g[p]) m &= ~bit(g[p]);
      cand[i] = m;
    }
    return cand;
  }
  function placeDigit(g, cand, i, d) {
    g[i] = d; cand[i] = 0;
    for (const p of PEERS[i]) cand[p] &= ~bit(d);
  }

  function nakedSingle(g, cand) {
    for (let i = 0; i < 81; i++) {
      if (!g[i] && popcount(cand[i]) === 1) return { type: 'naked', i, d: firstDigit(cand[i]) };
    }
    return null;
  }
  function hiddenSingle(g, cand) {
    // Cajas primero: es lo que una persona suele mirar antes.
    const unitOrder = [];
    for (let u = 18; u < 27; u++) unitOrder.push(u);
    for (let u = 0; u < 18; u++) unitOrder.push(u);
    for (const u of unitOrder) {
      for (let d = 1; d <= 9; d++) {
        const b = bit(d);
        let pos = -1, n = 0;
        for (const i of UNITS[u]) {
          if (g[i] === d) { n = -1; break; }
          if (!g[i] && (cand[i] & b)) { pos = i; n++; }
        }
        if (n === 1) return { type: 'hidden', i: pos, d, unit: u };
      }
    }
    return null;
  }

  function eliminate(cand, cells, mask) {
    let changed = false;
    for (const i of cells) {
      if (cand[i] & mask) { cand[i] &= ~mask; changed = true; }
    }
    return changed;
  }

  function lockedCandidates(g, cand) {
    let changed = false;
    // Apuntando: dentro de una caja, un dígito solo en una fila/columna.
    for (let b = 18; b < 27; b++) {
      for (let d = 1; d <= 9; d++) {
        const m = bit(d);
        const cells = UNITS[b].filter((i) => !g[i] && (cand[i] & m));
        if (cells.length < 2) continue;
        const r = ROW[cells[0]], c = COL[cells[0]];
        if (cells.every((i) => ROW[i] === r)) {
          changed = eliminate(cand, UNITS[r].filter((i) => !cells.includes(i)), m) || changed;
        }
        if (cells.every((i) => COL[i] === c)) {
          changed = eliminate(cand, UNITS[9 + c].filter((i) => !cells.includes(i)), m) || changed;
        }
        if (changed) return true;
      }
    }
    // Reclamando: dentro de una fila/columna, un dígito solo en una caja.
    for (let u = 0; u < 18; u++) {
      for (let d = 1; d <= 9; d++) {
        const m = bit(d);
        const cells = UNITS[u].filter((i) => !g[i] && (cand[i] & m));
        if (cells.length < 2) continue;
        const bx = BOX[cells[0]];
        if (cells.every((i) => BOX[i] === bx)) {
          changed = eliminate(cand, UNITS[18 + bx].filter((i) => !cells.includes(i)), m) || changed;
          if (changed) return true;
        }
      }
    }
    return false;
  }

  function combinations(arr, k, start = 0, acc = [], out = []) {
    if (acc.length === k) { out.push(acc.slice()); return out; }
    for (let i = start; i < arr.length; i++) {
      acc.push(arr[i]);
      combinations(arr, k, i + 1, acc, out);
      acc.pop();
    }
    return out;
  }

  function nakedSubset(g, cand, n) {
    for (let u = 0; u < 27; u++) {
      const empty = UNITS[u].filter((i) => !g[i]);
      if (empty.length <= n) continue;
      const pool = empty.filter((i) => { const c = popcount(cand[i]); return c >= 2 && c <= n; });
      if (pool.length < n) continue;
      for (const combo of combinations(pool, n)) {
        let union = 0;
        for (const i of combo) union |= cand[i];
        if (popcount(union) !== n) continue;
        const others = empty.filter((i) => !combo.includes(i));
        if (eliminate(cand, others, union)) return true;
      }
    }
    return false;
  }

  function hiddenSubset(g, cand, n) {
    for (let u = 0; u < 27; u++) {
      const empty = UNITS[u].filter((i) => !g[i]);
      if (empty.length <= n) continue;
      const digits = [];
      const posOf = {};
      for (let d = 1; d <= 9; d++) {
        const cells = empty.filter((i) => cand[i] & bit(d));
        if (cells.length >= 2 && cells.length <= n) { digits.push(d); posOf[d] = cells; }
      }
      if (digits.length < n) continue;
      for (const combo of combinations(digits, n)) {
        const cells = new Set();
        for (const d of combo) for (const i of posOf[d]) cells.add(i);
        if (cells.size !== n) continue;
        let keep = 0;
        for (const d of combo) keep |= bit(d);
        let changed = false;
        for (const i of cells) {
          if (cand[i] & ~keep) { cand[i] &= keep; changed = true; }
        }
        if (changed) return true;
      }
    }
    return false;
  }

  function fish(g, cand, n) {
    for (let d = 1; d <= 9; d++) {
      const m = bit(d);
      for (const byRow of [true, false]) {
        const lines = [];
        for (let k = 0; k < 9; k++) {
          const unit = UNITS[byRow ? k : 9 + k];
          const pos = unit.filter((i) => !g[i] && (cand[i] & m)).map((i) => (byRow ? COL[i] : ROW[i]));
          if (pos.length >= 2 && pos.length <= n) lines.push({ k, pos });
        }
        if (lines.length < n) continue;
        for (const combo of combinations(lines, n)) {
          const cover = new Set();
          for (const l of combo) for (const p of l.pos) cover.add(p);
          if (cover.size !== n) continue;
          const baseLines = new Set(combo.map((l) => l.k));
          const targets = [];
          for (const p of cover) {
            const unit = UNITS[byRow ? 9 + p : p];
            for (const i of unit) {
              const line = byRow ? ROW[i] : COL[i];
              if (!baseLines.has(line) && !g[i]) targets.push(i);
            }
          }
          if (eliminate(cand, targets, m)) return true;
        }
      }
    }
    return false;
  }

  function yWing(g, cand) {
    for (let pivot = 0; pivot < 81; pivot++) {
      if (g[pivot] || popcount(cand[pivot]) !== 2) continue;
      const [a, b] = digitsOf(cand[pivot]);
      const wings = PEERS[pivot].filter((p) => !g[p] && popcount(cand[p]) === 2);
      for (const p1 of wings) {
        const m1 = cand[p1];
        if (!(m1 & bit(a)) || (m1 & bit(b))) continue;
        const c = firstDigit(m1 & ~bit(a));
        for (const p2 of wings) {
          if (p2 === p1) continue;
          if (cand[p2] !== (bit(b) | bit(c))) continue;
          const targets = PEERS[p1].filter((i) => i !== pivot && i !== p2 && !g[i] && PEERS[p2].includes(i));
          if (eliminate(cand, targets, bit(c))) return true;
        }
      }
    }
    return false;
  }

  // Aplica el paso más sencillo posible. Devuelve el nivel de la técnica (0 si se atasca).
  function logicalStep(g, cand) {
    let s = hiddenSingle(g, cand);
    if (s) { placeDigit(g, cand, s.i, s.d); return 1; }
    s = nakedSingle(g, cand);
    if (s) { placeDigit(g, cand, s.i, s.d); return 1.5; }
    if (lockedCandidates(g, cand)) return 2;
    if (nakedSubset(g, cand, 2)) return 2;
    if (hiddenSubset(g, cand, 2)) return 2;
    if (nakedSubset(g, cand, 3)) return 3;
    if (hiddenSubset(g, cand, 3)) return 3;
    if (fish(g, cand, 2)) return 3;
    if (yWing(g, cand)) return 3;
    if (fish(g, cand, 3)) return 4;
    if (nakedSubset(g, cand, 4)) return 4;
    if (hiddenSubset(g, cand, 4)) return 4;
    return 0;
  }

  function analyze(puzzle) {
    const g = puzzle.slice();
    const cand = makeCandidates(g);
    let maxTier = 0, nakedUsed = false;
    const tierCount = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (let guard = 0; guard < 2000; guard++) {
      if (g.every((v) => v)) return { solved: true, maxTier, nakedUsed, tierCount };
      for (let i = 0; i < 81; i++) if (!g[i] && !cand[i]) return { solved: false, maxTier: 9, tierCount };
      const t = logicalStep(g, cand);
      if (!t) return { solved: false, maxTier: 5, nakedUsed, tierCount };
      if (t === 1.5) nakedUsed = true;
      const tier = Math.floor(t);
      tierCount[tier]++;
      if (tier > maxTier) maxTier = tier;
    }
    return { solved: false, maxTier: 9, tierCount };
  }

  const LEVELS = [
    { id: 1, key: 'facil', name: 'Fácil' },
    { id: 2, key: 'medio', name: 'Medio' },
    { id: 3, key: 'dificil', name: 'Difícil' },
    { id: 4, key: 'experto', name: 'Experto' },
  ];

  // Clasifica un sudoku (con solución única) en nivel 1-4, o 0 si no encaja.
  function classify(puzzle) {
    const givens = puzzle.filter((v) => v).length;
    const a = analyze(puzzle);
    if (!a.solved) return 0;
    if (a.maxTier === 1 && !a.nakedUsed && givens >= 36) return 1;
    if (a.maxTier <= 1 && givens >= 28 && givens <= 34) return 2;
    if (a.maxTier === 2 && givens >= 26) return 2;
    if (a.maxTier === 3 && a.tierCount[3] <= 2 && givens >= 24) return 3;
    if (a.maxTier === 4 || (a.maxTier === 3 && a.tierCount[3] >= 3)) return 4;
    return 0;
  }

  // ---------- Generador ----------
  const MIN_GIVENS = { 1: 36, 2: 28, 3: 22, 4: 17 };

  function generateCandidate(level, rng) {
    const full = search(new Array(81).fill(0), 1, rng).solution;
    const puzzle = full.slice();
    const order = shuffle([...Array(41).keys()], rng);
    let givens = 81;
    for (const i of order) {
      if (givens <= MIN_GIVENS[level]) break;
      const j = 80 - i;
      const a = puzzle[i], b = puzzle[j];
      puzzle[i] = 0; puzzle[j] = 0;
      if (countSolutions(puzzle, 2) !== 1) { puzzle[i] = a; puzzle[j] = b; }
      else givens -= i === j ? 1 : 2;
    }
    return { puzzle, solution: full };
  }

  function generate(level, rng = Math.random, maxTries = 400) {
    for (let t = 0; t < maxTries; t++) {
      const c = generateCandidate(level, rng);
      if (classify(c.puzzle) === level) return c;
    }
    return null;
  }

  // ---------- Transformaciones que conservan la dificultad ----------
  function transform(puzzleStr, rng) {
    const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], rng);
    const map = [0, ...digits];
    const bands = shuffle([0, 1, 2], rng), stacks = shuffle([0, 1, 2], rng);
    const rows = [], cols = [];
    for (const b of bands) for (const r of shuffle([0, 1, 2], rng)) rows.push(b * 3 + r);
    for (const s of stacks) for (const c of shuffle([0, 1, 2], rng)) cols.push(s * 3 + c);
    const transpose = rng() < 0.5;
    let out = '';
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        let sr = rows[r], sc = cols[c];
        if (transpose) [sr, sc] = [sc, sr];
        const ch = puzzleStr[sr * 9 + sc];
        out += ch === '0' || ch === '.' ? '0' : String(map[+ch]);
      }
    }
    return out;
  }

  // ---------- Pistas para la partida en curso ----------
  // values: valores actuales (enunciado + jugador). solution: solución.
  function findHint(values, solution) {
    for (let i = 0; i < 81; i++) {
      if (values[i] && values[i] !== solution[i]) return { type: 'error', i };
    }
    const g = values.slice();
    const cand = makeCandidates(g);
    const hs = hiddenSingle(g, cand);
    const ns = nakedSingle(g, cand);
    // Preferimos la que una persona ve antes: oculta en caja, luego desnuda, luego en fila/columna.
    if (hs && hs.unit >= 18) return hs;
    if (ns) return ns;
    if (hs) return hs;
    const empties = [];
    for (let i = 0; i < 81; i++) if (!values[i]) empties.push(i);
    if (!empties.length) return null;
    // Sin paso sencillo: revelamos la casilla con menos candidatos.
    empties.sort((x, y) => popcount(cand[x]) - popcount(cand[y]));
    return { type: 'reveal', i: empties[0], d: solution[empties[0]] };
  }

  function parse(str) { return [...str].map((ch) => (ch === '.' ? 0 : +ch)); }
  function stringify(arr) { return arr.join(''); }

  return {
    ROW, COL, BOX, UNITS, PEERS, LEVELS,
    bit, popcount, digitsOf, mulberry32, shuffle,
    countSolutions, solve, makeCandidates, analyze, classify,
    generate, transform, findHint, parse, stringify,
  };
});
