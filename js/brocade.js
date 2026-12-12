/*
 * brocade.js — supplementary-weft (brocade) model. Pure (no DOM).
 * Exposes `WeaveBrocade`.
 *
 * Model: the ground cloth (the user's codes) plus one pattern pick after every
 * `ratio` ground picks. A pattern pick is described per warp end by a state:
 *   FACE  (1) pattern weft on the face, over the warp      — inside the motif
 *   BIND  (2) pattern weft under this warp end (tie-down)  — inside the motif
 *   BACK  (3) pattern weft on the back, hidden             — outside, continuous mode
 *   NONE  (0) no pattern weft here                          — outside, discontinuous mode
 * Tie-downs: inside the motif, end c is a binding end on pattern pick p when
 * (c − p·step) mod tie = 0, so binding points step sideways from pick to pick.
 * The motif is tiled over the cloth in ground coordinates (row = ground pick the
 * pattern pick follows, column = end).
 */
(function (root) {
  'use strict';

  var NONE = 0, FACE = 1, BIND = 2, BACK = 3;
  var MAX_ENDS = 256, MAX_PICKS = 1024;

  function gcd(a, b) { while (b) { var t = a % b; a = b; b = t; } return a; }
  function lcm(a, b) { return a / gcd(a, b) * b; }

  /** Pattern picks needed for the tie-down layout to repeat. */
  function tiePeriod(tie, step) { return tie / gcd(tie, ((step % tie) + tie) % tie || tie); }

  /**
   * Build the brocade unit.
   * ground: H×W 0/1 matrix; motif: Hm×Wm 0/1 matrix (1 = pattern weft on the face).
   * opts: { ratio (ground picks per pattern pick, ≥ 1), tie (≥ 2), step, mode: 'continuous'|'discontinuous' }
   * Returns { matrix: ground tiled to the unit, rows: per unit row null | Uint8Array(unitW) of states,
   *           unitW, unitH, error } — error (string) when the unit would be too large.
   */
  function build(ground, motif, opts) {
    var H = ground.length, W = H ? ground[0].length : 0;
    var Hm = motif.length, Wm = Hm ? motif[0].length : 0;
    var ratio = Math.max(1, opts.ratio | 0), tie = Math.max(2, opts.tie | 0), step = opts.step | 0;
    var cont = opts.mode !== 'discontinuous';
    if (!H || !W || !Hm || !Wm) return { matrix: ground, rows: [], unitW: W, unitH: H, error: 'empty' };
    var unitW = lcm(lcm(W, Wm), tie);
    var unitH = lcm(lcm(H, Hm), ratio * tiePeriod(tie, step));
    if (unitW > MAX_ENDS || unitH > MAX_PICKS) {
      return { matrix: ground, rows: [], unitW: unitW, unitH: unitH,
        error: 'The brocade repeat would be ' + unitW + ' ends × ' + unitH + ' picks (limit ' + MAX_ENDS + ' × ' +
          MAX_PICKS + '). Make the ground, motif and tie-down sizes share factors.' };
    }
    var matrix = [], rows = [];
    for (var r = 0; r < unitH; r++) {
      var g = ground[r % H], row = new Array(unitW);
      for (var c = 0; c < unitW; c++) row[c] = g[c % W];
      matrix.push(row);
      if ((r + 1) % ratio !== 0) { rows.push(null); continue; }
      var p = (r + 1) / ratio - 1, m = motif[r % Hm], s = new Uint8Array(unitW);
      for (c = 0; c < unitW; c++) {
        if (m[c % Wm]) s[c] = (((c - p * step) % tie) + tie) % tie === 0 ? BIND : FACE;
        else s[c] = cont ? BACK : NONE;
      }
      rows.push(s);
    }
    return { matrix: matrix, rows: rows, unitW: unitW, unitH: unitH, error: '' };
  }

  /** Longest cyclic run of `state` in a row (Infinity if the whole row is that state; 0 if none). */
  function longestRun(row, state) {
    var n = row.length, best = 0, all = true, i;
    for (i = 0; i < n; i++) if (row[i] !== state) { all = false; break; }
    if (all) return n ? Infinity : 0;
    var start = i;                       // a cell that is not `state`: runs cannot wrap past it
    var run = 0;
    for (var k = 1; k <= n; k++) {
      if (row[(start + k) % n] === state) { run++; if (run > best) best = run; } else run = 0;
    }
    return best;
  }

  /** Runs of pattern weft (non-NONE cells) in a row, cyclic: bobbins needed in discontinuous weaving. */
  function segments(row) {
    var n = row.length, count = 0;
    for (var c = 0; c < n; c++) {
      if (row[c] !== NONE && row[(c + n - 1) % n] === NONE) count++;
    }
    if (!count && n && row[0] !== NONE) count = 1;   // whole row is pattern weft
    return count;
  }

  /**
   * Figures for the analysis panel.
   * Returns { picks (pattern picks per unit), coverage (share of FACE cells),
   *   maxFace (longest face float), maxBack (longest back float; Infinity when a pattern
   *   pick has no motif at all in continuous mode), emptyPicks, maxSegments }.
   */
  function analyze(rows) {
    var picks = 0, face = 0, cells = 0, maxFace = 0, maxBack = 0, empty = 0, maxSeg = 0;
    rows.forEach(function (row) {
      if (!row) return;
      picks++;
      var hasMotif = false;
      for (var c = 0; c < row.length; c++) {
        cells++;
        if (row[c] === FACE) face++;
        if (row[c] === FACE || row[c] === BIND) hasMotif = true;
      }
      if (!hasMotif) empty++;
      maxFace = Math.max(maxFace, longestRun(row, FACE));
      maxBack = Math.max(maxBack, longestRun(row, BACK));
      maxSeg = Math.max(maxSeg, segments(row));
    });
    return { picks: picks, coverage: cells ? face / cells : 0, maxFace: maxFace, maxBack: maxBack,
      emptyPicks: empty, maxSegments: maxSeg };
  }

  /**
   * The cloth seen from the back: columns mirrored, ground complemented, and the
   * pattern weft visible where it was hidden (BACK, BIND) and hidden where it was on
   * the face (FACE → behind the ground, drawn like BACK).
   */
  function backView(matrix, rows) {
    var flip = { 0: NONE, 1: BACK, 2: FACE, 3: FACE };
    return {
      matrix: matrix.map(function (row) { return row.slice().reverse().map(function (x) { return 1 - x; }); }),
      rows: rows.map(function (row) {
        if (!row) return null;
        var out = new Uint8Array(row.length);
        for (var c = 0; c < row.length; c++) out[c] = flip[row[row.length - 1 - c]];
        return out;
      })
    };
  }

  /** Built-in motifs, as binary codes (1 = pattern weft on the face). */
  var MOTIFS = {
    diamond: ['0000000000000000', '0000000110000000', '0000001111000000', '0000011111100000',
      '0000111111110000', '0001111001111000', '0011110000111100', '0111100000011110',
      '0111100000011110', '0011110000111100', '0001111001111000', '0000111111110000',
      '0000011111100000', '0000001111000000', '0000000110000000', '0000000000000000'],
    dots: ['00000000', '00111000', '01111100', '01111100', '01111100', '00111000', '00000000', '00000000'],
    stripe: ['11111111', '11111111', '11111111', '00000000', '00000000', '00000000', '00000000', '00000000']
  };

  var api = { build: build, analyze: analyze, backView: backView, longestRun: longestRun, segments: segments,
    tiePeriod: tiePeriod, MOTIFS: MOTIFS, NONE: NONE, FACE: FACE, BIND: BIND, BACK: BACK,
    MAX_ENDS: MAX_ENDS, MAX_PICKS: MAX_PICKS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeaveBrocade = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
