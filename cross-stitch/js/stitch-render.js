/*
 * stitch-render.js — SVG drawings of a cross-stitch chart. Pure (strings, no DOM).
 * Exposes `StitchRender`.
 *
 *  chartSVG    — the working chart: coloured squares and/or symbols, a grid with
 *                every tenth line bold, numbered every ten, and centre marks.
 *  stitchedSVG — the stitched piece on Aida: each cross is two legs of thread
 *                (the "/" leg worked first, the "\" leg on top), tiled nx × ny.
 */
(function (root) {
  'use strict';
  var C = root.StitchCore || (typeof require === 'function' ? require('./stitch-core.js') : null);

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function n2(v) { return Math.round(v * 100) / 100; }

  /**
   * opts: { cell (px), mode: 'color' | 'symbol' | 'both', bold (every n lines, 0 = none),
   * numbers (bool), centre (bool), r0, c0 (where this grid starts in a bigger
   * chart, for a page of a split chart: lines and numbers follow the whole chart),
   * centreR, centreC (the whole chart's centre, in squares) }. palette: [{ hex, name }].
   */
  function chartSVG(g, palette, opts) {
    opts = opts || {};
    var s = opts.cell || 16, mode = opts.mode || 'both', bold = opts.bold === undefined ? 10 : opts.bold;
    var h = g.length, w = C.width(g), r0 = opts.r0 || 0, c0 = opts.c0 || 0;
    var pad = opts.numbers === false ? 6 : 26;
    var W = w * s, H = h * s, out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + (W + pad + 6) + '" height="' + (H + pad + 6) +
      '" viewBox="0 0 ' + (W + pad + 6) + ' ' + (H + pad + 6) + '" font-family="system-ui, sans-serif">');
    out.push('<g transform="translate(' + pad + ' ' + pad + ')">');
    out.push('<rect width="' + W + '" height="' + H + '" fill="#ffffff"/>');
    // Cells: runs of one colour in a row become one rectangle.
    var showColor = mode !== 'symbol';
    if (showColor) {
      for (var r = 0; r < h; r++) {
        var c = 0;
        while (c < w) {
          var v = g[r][c], e = c;
          while (e < w && g[r][e] === v) e++;
          if (v >= 0 && palette[v]) out.push('<rect x="' + c * s + '" y="' + r * s + '" width="' + (e - c) * s + '" height="' + s + '" fill="' + palette[v].hex + '"/>');
          c = e;
        }
      }
    }
    if (mode !== 'color' && s >= 7) {
      var fs = n2(s * 0.72);
      out.push('<g font-size="' + fs + '" text-anchor="middle" dominant-baseline="central">');
      for (var r2 = 0; r2 < h; r2++) for (var c2 = 0; c2 < w; c2++) {
        var v2 = g[r2][c2];
        if (v2 < 0 || !palette[v2]) continue;
        var ink = showColor ? (C.luminance(palette[v2].hex) > 0.35 ? '#1d1d1f' : '#ffffff') : '#1d1d1f';
        out.push('<text x="' + n2((c2 + 0.5) * s) + '" y="' + n2((r2 + 0.5) * s + s * 0.03) + '" fill="' + ink + '">' + C.SYMBOLS[v2] + '</text>');
      }
      out.push('</g>');
    }
    // Grid.
    if (s >= 5) {
      var thin = [];
      for (var x = 0; x <= w; x++) if (!bold || (x + c0) % bold) thin.push('M' + x * s + ' 0V' + H);
      for (var y = 0; y <= h; y++) if (!bold || (y + r0) % bold) thin.push('M0 ' + y * s + 'H' + W);
      out.push('<path d="' + thin.join('') + '" stroke="#b9b4aa" stroke-width="0.6" fill="none"/>');
    }
    if (bold) {
      var thick = [];
      for (var x2 = (bold - c0 % bold) % bold; x2 <= w; x2 += bold) thick.push('M' + x2 * s + ' 0V' + H);
      for (var y2 = (bold - r0 % bold) % bold; y2 <= h; y2 += bold) thick.push('M0 ' + y2 * s + 'H' + W);
      out.push('<path d="' + thick.join('') + '" stroke="#55514a" stroke-width="1.3" fill="none"/>');
    }
    out.push('<rect width="' + W + '" height="' + H + '" fill="none" stroke="#2b2925" stroke-width="1.5"/>');
    if (opts.numbers !== false && bold) {
      var nums = ['<g font-size="10" fill="#6b6f78">'];
      for (var x3 = (bold - c0 % bold) % bold || bold; x3 <= w; x3 += bold) nums.push('<text x="' + x3 * s + '" y="-6" text-anchor="middle">' + (x3 + c0) + '</text>');
      for (var y3 = (bold - r0 % bold) % bold || bold; y3 <= h; y3 += bold) nums.push('<text x="-5" y="' + (y3 * s + 3) + '" text-anchor="end">' + (y3 + r0) + '</text>');
      nums.push('</g>');
      out.push(nums.join(''));
    }
    if (opts.centre !== false) {
      var cx = ((opts.centreC === undefined ? w / 2 : opts.centreC) - c0) * s;
      var cy = ((opts.centreR === undefined ? h / 2 : opts.centreR) - r0) * s, a = 5, d = '';
      if (cx >= 0 && cx <= W) d += 'M' + n2(cx - a) + ' ' + (-a * 1.6) + 'L' + n2(cx + a) + ' ' + (-a * 1.6) + 'L' + n2(cx) + ' -1Z' +
        'M' + n2(cx - a) + ' ' + n2(H + a * 1.6) + 'L' + n2(cx + a) + ' ' + n2(H + a * 1.6) + 'L' + n2(cx) + ' ' + (H + 1) + 'Z';
      if (cy >= 0 && cy <= H) d += 'M' + (-a * 1.6) + ' ' + n2(cy - a) + 'L' + (-a * 1.6) + ' ' + n2(cy + a) + 'L-1 ' + n2(cy) + 'Z' +
        'M' + n2(W + a * 1.6) + ' ' + n2(cy - a) + 'L' + n2(W + a * 1.6) + ' ' + n2(cy + a) + 'L' + (W + 1) + ' ' + n2(cy) + 'Z';
      if (d) out.push('<path d="' + d + '" fill="#c8202f" opacity="0.8"/>');
    }
    out.push('</g></svg>');
    return out.join('');
  }

  /**
   * opts: { cell (px per stitch), fabric (hex), nx, ny (tiles), style: 'full' | 'half',
   * strands (1–3, thread thickness), holes (bool) }.
   */
  function stitchedSVG(g, palette, opts) {
    opts = opts || {};
    var s = opts.cell || 14, fab = opts.fabric || '#f7f3e8';
    var nx = Math.max(1, opts.nx | 0 || 1), ny = Math.max(1, opts.ny | 0 || 1);
    var h = g.length, w = C.width(g), TW = w * s, TH = h * s, W = TW * nx, H = TH * ny;
    var strands = Math.max(1, Math.min(4, opts.strands | 0 || 2));
    var lw = n2(s * (0.17 + 0.075 * strands)), ins = n2(s * 0.13);
    var out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">');
    out.push('<defs>');
    // Aida: a square block of threads in each cell, with a hole at each corner.
    var hole = C.mix(fab, '#000000', C.luminance(fab) > 0.2 ? 0.28 : 0.5);
    var block = C.mix(fab, '#ffffff', 0.18), seam = C.mix(fab, '#000000', 0.08);
    out.push('<pattern id="aida" width="' + s + '" height="' + s + '" patternUnits="userSpaceOnUse">' +
      '<rect width="' + s + '" height="' + s + '" fill="' + seam + '"/>' +
      '<rect x="' + n2(s * 0.1) + '" y="' + n2(s * 0.1) + '" width="' + n2(s * 0.8) + '" height="' + n2(s * 0.8) + '" rx="' + n2(s * 0.12) + '" fill="' + fab + '"/>' +
      '<path d="M' + n2(s * 0.2) + ' ' + n2(s * 0.35) + 'H' + n2(s * 0.8) + 'M' + n2(s * 0.2) + ' ' + n2(s * 0.65) + 'H' + n2(s * 0.8) + '" stroke="' + block + '" stroke-width="' + n2(s * 0.08) + '" stroke-linecap="round" opacity="0.7"/>' +
      (opts.holes === false ? '' : '<circle r="' + n2(s * 0.1) + '" fill="' + hole + '"/><circle cx="' + s + '" r="' + n2(s * 0.1) + '" fill="' + hole + '"/>' +
        '<circle cy="' + s + '" r="' + n2(s * 0.1) + '" fill="' + hole + '"/><circle cx="' + s + '" cy="' + s + '" r="' + n2(s * 0.1) + '" fill="' + hole + '"/>') +
      '</pattern>');
    // Legs, grouped by colour so each layer is one path per colour.
    var under = {}, over = {};
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
      var v = g[r][c];
      if (v < 0 || !palette[v]) continue;
      var x0 = c * s + ins, x1 = (c + 1) * s - ins, y0 = r * s + ins, y1 = (r + 1) * s - ins;
      (under[v] = under[v] || []).push('M' + n2(x0) + ' ' + n2(y1) + 'L' + n2(x1) + ' ' + n2(y0));
      if (opts.style !== 'half') (over[v] = over[v] || []).push('M' + n2(x0) + ' ' + n2(y0) + 'L' + n2(x1) + ' ' + n2(y1));
    }
    var dash = n2(s * 0.07) + ' ' + n2(s * 0.09);
    var layer = function (legs, sx, sy) {
      var parts = [];
      Object.keys(legs).forEach(function (k) {
        var hex = palette[k].hex, d = legs[k].join('');
        parts.push('<path d="' + d + '" stroke="' + C.mix(hex, '#000000', 0.55) + '" stroke-width="' + n2(lw * 1.25) + '" opacity="0.35" transform="translate(' + n2(sx) + ' ' + n2(sy) + ')"/>');
        parts.push('<path d="' + d + '" stroke="' + hex + '" stroke-width="' + lw + '"/>');
        parts.push('<path d="' + d + '" stroke="' + C.mix(hex, '#000000', 0.3) + '" stroke-width="' + lw + '" stroke-dasharray="' + dash + '" stroke-linecap="butt" opacity="0.28"/>');
        parts.push('<path d="' + d + '" stroke="' + C.mix(hex, '#ffffff', 0.45) + '" stroke-width="' + n2(lw * 0.3) + '" opacity="0.55" transform="translate(' + n2(-s * 0.03) + ' ' + n2(-s * 0.035) + ')"/>');
      });
      return parts.join('');
    };
    out.push('<g id="tile" fill="none" stroke-linecap="round">' + layer(under, s * 0.03, s * 0.05) + layer(over, s * 0.04, s * 0.05) + '</g>');
    out.push('</defs>');
    out.push('<rect width="' + W + '" height="' + H + '" fill="url(#aida)"/>');
    for (var ty = 0; ty < ny; ty++) for (var tx = 0; tx < nx; tx++)
      out.push('<use href="#tile" x="' + tx * TW + '" y="' + ty * TH + '"/>');
    out.push('</svg>');
    return out.join('');
  }

  /**
   * A picture (an SVG string from chartSVG or stitchedSVG) with the thread key
   * under it, as one SVG. key: { title, note, rows: [{ hex, symbol, letter, name,
   * stitches, length, skeins }], total: { stitches, length, skeins }, note: a line or lines }.
   */
  function withKey(picture, key) {
    var m = /<svg[^>]*\swidth="([\d.]+)"[^>]*\sheight="([\d.]+)"/.exec(picture);
    var pw = m ? +m[1] : 600, ph = m ? +m[2] : 400;
    var rowH = 26, left = 8, cols = [0, 34, 62, 300, 370, 440];
    var KW = 480;
    // A wide chart gets a bigger key (up to 2.5 ×, about 60 % of the chart's width),
    // so the key stays readable when the whole picture is shrunk to fit a page.
    var k = Math.max(1, Math.min(2.5, 0.6 * pw / (KW + 2 * left)));
    var W = Math.max(pw, (KW + 2 * left) * k), top = ph + 20 * k;
    var notes = [].concat(key.note || []);
    var H = top + (30 + 22 + key.rows.length * rowH + 26 + notes.length * 17 + 12) * k;
    var out = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="system-ui, -apple-system, sans-serif">'];
    out.push('<rect width="' + W + '" height="' + H + '" fill="#ffffff"/>');
    out.push(picture.replace(/^<svg /, '<svg x="0" y="0" '));
    out.push('<g transform="translate(' + left * k + ' ' + top + ') scale(' + k.toFixed(3) + ')" font-size="13" fill="#23262d">');
    out.push('<text y="16" font-size="16" font-weight="600">' + esc(key.title || 'Thread key') + '</text>');
    var y = 30, hy = y + 14;
    out.push('<g fill="#6b6f78" font-size="11"><text x="' + cols[2] + '" y="' + hy + '">Thread</text>' +
      '<text x="' + cols[3] + '" y="' + hy + '" text-anchor="end">Stitches</text>' +
      '<text x="' + cols[4] + '" y="' + hy + '" text-anchor="end">Length</text>' +
      '<text x="' + cols[5] + '" y="' + hy + '" text-anchor="end">Skeins</text></g>');
    y += 22;
    out.push('<path d="M0 ' + (y - 2) + 'H' + (KW - 20) + '" stroke="#e2ddd2"/>');
    key.rows.forEach(function (r) {
      var cy = y + rowH / 2;
      out.push('<rect x="0" y="' + (cy - 10) + '" width="20" height="20" rx="3" fill="' + r.hex + '" stroke="#00000033"/>' +
        '<text x="10" y="' + cy + '" text-anchor="middle" dominant-baseline="central" fill="' + (r.ink || '#1d1d1f') + '">' + r.symbol + '</text>' +
        '<text x="' + cols[1] + '" y="' + cy + '" dominant-baseline="central" font-weight="600">' + r.letter + '</text>' +
        '<text x="' + cols[2] + '" y="' + cy + '" dominant-baseline="central">' + esc(r.name) + '</text>' +
        '<text x="' + cols[3] + '" y="' + cy + '" dominant-baseline="central" text-anchor="end">' + r.stitches + '</text>' +
        '<text x="' + cols[4] + '" y="' + cy + '" dominant-baseline="central" text-anchor="end">' + esc(r.length) + '</text>' +
        '<text x="' + cols[5] + '" y="' + cy + '" dominant-baseline="central" text-anchor="end">' + r.skeins + '</text>' +
        '<path d="M0 ' + (y + rowH) + 'H' + (KW - 20) + '" stroke="#efebe3"/>');
      y += rowH;
    });
    if (key.total) {
      var ty = y + 15;
      out.push('<g font-weight="600"><text x="' + cols[2] + '" y="' + ty + '">Total</text>' +
        '<text x="' + cols[3] + '" y="' + ty + '" text-anchor="end">' + key.total.stitches + '</text>' +
        '<text x="' + cols[4] + '" y="' + ty + '" text-anchor="end">' + esc(key.total.length) + '</text>' +
        '<text x="' + cols[5] + '" y="' + ty + '" text-anchor="end">' + key.total.skeins + '</text></g>');
      y += 26;
    }
    notes.forEach(function (t, i) { out.push('<text y="' + (y + 12 + i * 17) + '" font-size="11" fill="#6b6f78">' + esc(t) + '</text>'); });
    out.push('</g></svg>');
    return out.join('');
  }

  var api = { chartSVG: chartSVG, stitchedSVG: stitchedSVG, withKey: withKey, esc: esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StitchRender = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
