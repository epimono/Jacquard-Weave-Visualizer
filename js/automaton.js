/*
 * automaton.js — "designs itself" patterns from cellular automata, after
 * L. Taalman, "AutoScarf: The Scarf That Designs Itself", Bridges 2026.
 * Pure (no DOM). Exposes `WeaveAutomaton`.
 *
 * A row of on/off cells is one generation; each new generation follows from the
 * one before it by a rule on three neighbours L, C, R. Here a generation is a
 * pick (or a band of picks), so the cloth designs itself pick by pick, as a
 * scarf does stitch by stitch. Cells are 0/1; 1 = "live" (contrast colour).
 *
 * Grid layout (the paper's "grid", as in knitted stockinette): cell (r, k)
 * follows from L = (r−1, k−1), C = (r−1, k), R = (r−1, k+1).
 */
(function (root) {
  'use strict';

  /** Easy-to-remember rules from the paper, with their Wolfram numbers. */
  var RULES = [
    { id: 'lr-different', number: 90, name: 'LR-different', text: 'live if exactly one of L and R is live' },
    { id: 'lcr-one', number: 22, name: 'LCR-one', text: 'live if exactly one of L, C, R is live' },
    { id: 'lcr-odd', number: 150, name: 'LCR-odd', text: 'live if one or three of L, C, R are live' },
    { id: 'lcr-even', number: 105, name: 'LCR-even', text: 'live if none or two of L, C, R are live' }
  ];

  var MAX_CELLS = 256;
  var MAX_GENERATIONS = 4096;

  /** Wolfram convention: the output for neighbourhood LCR is bit (4L + 2C + R) of the rule number. */
  function apply(rule, L, C, R) { return (rule >> (L * 4 + C * 2 + R)) & 1; }

  /** Small seeded PRNG (mulberry32) so a random start can be reproduced. */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * The first generation, n cells.
   * start: 'single' (one live cell in the middle), 'symmetric' (random, mirror
   * symmetric), 'random', or 'custom' with `code` (0/1 text, repeated to fill).
   */
  function firstRow(n, start, opts) {
    opts = opts || {};
    var row = new Array(n).fill(0), rand = rng(opts.seed || 1), i;
    if (start === 'custom') {
      var code = String(opts.code || '').replace(/[^01]/g, '');
      if (!code) code = '1';
      for (i = 0; i < n; i++) row[i] = +code[i % code.length];
    } else if (start === 'random') {
      for (i = 0; i < n; i++) row[i] = rand() < 0.5 ? 1 : 0;
    } else if (start === 'symmetric') {
      for (i = 0; i < Math.ceil(n / 2); i++) row[i] = row[n - 1 - i] = rand() < 0.5 ? 1 : 0;
    } else {
      row[Math.floor((n - 1) / 2)] = 1;
    }
    return row;
  }

  /**
   * Run the automaton. opts: { rule (0–255), cells, generations, start, code,
   * seed, edges: 'wrap' | 'off' | 'on' }.
   * Returns { rows: generations × cells (0/1), cycle: { start, period } | null }.
   * `cycle`: generations from `start` on repeat every `period` (the first row
   * seen twice within the generations run).
   */
  function run(opts) {
    var n = Math.max(3, Math.min(MAX_CELLS, opts.cells | 0));
    var G = Math.max(1, Math.min(MAX_GENERATIONS, opts.generations | 0));
    var rule = opts.rule & 255;
    var edge = opts.edges === 'on' ? 1 : 0, wrap = opts.edges !== 'off' && opts.edges !== 'on';
    var at = function (row, k) {
      if (k >= 0 && k < n) return row[k];
      return wrap ? row[((k % n) + n) % n] : edge;
    };
    var rows = [firstRow(n, opts.start, opts)];
    var seen = {}, cycle = null;
    seen[rows[0].join('')] = 0;
    for (var r = 1; r < G; r++) {
      var prev = rows[r - 1], row = new Array(n);
      for (var k = 0; k < n; k++) row[k] = apply(rule, at(prev, k - 1), prev[k], at(prev, k + 1));
      rows.push(row);
      if (!cycle) {
        var kk = row.join('');
        if (seen[kk] !== undefined) cycle = { start: seen[kk], period: r - seen[kk] };
        else seen[kk] = r;
      }
    }
    return { rows: rows, cycle: cycle, cells: n };
  }

  /** Cells → a 0/1 matrix in cloth coordinates (1 = live), each cell `block` × `block` threads. */
  function toMatrix(rows, block) {
    var b = Math.max(1, block | 0), G = rows.length, n = G ? rows[0].length : 0, m = [];
    for (var r = 0; r < G * b; r++) {
      var gr = rows[Math.floor(r / b)], line = new Array(n * b);
      for (var c = 0; c < n * b; c++) line[c] = gr[Math.floor(c / b)];
      m.push(line);
    }
    return m;
  }

  var api = { RULES: RULES, MAX_CELLS: MAX_CELLS, MAX_GENERATIONS: MAX_GENERATIONS,
    apply: apply, rng: rng, firstRow: firstRow, run: run, toMatrix: toMatrix };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeaveAutomaton = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
