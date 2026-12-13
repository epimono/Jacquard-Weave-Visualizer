/*
 * automaton.js — "designs itself" patterns from cellular automata, after
 * L. Taalman, "AutoScarf: The Scarf That Designs Itself", Bridges 2026.
 * Pure (no DOM). Exposes `WeaveAutomaton`.
 *
 * A row of on/off cells is one generation; each new generation follows from the
 * ones before it by a rule on three neighbours L, C, R. Here a generation is a
 * pick (or a band of picks), so the cloth designs itself pick by pick, as a
 * scarf does stitch by stitch. Cells are 0/1; 1 = "live" (contrast colour).
 *
 * Layouts (paper, Fig. 4):
 *  - grid:  S(r,k) from L = (r−1,k−1), C = (r−1,k), R = (r−1,k+1).
 *  - brick and lock: staggered rows, each row offset half a cell from the one
 *    before. S sits between two cells of the row before (L and R), and C is the
 *    cell two rows below. Odd rows are offset right: L = (r−1,k), R = (r−1,k+1);
 *    even rows: L = (r−1,k−1), R = (r−1,k). The two differ in how a cell lies in
 *    the cloth: a brick cell is 2 ends wide and 1 pick tall, rows offset by one
 *    end; a lock cell is 1 end wide and 2 picks tall, columns offset by one pick.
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

  var LAYOUTS = ['grid', 'brick', 'lock'];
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
   * Run the automaton. opts: { rule (0–255), layout, cells, generations, start,
   * code, seed, edges: 'wrap' | 'off' | 'on' }.
   * Returns { rows: generations × cells (0/1), cycle: { start, period } | null }.
   * `cycle`: generations from `start` on repeat every `period` (detected within
   * the generations run; for brick/lock the period is even so the offset matches).
   */
  function run(opts) {
    var n = Math.max(3, Math.min(MAX_CELLS, opts.cells | 0));
    var G = Math.max(1, Math.min(MAX_GENERATIONS, opts.generations | 0));
    var rule = opts.rule & 255, staggered = opts.layout === 'brick' || opts.layout === 'lock';
    var edge = opts.edges === 'on' ? 1 : 0, wrap = opts.edges !== 'off' && opts.edges !== 'on';
    var at = function (row, k) {
      if (k >= 0 && k < n) return row[k];
      return wrap ? row[((k % n) + n) % n] : edge;
    };
    var blank = new Array(n).fill(0);
    var rows = [firstRow(n, opts.start, opts)];
    var seen = {}, cycle = null;
    var key = function (r) { return staggered ? (r % 2) + ':' + (r ? rows[r - 1].join('') : blank.join('')) + ':' + rows[r].join('') : rows[r].join(''); };
    seen[key(0)] = 0;
    for (var r = 1; r < G; r++) {
      var prev = rows[r - 1], prev2 = r >= 2 ? rows[r - 2] : blank, row = new Array(n);
      for (var k = 0; k < n; k++) {
        var L, C, R;
        if (!staggered) { L = at(prev, k - 1); C = prev[k]; R = at(prev, k + 1); }
        else if (r % 2) { L = prev[k]; C = prev2[k]; R = at(prev, k + 1); }
        else { L = at(prev, k - 1); C = prev2[k]; R = prev[k]; }
        row[k] = apply(rule, L, C, R);
      }
      rows.push(row);
      if (!cycle) {
        var kk = key(r);
        if (seen[kk] !== undefined) cycle = { start: seen[kk], period: r - seen[kk] };
        else seen[kk] = r;
      }
    }
    return { rows: rows, cycle: cycle, cells: n };
  }

  /**
   * Cells → a 0/1 matrix in cloth coordinates (1 = live), each cell `block`
   * threads per side of its footprint. grid: cell = block × block. brick: cell
   * = 2·block ends × block picks, odd rows shifted right by block ends (wrapping).
   * lock: cell = block ends × 2·block picks; column j belongs to the generations
   * of parity j mod 2 and is shifted down by block picks when odd.
   * `cyclic`: the rows are one repeat (lock: generation −1 is the last row, so the
   * matrix tiles); otherwise generation −1 is all off.
   */
  function toMatrix(rows, layout, block, cyclic) {
    var b = Math.max(1, block | 0), G = rows.length, n = G ? rows[0].length : 0, m = [], r, c;
    if (layout === 'brick') {
      var W = 2 * n * b;
      for (r = 0; r < G * b; r++) {
        var g = Math.floor(r / b), shift = (g % 2) * b, line = new Array(W);
        for (c = 0; c < W; c++) line[c] = rows[g][Math.floor((((c - shift) % W) + W) % W / (2 * b))];
        m.push(line);
      }
      return m;
    }
    if (layout === 'lock') {
      // Column j = 2k + p shows the generations of parity p, two picks tall each,
      // odd-parity columns shifted down by one cell.
      var H = G * b, Wl = 2 * n * b;
      for (r = 0; r < H; r++) m.push(new Array(Wl).fill(0));
      for (var j = 0; j < 2 * n; j++) {
        var p = j % 2, k = (j - p) / 2;
        for (r = 0; r < H; r++) {
          var half = Math.floor(r / b);          // which half-cell (generation index) this pick is in
          var gen = (half - p) % 2 === 0 ? half : half - 1;   // generation of parity p covering it
          var v = cyclic ? rows[((gen % G) + G) % G][k] : (gen >= 0 && gen < G ? rows[gen][k] : 0);
          for (c = 0; c < b; c++) m[r][j * b + c] = v;
        }
      }
      return m;
    }
    for (r = 0; r < G * b; r++) {
      var gr = rows[Math.floor(r / b)], ln = new Array(n * b);
      for (c = 0; c < n * b; c++) ln[c] = gr[Math.floor(c / b)];
      m.push(ln);
    }
    return m;
  }

  var api = { RULES: RULES, LAYOUTS: LAYOUTS, MAX_CELLS: MAX_CELLS, MAX_GENERATIONS: MAX_GENERATIONS,
    apply: apply, rng: rng, firstRow: firstRow, run: run, toMatrix: toMatrix };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeaveAutomaton = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
