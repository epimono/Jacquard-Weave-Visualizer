/*
 * jacquard.js — image → jacquard design conversion. Pure (no DOM): works on a
 * grayscale array that the app gets by drawing the image onto a canvas
 * already scaled to ends × picks.
 * Exposes `WeaveJacquard`.
 *
 * Matrices use the app convention: m[r][c] === 1 means warp on top.
 * The darkest tone gets the most warp on top, so with a dark warp and a
 * light weft the cloth reproduces the image; "invert" swaps this.
 */
(function (root) {
  'use strict';

  /** Build a twill/satin-like matrix: row r is `row0` rotated right by r·step. */
  function shifted(row0, step) {
    var n = row0.length, m = [];
    for (var r = 0; r < n; r++) {
      m.push(row0.map(function (_, c) { return row0[(((c - r * step) % n) + n) % n]; }));
    }
    return m;
  }

  /**
   * Structure library, darkest (most warp showing) first. `cover` is the share
   * of warp-up cells, used to order tones and suggest defaults.
   */
  var STRUCTURES = [
    { id: 'warp-satin5', name: '5-end satin (warp-faced)', m: shifted([0, 1, 1, 1, 1], 2) },
    { id: 'twill31', name: '3/1 twill', m: shifted([1, 1, 1, 0], 1) },
    { id: 'twill21', name: '2/1 twill', m: shifted([1, 1, 0], 1) },
    { id: 'twill22', name: '2/2 twill', m: shifted([1, 1, 0, 0], 1) },
    { id: 'plain', name: 'Plain weave', m: [[1, 0], [0, 1]] },
    { id: 'basket22', name: '2×2 basket', m: [[1, 1, 0, 0], [1, 1, 0, 0], [0, 0, 1, 1], [0, 0, 1, 1]] },
    { id: 'twill12', name: '1/2 twill', m: shifted([1, 0, 0], 1) },
    { id: 'twill13', name: '1/3 twill', m: shifted([1, 0, 0, 0], 1) },
    { id: 'weft-sateen5', name: '5-end sateen (weft-faced)', m: shifted([1, 0, 0, 0, 0], 2) }
  ];
  STRUCTURES.forEach(function (s) {
    var ones = 0, n = 0;
    s.m.forEach(function (row) { row.forEach(function (x) { ones += x; n++; }); });
    s.cover = ones / n;
  });

  function byId(id) {
    for (var i = 0; i < STRUCTURES.length; i++) if (STRUCTURES[i].id === id) return STRUCTURES[i];
    return null;
  }

  /** Suggested structures for k tones, darkest first. */
  var DEFAULTS = {
    2: ['warp-satin5', 'weft-sateen5'],
    3: ['warp-satin5', 'plain', 'weft-sateen5'],
    4: ['warp-satin5', 'twill31', 'twill13', 'weft-sateen5'],
    5: ['warp-satin5', 'twill31', 'plain', 'twill13', 'weft-sateen5']
  };

  /**
   * RGBA bytes (canvas ImageData.data) → luminance 0 (black) … 1 (white),
   * composited over white so transparent areas count as light.
   */
  function toGray(rgba, w, h) {
    var g = new Float64Array(w * h);
    for (var i = 0; i < w * h; i++) {
      var a = rgba[i * 4 + 3] / 255;
      var lum = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255;
      g[i] = lum * a + (1 - a);
    }
    return g;
  }

  /** Optional contrast stretch to the full 0…1 range, and inversion. */
  function adjust(gray, opts) {
    opts = opts || {};
    var lo = 1, hi = 0, i, out = new Float64Array(gray.length);
    for (i = 0; i < gray.length; i++) { lo = Math.min(lo, gray[i]); hi = Math.max(hi, gray[i]); }
    var span = hi - lo;
    for (i = 0; i < gray.length; i++) {
      var v = opts.stretch && span > 1e-9 ? (gray[i] - lo) / span : gray[i];
      out[i] = opts.invert ? 1 - v : v;
    }
    return out;
  }

  /** Quantise to k tones by equal luminance bands: 0 = darkest … k-1 = lightest. */
  function quantize(gray, k) {
    var t = new Uint8Array(gray.length);
    for (var i = 0; i < gray.length; i++) t[i] = Math.min(k - 1, Math.floor(gray[i] * k));
    return t;
  }

  /**
   * Structure mapping (true jacquard): cell (r, c) takes the weave of its tone,
   * sampled at the cloth's own coordinates so neighbouring regions line up.
   * structs: array of structure ids (or matrices) indexed by tone.
   */
  function structureMap(tones, w, h, structs) {
    var mats = structs.map(function (s) { return typeof s === 'string' ? byId(s).m : s; });
    var m = [];
    for (var r = 0; r < h; r++) {
      var row = new Array(w);
      for (var c = 0; c < w; c++) {
        var S = mats[tones[r * w + c]];
        row[c] = S[r % S.length][c % S[0].length];
      }
      m.push(row);
    }
    return m;
  }

  /** Plain threshold: darker than t → warp up. */
  function threshold(gray, w, h, t) {
    t = t === undefined ? 0.5 : t;
    var m = [];
    for (var r = 0; r < h; r++) {
      var row = new Array(w);
      for (var c = 0; c < w; c++) row[c] = gray[r * w + c] < t ? 1 : 0;
      m.push(row);
    }
    return m;
  }

  /** Floyd–Steinberg error diffusion: tone becomes density of warp-up cells. */
  function dither(gray, w, h) {
    var g = Float64Array.from(gray), m = [];
    for (var r = 0; r < h; r++) {
      var row = new Array(w);
      for (var c = 0; c < w; c++) {
        var i = r * w + c, old = g[i], v = old < 0.5 ? 0 : 1;
        row[c] = 1 - v;                        // dark (0) → warp up (1)
        var e = old - v;
        if (c + 1 < w) g[i + 1] += e * 7 / 16;
        if (r + 1 < h) {
          if (c > 0) g[i + w - 1] += e * 3 / 16;
          g[i + w] += e * 5 / 16;
          if (c + 1 < w) g[i + w + 1] += e / 16;
        }
      }
      m.push(row);
    }
    return m;
  }

  /** Picks that keep the image's aspect ratio for a given number of ends (square cells). */
  function picksFor(ends, imgW, imgH) {
    return Math.max(1, Math.round(ends * imgH / imgW));
  }

  /**
   * One-stop conversion.
   * opts: { method: 'structures'|'dither'|'threshold', tones, structures: [ids], stretch, invert }
   */
  function convert(gray, w, h, opts) {
    var g = adjust(gray, opts);
    if (opts.method === 'threshold') return threshold(g, w, h, 0.5);
    if (opts.method === 'dither') return dither(g, w, h);
    var k = opts.tones || 2;
    var structs = opts.structures && opts.structures.length >= k ? opts.structures.slice(0, k) : DEFAULTS[k];
    return structureMap(quantize(g, k), w, h, structs);
  }

  var api = {
    STRUCTURES: STRUCTURES, DEFAULTS: DEFAULTS, byId: byId,
    toGray: toGray, adjust: adjust, quantize: quantize,
    structureMap: structureMap, threshold: threshold, dither: dither,
    picksFor: picksFor, convert: convert
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeaveJacquard = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
