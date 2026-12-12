/*
 * render.js — builds standalone SVG strings from a weave matrix.
 * No DOM access, so the same strings are shown on screen and exported.
 * Exposes `WeaveRender`.
 */
(function (root) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /**
   * Rect elements for warp-up cells, merging horizontal runs of the same warp
   * colour per row so a W×H unit costs at most ~W·H/2 elements instead of W·H.
   * `warp` is a colour scheme (see colorScheme): end c has colour warp.colorOf(c).
   */
  function warpRuns(matrix, cell, x0, y0, warp) {
    var out = [];
    matrix.forEach(function (row, r) {
      var c = 0, W = row.length;
      while (c < W) {
        if (row[c] !== 1) { c++; continue; }
        var start = c, col = warp.colorOf(c);
        while (c < W && row[c] === 1 && warp.colorOf(c) === col) c++;
        out.push('<rect x="' + (x0 + start * cell) + '" y="' + (y0 + r * cell) +
          '" width="' + ((c - start) * cell) + '" height="' + cell + '" fill="' + col + '"/>');
      }
    });
    return out.join('');
  }

  function gridPath(W, H, cell, x0, y0, every) {
    every = every || 1;
    var d = [];
    for (var c = 0; c <= W; c += every) d.push('M' + (x0 + c * cell) + ' ' + y0 + 'v' + (H * cell));
    for (var r = 0; r <= H; r += every) d.push('M' + x0 + ' ' + (y0 + r * cell) + 'h' + (W * cell));
    return d.join('');
  }

  // ------------------------------------------------------------- colour

  function hexToRgb(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h.replace(/./g, '$&$&');
    var n = parseInt(h, 16);
    if (isNaN(n) || h.length !== 6) return [128, 128, 128];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(function (v) {
      v = Math.max(0, Math.min(255, Math.round(v)));
      return (v < 16 ? '0' : '') + v.toString(16);
    }).join('');
  }
  /** Linear mix: t = 0 → a, t = 1 → b. */
  function mix(a, b, t) {
    var A = hexToRgb(a), B = hexToRgb(b);
    return rgbToHex([0, 1, 2].map(function (i) { return A[i] + (B[i] - A[i]) * t; }));
  }
  function darken(c, t) { return mix(c, '#000000', t); }
  function lighten(c, t) { return mix(c, '#ffffff', t); }
  function normHex(c) { return rgbToHex(hexToRgb(c)); }

  function gcd(a, b) { while (b) { var t = a % b; a = b; b = t; } return a; }

  /** Largest repeat tile (in picks, and in ends) we build before falling back to the weave unit. */
  var MAX_TILE_ROWS = 2048;

  /**
   * A cyclic per-thread colour list. Thread i uses list[i % length].
   * Returns { palette: distinct colours, index, len, colorOf(i), idxOf(i) }.
   */
  function colorScheme(list, fallback) {
    list = (list && list.length ? list : [fallback]).map(normHex);
    var palette = [], index = list.map(function (c) {
      var i = palette.indexOf(c);
      if (i < 0) { palette.push(c); i = palette.length - 1; }
      return i;
    });
    return { palette: palette, index: index, len: list.length, colorOf: function (r) { return palette[index[r % list.length]]; },
      idxOf: function (r) { return index[r % list.length]; } };
  }

  function weftScheme(opts) { return colorScheme(opts.weftColors, opts.weftColor); }
  function warpScheme(opts) { return colorScheme(opts.warpColors, opts.warpColor); }

  /** Threads in one repeat tile along an axis: lcm(unit size, colour-order length), capped. */
  function tileRows(H, len) {
    var t = H / gcd(H, len) * len;
    return t <= MAX_TILE_ROWS ? t : H;
  }

  /** One rect (widthPx wide) per run of consecutive picks with the same weft colour. */
  function weftBands(H, widthPx, cell, x0, y0, scheme) {
    var out = [], r = 0;
    while (r < H) {
      var start = r, col = scheme.colorOf(r);
      while (r < H && scheme.colorOf(r) === col) r++;
      out.push('<rect x="' + x0 + '" y="' + (y0 + start * cell) + '" width="' + widthPx +
        '" height="' + ((r - start) * cell) + '" fill="' + col + '"/>');
    }
    return out.join('');
  }

  // ------------------------------------------------------- woven vinyl

  /**
   * Cross-section shading of a coated (vinyl) yarn: dark rolled edges, a
   * narrow specular highlight off-centre, base colour in between.
   * `under` darkens everything for yarn passing beneath the other system.
   */
  function yarnStops(color, under) {
    var d = under ? 0.38 : 0;
    var stops = [
      [0, darken(color, 0.55 + d * 0.3)],
      [0.16, darken(color, 0.12 + d)],
      [0.34, lighten(darken(color, d), 0.38 - d * 0.6)],
      [0.46, darken(color, d * 0.9)],
      [0.82, darken(color, 0.18 + d)],
      [1, darken(color, 0.6 + d * 0.3)]
    ];
    return stops.map(function (s) {
      return '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"/>';
    }).join('');
  }

  /**
   * Cross-section shading of a silk thread: no rolled vinyl edge, a broad soft
   * lustre band, gentle fall-off. `under` dims it for yarn passing beneath.
   */
  function silkStops(color, under) {
    var d = under ? 0.3 : 0;
    var stops = [
      [0, darken(color, 0.32 + d * 0.4)],
      [0.22, darken(color, 0.06 + d)],
      [0.45, lighten(darken(color, d), 0.26 - d * 0.5)],
      [0.62, lighten(darken(color, d), 0.12 - d * 0.3)],
      [0.86, darken(color, 0.1 + d)],
      [1, darken(color, 0.34 + d * 0.4)]
    ];
    return stops.map(function (s) {
      return '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"/>';
    }).join('');
  }

  /**
   * <defs> content for the woven styles. ids is the object from wovenIds().
   * silk: silk thread shading, softer float-end dips and a diagonal sheen instead of grain.
   */
  function wovenDefs(ids, warp, scheme, brocadeColor, silk, sheenSize) {
    var g = [];
    var yarnStops_ = silk ? silkStops : yarnStops;
    if (brocadeColor) {
      // Pattern weft: same yarn model, a little brighter so it reads as a raised, glossy float.
      var bc = normHex(brocadeColor);
      g.push('<linearGradient id="' + ids.broc + '" x1="0" y1="0" x2="0" y2="1">' + yarnStops_(lighten(bc, silk ? 0.1 : 0.06), false) + '</linearGradient>');
      g.push('<linearGradient id="' + ids.brocU + '" x1="0" y1="0" x2="0" y2="1">' + yarnStops_(bc, true) + '</linearGradient>');
      g.push('<linearGradient id="' + ids.brocShade + '" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.35"/></linearGradient>');
    }
    // Vertical yarns (warp) are shaded across x; horizontal (weft) across y.
    warp.palette.forEach(function (col, i) {
      g.push('<linearGradient id="' + ids.warp[i] + '" x1="0" y1="0" x2="1" y2="0">' + yarnStops_(col, false) + '</linearGradient>');
      g.push('<linearGradient id="' + ids.warpU[i] + '" x1="0" y1="0" x2="1" y2="0">' + yarnStops_(col, true) + '</linearGradient>');
    });
    scheme.palette.forEach(function (col, i) {
      g.push('<linearGradient id="' + ids.weft[i] + '" x1="0" y1="0" x2="0" y2="1">' + yarnStops_(col, false) + '</linearGradient>');
      g.push('<linearGradient id="' + ids.weftU[i] + '" x1="0" y1="0" x2="0" y2="1">' + yarnStops_(col, true) + '</linearGradient>');
    });
    if (silk) {
      // Silk shimmer: broad diagonal bands of light and shade, reflected so they repeat smoothly.
      var S = Math.max(80, sheenSize || 240);
      g.push('<linearGradient id="' + ids.sheen + '" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="' + S + '" y2="' +
        Math.round(S * 0.55) + '" spreadMethod="reflect">' +
        '<stop offset="0" stop-color="#fff" stop-opacity="0.16"/><stop offset="0.45" stop-color="#fff" stop-opacity="0"/>' +
        '<stop offset="1" stop-color="#000" stop-opacity="0.12"/></linearGradient>');
    }
    // Float-end "dip" shadows: the yarn bends under the crossing thread.
    var dip = '<stop offset="0" stop-color="#000" stop-opacity="' + (silk ? 0.32 : 0.55) + '"/><stop offset="1" stop-color="#000" stop-opacity="0"/>';
    g.push('<linearGradient id="' + ids.capT + '" x1="0" y1="0" x2="0" y2="1">' + dip + '</linearGradient>');
    g.push('<linearGradient id="' + ids.capB + '" x1="0" y1="1" x2="0" y2="0">' + dip + '</linearGradient>');
    g.push('<linearGradient id="' + ids.capL + '" x1="0" y1="0" x2="1" y2="0">' + dip + '</linearGradient>');
    g.push('<linearGradient id="' + ids.capR + '" x1="1" y1="0" x2="0" y2="0">' + dip + '</linearGradient>');
    // Fine surface grain of extruded/coated yarn.
    g.push('<filter id="' + ids.grain + '" x="0" y="0" width="100%" height="100%">' +
      '<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7"/>' +
      '<feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.16 0"/>' +
      '<feComposite in2="SourceGraphic" operator="in"/></filter>');
    return g.join('');
  }

  function wovenIds(nWarp, nWeft) {
    var s = Math.random().toString(36).slice(2, 8);
    var ids = { warp: [], warpU: [], weft: [], weftU: [] };
    ['capT', 'capB', 'capL', 'capR', 'grain', 'broc', 'brocU', 'brocShade', 'sheen'].forEach(function (k) {
      ids[k] = 'wv-' + k + '-' + s;
    });
    var i;
    for (i = 0; i < nWarp; i++) {
      ids.warp.push('wv-warp-' + s + '-' + i);
      ids.warpU.push('wv-warpU-' + s + '-' + i);
    }
    for (i = 0; i < nWeft; i++) {
      ids.weft.push('wv-weft-' + s + '-' + i);
      ids.weftU.push('wv-weftU-' + s + '-' + i);
    }
    return ids;
  }

  /**
   * Woven-vinyl drawing of one unit at (x0, y0). Layer order gives correct
   * occlusion everywhere:
   *   1. gap (shadow between yarns)
   *   2. every warp end, full length, shaded as "under"
   *   3. every weft pick, full width, shaded as "over"
   *   4. for each warp-up cell: the weft re-shaded as "under" in that cell,
   *      then the warp segment over it
   *   5. dips at float ends, found cyclically so tiles join without seams.
   * opts: { cell, cover (yarn width / cell, 0.4–1) }; colours from the `warp` and `scheme` (weft) schemes.
   */
  function wovenCells(matrix, x0, y0, opts, ids, warp, scheme) {
    var H = matrix.length, W = H ? matrix[0].length : 0;
    var cell = opts.cell;
    var cover = Math.max(0.4, Math.min(1, opts.cover || 0.86));
    var yw = cell * cover, inset = (cell - yw) / 2, cap = cell * 0.32;
    var gap = darken(mix(warp.palette[0], scheme.palette[0], 0.5), 0.78);
    var p = [];
    function rect(x, y, w, h, fill) {
      p.push('<rect x="' + +(x).toFixed(2) + '" y="' + +(y).toFixed(2) + '" width="' + +(w).toFixed(2) +
        '" height="' + +(h).toFixed(2) + '" fill="' + fill + '"/>');
    }
    var url = function (id) { return 'url(#' + id + ')'; };

    rect(x0, y0, W * cell, H * cell, gap);
    for (var c = 0; c < W; c++) rect(x0 + c * cell + inset, y0, yw, H * cell, url(ids.warpU[warp.idxOf(c)]));
    for (var r = 0; r < H; r++) rect(x0, y0 + r * cell + inset, W * cell, yw, url(ids.weft[scheme.idxOf(r)]));

    for (r = 0; r < H; r++) {
      for (c = 0; c < W; c++) {
        var x = x0 + c * cell, y = y0 + r * cell;
        if (matrix[r][c] === 1) {
          rect(x, y + inset, cell, yw, url(ids.weftU[scheme.idxOf(r)]));
          rect(x + inset, y, yw, cell, url(ids.warp[warp.idxOf(c)]));
          if (matrix[(r + H - 1) % H][c] !== 1) rect(x + inset, y, yw, cap, url(ids.capT));
          if (matrix[(r + 1) % H][c] !== 1) rect(x + inset, y + cell - cap, yw, cap, url(ids.capB));
        } else {
          if (matrix[r][(c + W - 1) % W] === 1) rect(x, y + inset, cap, yw, url(ids.capL));
          if (matrix[r][(c + 1) % W] === 1) rect(x + cell - cap, y + inset, cap, yw, url(ids.capR));
        }
      }
    }
    return p.join('');
  }

  /**
   * Brocade-silk drawing of one unit at (x0, y0). Silk is densely set, so threads
   * fill almost the whole cell (no visible gaps) and every float is drawn as one
   * piece: a long float carries one unbroken lustre line, which is what makes satin
   * and brocade floats shine. Layers: dark ground → every weft "under" → warp floats
   * (vertical runs of 1) → weft floats (horizontal runs of 0) → soft dips at float
   * ends (found cyclically, so tiles join without seams).
   */
  function silkCells(matrix, x0, y0, cell, ids, warp, scheme) {
    var H = matrix.length, W = H ? matrix[0].length : 0;
    var yw = cell * 0.94, inset = (cell - yw) / 2, cap = cell * 0.26;
    var gap = darken(mix(warp.palette[0], scheme.palette[0], 0.5), 0.6);
    var p = [];
    function rect(x, y, w, h, fill) {
      p.push('<rect x="' + +(x).toFixed(2) + '" y="' + +(y).toFixed(2) + '" width="' + +(w).toFixed(2) +
        '" height="' + +(h).toFixed(2) + '" fill="' + fill + '"/>');
    }
    var url = function (id) { return 'url(#' + id + ')'; };
    rect(x0, y0, W * cell, H * cell, gap);
    var r, c, start;
    for (r = 0; r < H; r++) rect(x0, y0 + r * cell + inset, W * cell, yw, url(ids.weftU[scheme.idxOf(r)]));
    for (c = 0; c < W; c++) {                     // warp floats, merged down each end
      r = 0;
      while (r < H) {
        if (matrix[r][c] !== 1) { r++; continue; }
        start = r;
        while (r < H && matrix[r][c] === 1) r++;
        rect(x0 + c * cell + inset, y0 + start * cell, yw, (r - start) * cell, url(ids.warp[warp.idxOf(c)]));
      }
    }
    for (r = 0; r < H; r++) {                     // weft floats, merged along each pick
      c = 0;
      while (c < W) {
        if (matrix[r][c] !== 0) { c++; continue; }
        start = c;
        while (c < W && matrix[r][c] === 0) c++;
        rect(x0 + start * cell, y0 + r * cell + inset, (c - start) * cell, yw, url(ids.weft[scheme.idxOf(r)]));
      }
    }
    for (r = 0; r < H; r++) {
      for (c = 0; c < W; c++) {
        var x = x0 + c * cell, y = y0 + r * cell;
        if (matrix[r][c] === 1) {
          if (matrix[(r + H - 1) % H][c] !== 1) rect(x + inset, y, yw, cap, url(ids.capT));
          if (matrix[(r + 1) % H][c] !== 1) rect(x + inset, y + cell - cap, yw, cap, url(ids.capB));
        } else {
          if (matrix[r][(c + W - 1) % W] === 1) rect(x, y + inset, cap, yw, url(ids.capL));
          if (matrix[r][(c + 1) % W] === 1) rect(x + cell - cap, y + inset, cap, yw, url(ids.capR));
        }
      }
    }
    return p.join('');
  }

  // ------------------------------------------------------------ brocade

  /** Silk is densely set: threads fill the cell whatever the yarn-width slider says. */
  function silkOpts(opts) { return Object.assign({}, opts, { cover: 0.94 }); }

  /** Height of the pattern-weft yarn: a touch fuller than the ground weft. */
  function brocadeHeight(cell, cover) {
    return cell * Math.min(1, Math.max(0.4, cover || 0.86) * 1.12);
  }

  /** Calls fn(start, end, state) for each run of equal states in a brocade row. */
  function stateRuns(row, fn) {
    var c = 0, n = row.length;
    while (c < n) {
      var start = c, st = row[c];
      while (c < n && row[c] === st) c++;
      fn(start, c, st);
    }
  }

  /**
   * Pattern weft drawn over the ground. rows[r] is null (no pattern pick after ground
   * pick r) or per-end states (1 face, 2 tie-down under a warp end, 0/3 not visible).
   * The pattern pick is drawn across ground pick r, so where it floats it covers it.
   */
  function brocadeLayer(rows, x0, y0, cell, opts, warp, ids) {
    var p = [], color = normHex(opts.brocade.color || '#c9a227');
    var woven = !!ids, hb = woven ? brocadeHeight(cell, opts.cover) : cell * 0.62, ins = (cell - hb) / 2;
    var cap = cell * 0.32, wyw = cell * Math.max(0.4, Math.min(1, opts.cover || 0.86)), winset = (cell - wyw) / 2;
    function rect(x, y, w, h, fill, extra) {
      p.push('<rect x="' + +(x).toFixed(2) + '" y="' + +(y).toFixed(2) + '" width="' + +(w).toFixed(2) +
        '" height="' + +(h).toFixed(2) + '" fill="' + fill + '"' + (extra || '') + '/>');
    }
    var url = function (id) { return 'url(#' + id + ')'; };
    p.push('<g class="brocade">');
    rows.forEach(function (row, r) {
      if (!row) return;
      var y = y0 + r * cell + ins;
      // A float is a run of face/tie-down cells; ties interrupt it from above.
      var visible = Array.prototype.map.call(row, function (st) { return st === 1 || st === 2 ? 1 : 0; });
      stateRuns(visible, function (a, b, v) {
        if (!v) return;
        var x = x0 + a * cell, w = (b - a) * cell;
        if (woven) {
          rect(x, y + hb * 0.12, w, hb, url(ids.brocShade));          // soft shadow: the float sits proud
          rect(x, y, w, hb, url(ids.broc));
        } else {
          rect(x, y, w, hb, color);
        }
      });
      for (var c = 0; c < row.length; c++) {
        if (row[c] !== 2) continue;
        var x = x0 + c * cell;
        if (woven) {
          rect(x, y, cell, hb, url(ids.brocU));
          rect(x + winset, y - 1, wyw, hb + 2, url(ids.warp[warp.idxOf(c)]));   // tie-down: warp over the pattern weft
          if (c > 0 && row[c - 1] === 1) rect(x - cap, y, cap, hb, url(ids.capR));
          if (c + 1 < row.length && row[c + 1] === 1) rect(x + cell, y, cap, hb, url(ids.capL));
        } else {
          rect(x + cell * 0.2, y, cell * 0.6, hb, warp.colorOf(c));
        }
      }
    });
    p.push('</g>');
    return p.join('');
  }

  /**
   * Overlays for float control: outlines around floats longer than the limit
   * (split where they wrap round the unit edge) and dots on binding points.
   * floats: [{ dir, index, start, length }], bound: [{ r, c }].
   */
  function floatOverlay(W, H, cell, x0, y0, floats, bound) {
    var p = ['<g class="float-overlay" shape-rendering="auto">'];
    (floats || []).forEach(function (f) {
      var n = f.dir === 'weft' ? W : H;
      var len = Math.min(f.length, n), a = f.start;
      while (len > 0) {
        var seg = Math.min(len, n - a);     // up to the unit edge, then wrap to 0
        var x, y, w, h;
        if (f.dir === 'weft') { x = x0 + a * cell; y = y0 + f.index * cell; w = seg * cell; h = cell; }
        else { x = x0 + f.index * cell; y = y0 + a * cell; w = cell; h = seg * cell; }
        p.push('<rect class="long-float" x="' + (x + 1.5) + '" y="' + (y + 1.5) + '" width="' + Math.max(1, w - 3) +
          '" height="' + Math.max(1, h - 3) + '" fill="#e0457b" fill-opacity="0.18" stroke="#e0457b" stroke-width="2" rx="2"/>');
        len -= seg; a = 0;
      }
    });
    (bound || []).forEach(function (b) {
      p.push('<circle class="binding-point" cx="' + (x0 + (b.c + 0.5) * cell) + '" cy="' + (y0 + (b.r + 0.5) * cell) +
        '" r="' + Math.max(2, cell * 0.2) + '" fill="#e0457b" stroke="#fff" stroke-width="1.5"/>');
    });
    p.push('</g>');
    return p.join('');
  }

  /**
   * Unit window: the drawdown with pick numbers (left), end numbers (top)
   * and each pick's integer value (right).
   * opts: { cell, warpColor | warpColors (cyclic per end), weftColor | weftColors (cyclic
   *         per pick), values: string[], showLabels, style: 'flat'|'woven'|'silk', cover,
   *         longFloats: [...], bound: [...] (float-control overlays, optional),
   *         brocade: { rows, color } (pattern weft, optional; rows aligned with matrix) }
   * With labels, a swatch row above the grid shows each end's warp colour and a swatch
   * column between the grid and the values shows each pick's weft colour.
   * Returns { svg, layout: { x0, y0, cell, W, H } } — layout maps clicks to cells.
   */
  function unitSVG(matrix, opts) {
    var H = matrix.length, W = H ? matrix[0].length : 0;
    var cell = opts.cell;
    var labels = opts.showLabels !== false;
    var font = Math.max(8, Math.min(12, cell * 0.6));
    var charW = font * 0.62;
    var values = opts.values || [];
    var maxValLen = values.reduce(function (a, v) { return Math.max(a, String(v).length); }, 1);
    var x0 = labels ? Math.ceil(charW * (String(H).length + 1) + 6) : 1;
    var sw = labels ? Math.max(6, Math.round(cell * 0.5)) : 0;   // swatch row/column size
    var y0 = labels ? Math.ceil(font + 8) + sw + 4 : 1;
    var rightPad = labels ? Math.ceil(charW * (maxValLen + 1) + 14 + sw) : 1;
    var width = x0 + W * cell + rightPad;
    var scheme = weftScheme(opts), warp = warpScheme(opts);
    var height = y0 + H * cell + 1;

    var parts = [];
    var silk = opts.style === 'silk', woven = opts.style === 'woven' || silk;
    parts.push('<svg xmlns="' + SVG_NS + '" width="' + width + '" height="' + height +
      '" viewBox="0 0 ' + width + ' ' + height + '" shape-rendering="' + (woven ? 'auto' : 'crispEdges') + '">');
    if (woven) {
      var ids = wovenIds(warp.palette.length, scheme.palette.length);
      parts.push('<defs>' + wovenDefs(ids, warp, scheme, opts.brocade && opts.brocade.color, silk,
        Math.max(W, H) * cell * 0.6) + '</defs>');
      parts.push(silk ? silkCells(matrix, x0, y0, cell, ids, warp, scheme) : wovenCells(matrix, x0, y0, opts, ids, warp, scheme));
      if (opts.brocade) parts.push(brocadeLayer(opts.brocade.rows, x0, y0, cell, silk ? silkOpts(opts) : opts, warp, ids));
      parts.push('<rect x="' + x0 + '" y="' + y0 + '" width="' + (W * cell) + '" height="' + (H * cell) +
        (silk ? '" fill="url(#' + ids.sheen + ')"/>' : '" fill="#fff" filter="url(#' + ids.grain + ')"/>'));
    } else {
      parts.push(weftBands(H, W * cell, cell, x0, y0, scheme));
      parts.push(warpRuns(matrix, cell, x0, y0, warp));
      if (opts.brocade) parts.push(brocadeLayer(opts.brocade.rows, x0, y0, cell, opts, warp, null));
      parts.push('<path d="' + gridPath(W, H, cell, x0, y0) + '" stroke="#888" stroke-opacity="0.55" stroke-width="1" fill="none"/>');
    }

    if ((opts.longFloats && opts.longFloats.length) || (opts.bound && opts.bound.length)) {
      parts.push(floatOverlay(W, H, cell, x0, y0, opts.longFloats, opts.bound));
    }

    if (labels) {
      var ts = 'font-family="ui-monospace, Menlo, Consolas, monospace" font-size="' + font + '" fill="#666"';
      var endEvery = cell >= font * 1.4 ? 1 : Math.ceil((font * 1.6) / cell);
      parts.push('<g ' + ts + ' text-anchor="middle" shape-rendering="auto">');
      for (var c = 0; c < W; c += endEvery) {
        parts.push('<text x="' + (x0 + (c + 0.5) * cell) + '" y="' + (y0 - sw - 9) + '">' + (c + 1) + '</text>');
      }
      parts.push('</g><g class="warp-swatches">');
      for (c = 0; c < W;) {
        var start = c, col = warp.colorOf(c);
        while (c < W && warp.colorOf(c) === col) c++;
        parts.push('<rect x="' + (x0 + start * cell) + '" y="' + (y0 - sw - 4) + '" width="' + ((c - start) * cell) +
          '" height="' + sw + '" fill="' + col + '"/>');
      }
      parts.push('</g><g ' + ts + ' text-anchor="end" shape-rendering="auto">');
      var pickEvery = cell >= font * 1.1 ? 1 : Math.ceil((font * 1.2) / cell);
      for (var r = 0; r < H; r += pickEvery) {
        parts.push('<text x="' + (x0 - 5) + '" y="' + (y0 + (r + 0.5) * cell + font * 0.35) + '">' + (r + 1) + '</text>');
      }
      var sx = x0 + W * cell + 4;
      parts.push('</g><g class="weft-swatches">' + weftBands(H, sw, cell, sx, y0, scheme) + '</g>');
      parts.push('<g ' + ts + ' text-anchor="start" shape-rendering="auto">');
      for (r = 0; r < H; r += pickEvery) {
        parts.push('<text x="' + (sx + sw + 6) + '" y="' + (y0 + (r + 0.5) * cell + font * 0.35) + '">' +
          esc(values[r] !== undefined ? values[r] : '') + '</text>');
      }
      parts.push('</g>');
    }
    parts.push('</svg>');
    return { svg: parts.join(''), layout: { x0: x0, y0: y0, cell: cell, W: W, H: H } };
  }

  /**
   * Repeat window: the unit tiled nx × ny times — or, if opts.ends/opts.picks are
   * given, a piece exactly that many threads wide/tall (partial units at the right and
   * bottom edges) — via an SVG <pattern> so the
   * element count does not grow with the number of repeats.
   * opts: { cell, nx, ny | ends, picks, warpColor | warpColors, weftColor | weftColors, showBorders,
   *         showGrid, style: 'flat'|'woven', cover }
   * The pattern tile is lcm(W, warp-order length) ends wide and lcm(H, weft-order
   * length) picks tall, so colours and weave both repeat exactly (unit borders still
   * mark weave units).
   */
  function repeatSVG(matrix, opts) {
    var H = matrix.length, W = H ? matrix[0].length : 0;
    var cell = opts.cell, nx = opts.nx, ny = opts.ny;
    var uw = W * cell, uh = H * cell;
    var scheme = weftScheme(opts), warp = warpScheme(opts);
    var T = H ? tileRows(H, scheme.len) : 0;
    var Cn = W ? tileRows(W, warp.len) : 0;
    var tile = [], btile = opts.brocade ? [] : null;
    for (var t = 0; t < T; t++) {
      var src = matrix[t % H], row = new Array(Cn);
      for (var k = 0; k < Cn; k++) row[k] = src[k % W];
      tile.push(row);
      if (btile) {
        var bsrc = opts.brocade.rows[t % H], brow = null;
        if (bsrc) { brow = new Uint8Array(Cn); for (k = 0; k < Cn; k++) brow[k] = bsrc[k % W]; }
        btile.push(brow);
      }
    }
    var th = T * cell, tw = Cn * cell;
    var byThreads = opts.ends > 0 && opts.picks > 0;
    var width = byThreads ? opts.ends * cell : uw * nx;
    var height = byThreads ? opts.picks * cell : uh * ny;
    var id = 'unit-' + Math.random().toString(36).slice(2, 8);
    var parts = [];
    var silk = opts.style === 'silk', woven = opts.style === 'woven' || silk;
    var ids = woven ? wovenIds(warp.palette.length, scheme.palette.length) : null;
    parts.push('<svg xmlns="' + SVG_NS + '" width="' + width + '" height="' + height +
      '" viewBox="0 0 ' + width + ' ' + height + '" shape-rendering="' + (woven ? 'auto' : 'crispEdges') + '">');
    parts.push('<defs>' + (woven ? wovenDefs(ids, warp, scheme, opts.brocade && opts.brocade.color, silk,
      Math.max(width, height) * 0.5) : '') +
      '<pattern id="' + id + '" x="0" y="0" width="' + tw + '" height="' + th + '" patternUnits="userSpaceOnUse">');
    if (woven) {
      parts.push(silk ? silkCells(tile, 0, 0, cell, ids, warp, scheme) : wovenCells(tile, 0, 0, opts, ids, warp, scheme));
      if (btile) parts.push(brocadeLayer(btile, 0, 0, cell, silk ? silkOpts(opts) : opts, warp, ids));
    } else {
      parts.push(weftBands(T, tw, cell, 0, 0, scheme));
      parts.push(warpRuns(tile, cell, 0, 0, warp));
      if (btile) parts.push(brocadeLayer(btile, 0, 0, cell, opts, warp, null));
    }
    if (opts.showGrid && cell >= 4) {
      parts.push('<path d="' + gridPath(Cn, T, cell, 0, 0) + '" stroke="#888" stroke-opacity="0.35" stroke-width="1" fill="none"/>');
    }
    parts.push('</pattern></defs>');
    parts.push('<rect width="' + width + '" height="' + height + '" fill="url(#' + id + ')"/>');
    if (silk) {
      // Sheen over the whole cloth (not per tile), like light falling across a silk panel.
      parts.push('<rect width="' + width + '" height="' + height + '" fill="url(#' + ids.sheen + ')"/>');
    } else if (woven) {
      // Grain over the whole cloth (not per tile) so it does not visibly repeat.
      parts.push('<rect width="' + width + '" height="' + height + '" fill="#fff" filter="url(#' + ids.grain + ')"/>');
    }
    if (opts.showBorders) {
      var d = [];
      for (var x = 0; uw > 0 && x <= width; x += uw) d.push('M' + x + ' 0v' + height);
      for (var y = 0; uh > 0 && y <= height; y += uh) d.push('M0 ' + y + 'h' + width);
      parts.push('<path d="' + d.join('') + '" stroke="#e0457b" stroke-width="1.5" fill="none" stroke-dasharray="4 3"/>');
    }
    parts.push('</svg>');
    return parts.join('');
  }

  var api = { unitSVG: unitSVG, repeatSVG: repeatSVG, escape: esc, mix: mix, darken: darken, lighten: lighten,
    hexToRgb: hexToRgb, tileRows: tileRows, MAX_TILE_ROWS: MAX_TILE_ROWS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeaveRender = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
