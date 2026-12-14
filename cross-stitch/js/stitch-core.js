/*
 * stitch-core.js — the cross-stitch chart model. Pure (no DOM). Exposes `StitchCore`.
 *
 * A chart is a grid of rows (row 0 at the top). Each cell is a colour index
 * 0…15 (letters A…P in the text form) or -1 for bare fabric (no stitch).
 *
 * Text form: one row per line (or rows separated by "/"). In a row, a letter A–P
 * is one stitch in that colour and "." (also "-" or "_") is bare fabric; a number
 * before a character repeats it ("3.2A3." = "...AA..."). Spaces inside a row are
 * ignored, so a row can be written in groups.
 */
(function (root) {
  'use strict';

  var LETTERS = 'ABCDEFGHIJKLMNOP';
  var MAX_COLORS = LETTERS.length;
  var MAX_SIZE = 400;   // stitches per side
  var EMPTY = -1;

  /** Chart symbols, one per colour (A…P), chosen to stay distinct when printed small. */
  var SYMBOLS = ['●', '■', '▲', '◆', '★', '✚', '✕', '○', '□', '△', '◇', '☆', '♥', '♣', '◐', '▼'];

  /** Starting thread colours (A…P): a general-purpose embroidery-floss range. */
  var DEFAULT_PALETTE = [
    { hex: '#c8202f', name: 'Christmas red' }, { hex: '#2f6b3a', name: 'Forest green' },
    { hex: '#f2c230', name: 'Sunflower' }, { hex: '#25467d', name: 'Navy' },
    { hex: '#e98aa6', name: 'Rose pink' }, { hex: '#6fa8d6', name: 'Sky blue' },
    { hex: '#e2772b', name: 'Tangerine' }, { hex: '#6d3f8c', name: 'Violet' },
    { hex: '#7b4a2a', name: 'Chestnut' }, { hex: '#9cc26a', name: 'Spring green' },
    { hex: '#1f1f22', name: 'Black' }, { hex: '#fbfaf5', name: 'Snow white' },
    { hex: '#8d8f94', name: 'Pewter' }, { hex: '#f3d9b5', name: 'Peach cream' },
    { hex: '#2a9d8f', name: 'Teal' }, { hex: '#b8860b', name: 'Old gold' }
  ];

  /** Aida and evenweave fabrics: `count` = stitches per inch. */
  var FABRICS = [
    { id: '11', count: 11, name: '11-count Aida' },
    { id: '14', count: 14, name: '14-count Aida' },
    { id: '16', count: 16, name: '16-count Aida' },
    { id: '18', count: 18, name: '18-count Aida' },
    { id: '28', count: 14, name: '28-count evenweave, over two' },
    { id: '32', count: 16, name: '32-count linen, over two' }
  ];

  // ------------------------------------------------------------ grids
  function makeGrid(w, h, v) {
    var g = [];
    for (var r = 0; r < h; r++) g.push(new Array(w).fill(v === undefined ? EMPTY : v));
    return g;
  }
  function width(g) { return g.length ? g[0].length : 0; }
  function clone(g) { return g.map(function (row) { return row.slice(); }); }
  function equal(a, b) {
    if (a.length !== b.length) return false;
    for (var r = 0; r < a.length; r++) {
      if (a[r].length !== b[r].length) return false;
      for (var c = 0; c < a[r].length; c++) if (a[r][c] !== b[r][c]) return false;
    }
    return true;
  }

  // ------------------------------------------------------------ text form
  function charToIndex(ch) {
    var i = LETTERS.indexOf(ch.toUpperCase());
    return i;
  }

  /**
   * Text → { grid, width, height, maxIndex, warnings[] }. Rows shorter than the
   * widest are padded with bare fabric on the right.
   */
  function parseChart(text) {
    var warnings = [], bad = {};
    var lines = String(text || '').replace(/\r/g, '').split(/\n|\//);
    // Drop blank lines at the start and end, keep blank lines inside as empty rows.
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    var rows = [], maxIndex = -1;
    lines.forEach(function (line) {
      var row = [], s = line.replace(/\s+/g, ''), i = 0;
      while (i < s.length) {
        var m = /^(\d*)(.)/.exec(s.slice(i));
        i += m[0].length;
        var n = m[1] ? Math.min(MAX_SIZE, parseInt(m[1], 10)) : 1, ch = m[2], v;
        if (ch === '.' || ch === '-' || ch === '_') v = EMPTY;
        else {
          v = charToIndex(ch);
          if (v < 0) { bad[ch] = true; v = EMPTY; }
        }
        if (v > maxIndex) maxIndex = v;
        for (var k = 0; k < n && row.length < MAX_SIZE; k++) row.push(v);
      }
      rows.push(row);
    });
    if (rows.length > MAX_SIZE) { warnings.push('Only the first ' + MAX_SIZE + ' rows are used.'); rows.length = MAX_SIZE; }
    var w = rows.reduce(function (a, r) { return Math.max(a, r.length); }, 0);
    if (!rows.length || !w) { rows = [[EMPTY]]; w = 1; }
    rows.forEach(function (r) { while (r.length < w) r.push(EMPTY); });
    var badList = Object.keys(bad);
    if (badList.length) warnings.push('Not a colour letter (A–P), left as bare fabric: ' + badList.map(function (c) { return '"' + c + '"'; }).join(', ') + '.');
    return { grid: rows, width: w, height: rows.length, maxIndex: maxIndex, warnings: warnings };
  }

  function cellChar(v) { return v < 0 ? '.' : LETTERS[v]; }

  /** Grid → text, one row per line, one character per stitch. */
  function chartToText(g) {
    return g.map(function (row) { return row.map(cellChar).join(''); }).join('\n');
  }

  /** Grid → compact run-length text ("3.2A3./…"), used in links and files. */
  function chartToRLE(g) {
    return g.map(function (row) {
      var out = '', i = 0;
      while (i < row.length) {
        var j = i;
        while (j < row.length && row[j] === row[i]) j++;
        var n = j - i, ch = cellChar(row[i]);
        out += n > 2 ? n + ch : ch.repeat(n);
        i = j;
      }
      return out;
    }).join('/');
  }

  // ------------------------------------------------------------ edits
  /** New size, anchored at the top left; new cells are bare fabric. */
  function resize(g, w, h) {
    w = Math.max(1, Math.min(MAX_SIZE, w | 0)); h = Math.max(1, Math.min(MAX_SIZE, h | 0));
    var out = makeGrid(w, h);
    for (var r = 0; r < Math.min(h, g.length); r++)
      for (var c = 0; c < Math.min(w, g[r].length); c++) out[r][c] = g[r][c];
    return out;
  }
  /** Add `n` cells of bare fabric on every side (negative n trims). */
  function margin(g, n) {
    var w = width(g), h = g.length, out = makeGrid(Math.max(1, w + 2 * n), Math.max(1, h + 2 * n));
    for (var r = 0; r < out.length; r++) for (var c = 0; c < out[0].length; c++) {
      var sr = r - n, sc = c - n;
      if (sr >= 0 && sr < h && sc >= 0 && sc < w) out[r][c] = g[sr][sc];
    }
    return out;
  }
  /** Trim rows and columns of bare fabric from the edges (keeps at least 1 × 1). */
  function trim(g) {
    var h = g.length, w = width(g), top = h, bottom = -1, left = w, right = -1;
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) if (g[r][c] !== EMPTY) {
      if (r < top) top = r; if (r > bottom) bottom = r; if (c < left) left = c; if (c > right) right = c;
    }
    if (bottom < 0) return [[EMPTY]];
    return g.slice(top, bottom + 1).map(function (row) { return row.slice(left, right + 1); });
  }
  function flipH(g) { return g.map(function (row) { return row.slice().reverse(); }); }
  function flipV(g) { return clone(g).reverse(); }
  /** Quarter turn clockwise. */
  function rotate(g) {
    var h = g.length, w = width(g), out = makeGrid(h, w);
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) out[c][h - 1 - r] = g[r][c];
    return out;
  }
  /** Flood fill (4-connected) from (r, c) with value v. Returns a new grid. */
  function fill(g, r, c, v) {
    var out = clone(g), h = g.length, w = width(g), from = g[r][c];
    if (from === v) return out;
    var stack = [[r, c]];
    while (stack.length) {
      var p = stack.pop(), y = p[0], x = p[1];
      if (y < 0 || y >= h || x < 0 || x >= w || out[y][x] !== from) continue;
      out[y][x] = v;
      stack.push([y + 1, x], [y - 1, x], [y, x + 1], [y, x - 1]);
    }
    return out;
  }
  /** The cells a click at (r, c) paints under a mirror mode: 'none', 'h' (left–right), 'v' (top–bottom), 'both'. */
  function mirrorCells(g, r, c, mode) {
    var h = g.length, w = width(g), cells = [[r, c]];
    if (mode === 'h' || mode === 'both') cells.push([r, w - 1 - c]);
    if (mode === 'v' || mode === 'both') cells.push([h - 1 - r, c]);
    if (mode === 'both') cells.push([h - 1 - r, w - 1 - c]);
    return cells;
  }
  /**
   * Remove colour `k`: its stitches become bare fabric and the letters after it
   * move down one. Returns a new grid.
   */
  function removeColor(g, k) {
    return g.map(function (row) { return row.map(function (v) { return v === k ? EMPTY : v > k ? v - 1 : v; }); });
  }
  /** Replace colour a with b everywhere (b may be EMPTY). */
  function replaceColor(g, a, b) {
    return g.map(function (row) { return row.map(function (v) { return v === a ? b : v; }); });
  }
  /**
   * Isolated stitches ("confetti"): a stitch whose four neighbours all differ
   * from it takes the commonest colour of its eight neighbours. One pass.
   */
  function cleanup(g) {
    var h = g.length, w = width(g), out = clone(g), changed = 0;
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
      var v = g[r][c], same = false, tally = {};
      for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        var y = r + dr, x = c + dc;
        if (y < 0 || y >= h || x < 0 || x >= w) continue;
        var u = g[y][x];
        if (u === v && (!dr || !dc)) same = true;
        tally[u] = (tally[u] || 0) + 1;
      }
      if (same) continue;
      var best = v, bn = 0;
      Object.keys(tally).forEach(function (k) { if (tally[k] > bn) { bn = tally[k]; best = +k; } });
      if (best !== v) { out[r][c] = best; changed++; }
    }
    return { grid: out, changed: changed };
  }

  // ------------------------------------------------------------ counts and sizes
  function counts(g, n) {
    var out = new Array(Math.max(n || 0, MAX_COLORS)).fill(0);
    g.forEach(function (row) { row.forEach(function (v) { if (v >= 0) out[v]++; }); });
    return out;
  }
  function maxIndex(g) {
    var m = -1;
    g.forEach(function (row) { row.forEach(function (v) { if (v > m) m = v; }); });
    return m;
  }
  /** Finished size of w × h stitches at `count` stitches per inch. */
  function finishedSize(w, h, count) {
    var wi = w / count, hi = h / count;
    return { inW: wi, inH: hi, cmW: wi * 2.54, cmH: hi * 2.54 };
  }
  /**
   * Thread estimate for `stitches` full crosses. Each cross uses about two
   * diagonals on the front and two sides of the square on the back, per strand
   * worked; 20 % is added for starting, ending and travelling. A skein is 8 m of
   * six strands, so it gives 6 / strands working lengths of 8 m.
   */
  function flossEstimate(stitches, count, strands) {
    var s = 2.54 / count;                                   // cm per stitch
    var perStitch = (2 * Math.SQRT2 + 2) * s * 1.2;          // cm of the strand bundle
    var cm = stitches * perStitch;
    var skeinCm = 800 * Math.floor(6 / Math.max(1, strands));
    return { metres: cm / 100, skeins: stitches ? cm / skeinCm : 0 };
  }

  // ------------------------------------------------------------ colour
  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return [0, 0, 0];
    var n = parseInt(m[1], 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(function (v) {
      var x = Math.max(0, Math.min(255, Math.round(v)));
      return (x < 16 ? '0' : '') + x.toString(16);
    }).join('');
  }
  /** Mix colour a toward b by t (0…1). */
  function mix(a, b, t) {
    var x = hexToRgb(a), y = hexToRgb(b);
    return rgbToHex([0, 1, 2].map(function (i) { return x[i] + (y[i] - x[i]) * t; }));
  }
  function luminance(hex) {
    var c = hexToRgb(hex).map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  /** sRGB (0–255) → CIE Lab (D65). */
  function rgbToLab(r, g, b) {
    var f = function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    var R = f(r), G = f(g), B = f(b);
    var X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
    var Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    var Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
    var h = function (t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; };
    var fx = h(X), fy = h(Y), fz = h(Z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  function dist2(a, b) { var d0 = a[0] - b[0], d1 = a[1] - b[1], d2 = a[2] - b[2]; return d0 * d0 + d1 * d1 + d2 * d2; }

  /** Small seeded PRNG (mulberry32). */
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

  // ------------------------------------------------------------ image → chart
  /**
   * Picture → chart. `data` is RGBA (w × h pixels, one per stitch).
   * opts: { colors (2–16), dither (Floyd–Steinberg in Lab), background
   * ('keep' | 'fabric': the colour commonest along the border, where it touches
   * the border, becomes bare fabric), cleanup (remove isolated stitches), seed }.
   * Pixels with alpha < 128 are bare fabric.
   * Colours are found by k-means (k-means++ start) in Lab and listed commonest
   * first. Returns { grid, palette: [hex…] }.
   */
  function quantize(data, w, h, opts) {
    opts = opts || {};
    var k = Math.max(1, Math.min(MAX_COLORS, opts.colors | 0 || 8));
    var n = w * h, lab = new Array(n), rgb = new Array(n), opaque = [];
    for (var i = 0; i < n; i++) {
      var a = data[4 * i + 3];
      rgb[i] = [data[4 * i], data[4 * i + 1], data[4 * i + 2]];
      lab[i] = rgbToLab(rgb[i][0], rgb[i][1], rgb[i][2]);
      if (a >= 128) opaque.push(i);
    }
    var grid = makeGrid(w, h);
    if (!opaque.length) return { grid: grid, palette: [] };
    var rand = rng(opts.seed || 7);
    // k-means++ start.
    var cents = [lab[opaque[Math.floor(rand() * opaque.length)]].slice()];
    var d = opaque.map(function (p) { return dist2(lab[p], cents[0]); });
    while (cents.length < k) {
      var sum = d.reduce(function (s, x) { return s + x; }, 0);
      if (sum <= 0) break;
      var t = rand() * sum, j = 0;
      while (j < d.length - 1 && (t -= d[j]) > 0) j++;
      cents.push(lab[opaque[j]].slice());
      for (var q = 0; q < opaque.length; q++) d[q] = Math.min(d[q], dist2(lab[opaque[q]], cents[cents.length - 1]));
    }
    k = cents.length;
    var assign = new Array(n).fill(-1);
    var nearest = function (v) {
      var best = 0, bd = Infinity;
      for (var c = 0; c < cents.length; c++) { var dd = dist2(v, cents[c]); if (dd < bd) { bd = dd; best = c; } }
      return best;
    };
    for (var it = 0; it < 16; it++) {
      var sums = cents.map(function () { return [0, 0, 0, 0]; }), moved = 0;
      opaque.forEach(function (p) {
        var c = nearest(lab[p]);
        if (c !== assign[p]) { moved++; assign[p] = c; }
        var s = sums[c]; s[0] += lab[p][0]; s[1] += lab[p][1]; s[2] += lab[p][2]; s[3]++;
      });
      sums.forEach(function (s, c) { if (s[3]) cents[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
      if (!moved) break;
    }
    // Thread colour of each cluster: mean sRGB of its pixels.
    var rs = cents.map(function () { return [0, 0, 0, 0]; });
    opaque.forEach(function (p) { var s = rs[assign[p]]; s[0] += rgb[p][0]; s[1] += rgb[p][1]; s[2] += rgb[p][2]; s[3]++; });
    // Dither: diffuse the Lab error of the clusters' centres.
    if (opts.dither) {
      var buf = lab.map(function (v) { return v.slice(); });
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
        var p = y * w + x;
        if (data[4 * p + 3] < 128) continue;
        var c2 = nearest(buf[p]);
        assign[p] = c2;
        var e = [buf[p][0] - cents[c2][0], buf[p][1] - cents[c2][1], buf[p][2] - cents[c2][2]];
        var push = function (xx, yy, f) {
          if (xx < 0 || xx >= w || yy >= h) return;
          var b = buf[yy * w + xx];
          b[0] += e[0] * f; b[1] += e[1] * f; b[2] += e[2] * f;
        };
        push(x + 1, y, 7 / 16); push(x - 1, y + 1, 3 / 16); push(x, y + 1, 5 / 16); push(x + 1, y + 1, 1 / 16);
      }
    }
    for (var p2 = 0; p2 < n; p2++) if (assign[p2] >= 0 && data[4 * p2 + 3] >= 128) grid[Math.floor(p2 / w)][p2 % w] = assign[p2];
    if (opts.background === 'fabric') {
      var border = {};
      for (var x2 = 0; x2 < w; x2++) [grid[0][x2], grid[h - 1][x2]].forEach(function (v) { if (v >= 0) border[v] = (border[v] || 0) + 1; });
      for (var y2 = 0; y2 < h; y2++) [grid[y2][0], grid[y2][w - 1]].forEach(function (v) { if (v >= 0) border[v] = (border[v] || 0) + 1; });
      var bg = -1, bn = 0;
      Object.keys(border).forEach(function (v) { if (border[v] > bn) { bn = border[v]; bg = +v; } });
      if (bg >= 0) {
        for (var x3 = 0; x3 < w; x3++) { if (grid[0][x3] === bg) grid = fill(grid, 0, x3, EMPTY); if (grid[h - 1][x3] === bg) grid = fill(grid, h - 1, x3, EMPTY); }
        for (var y3 = 0; y3 < h; y3++) { if (grid[y3][0] === bg) grid = fill(grid, y3, 0, EMPTY); if (grid[y3][w - 1] === bg) grid = fill(grid, y3, w - 1, EMPTY); }
      }
    }
    if (opts.cleanup) grid = cleanup(grid).grid;
    // Commonest colour first; drop clusters with no stitches left.
    var cnt = counts(grid, k).slice(0, k);
    var order = cnt.map(function (c, i) { return i; }).filter(function (i) { return cnt[i] > 0; })
      .sort(function (a, b) { return cnt[b] - cnt[a] || a - b; });
    var remap = new Array(k).fill(EMPTY);
    order.forEach(function (c, i) { remap[c] = i; });
    grid = grid.map(function (row) { return row.map(function (v) { return v < 0 ? v : remap[v]; }); });
    var palette = order.map(function (c) { var s = rs[c]; return s[3] ? rgbToHex([s[0] / s[3], s[1] / s[3], s[2] / s[3]]) : '#808080'; });
    return { grid: grid, palette: palette };
  }

  /** 0/1 rows (cellular automaton, OEIS) → chart: 1 → colour `on`, 0 → colour `off` (EMPTY for bare fabric). */
  function fromBits(rows, on, off, block) {
    var b = Math.max(1, block | 0 || 1), out = [];
    rows.forEach(function (row) {
      var line = [];
      row.forEach(function (bit) { for (var i = 0; i < b; i++) line.push(bit ? on : off); });
      for (var i = 0; i < b; i++) out.push(line.slice());
    });
    return out.length ? out : [[EMPTY]];
  }

  var api = {
    LETTERS: LETTERS, SYMBOLS: SYMBOLS, MAX_COLORS: MAX_COLORS, MAX_SIZE: MAX_SIZE, EMPTY: EMPTY,
    DEFAULT_PALETTE: DEFAULT_PALETTE, FABRICS: FABRICS,
    makeGrid: makeGrid, width: width, clone: clone, equal: equal,
    parseChart: parseChart, chartToText: chartToText, chartToRLE: chartToRLE,
    resize: resize, margin: margin, trim: trim, flipH: flipH, flipV: flipV, rotate: rotate,
    fill: fill, mirrorCells: mirrorCells, removeColor: removeColor, replaceColor: replaceColor, cleanup: cleanup,
    counts: counts, maxIndex: maxIndex, finishedSize: finishedSize, flossEstimate: flossEstimate,
    hexToRgb: hexToRgb, rgbToHex: rgbToHex, mix: mix, luminance: luminance, rgbToLab: rgbToLab, rng: rng,
    quantize: quantize, fromBits: fromBits
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StitchCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
