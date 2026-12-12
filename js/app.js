/*
 * app.js — UI wiring. Owns the state, reads controls, renders both windows,
 * handles click-editing, image → jacquard, JSON and URL-hash persistence.
 *
 * Input is binary codes only (digit k = end k+1, left to right). Source of truth:
 * `state.values` (BigInt[], one per pick, digit k stored as bit k) + settings.
 * The matrix is always derived from them; cell edits write back to values.
 */
(function () {
  'use strict';

  var STYLES = { f: 'flat', w: 'woven', s: 'silk' };
  var STYLE_CODE = { flat: 'f', woven: 'w', silk: 's' };
  function styleOr(v, dflt) { return STYLE_CODE[v] ? v : dflt; }

  var Core = window.WeaveCore, Render = window.WeaveRender, Brocade = window.WeaveBrocade;

  /** Binary codes → 0/1 matrix (digit k = column k), padded to the longest code. */
  function codesToMatrix(codes) {
    var p = Core.parseCodes(codes.join(' '));
    return Core.buildMatrix(p.values, { width: p.width, lsbLeft: true, oneIsWarpUp: true }).matrix;
  }
  function matrixToCodes(m) {
    return m.map(function (row) { return row.join(''); });
  }

  var MAX_WIDTH = 256;
  var MAX_LABEL_WIDTH = 32;   // unit window prints each pick's code only up to this many ends
  var MAX_PICKS = 1024;

  var state = {
    values: [1n, 2n],
    codeLengths: [2, 2],  // digits typed per pick (null when the picks came from an edit)
    width: 2,
    autoWidth: true,
    oneMeans: 'warp-up',
    warpColors: ['#1f2a44'],   // warp colour list: A, B, C…
    warpOrder: 'A',            // colour order across the ends, left to right (cyclic)
    weftColors: ['#efe4cc'],   // weft colour list: A, B, C…
    weftOrder: 'A',            // colour order over the picks, e.g. "2A B 2A C" (cyclic)
    unitCell: 24,
    repeatCell: 12,
    unitStyle: 'flat',
    repeatStyle: 'woven',
    cover: 86,            // yarn width, % of thread spacing (woven style)
    repeatMode: 'threads',     // 'threads': repeat window is ends × picks; 'units': nx × ny weave units
    ends: 48,
    picks: 48,
    nx: 4,
    ny: 4,
    showBorders: false,
    showGrid: false,
    floatLimit: 6,       // longest allowed float (float control)
    // Supplementary pattern weft (see js/brocade.js). motif: 0/1 matrix, 1 = pattern on the face.
    brocade: null,
    showFloats: true     // outline floats longer than the limit in the unit
  };

  var BROCADE_DEFAULTS = { on: false, mode: 'continuous', ratio: 1, tie: 4, step: 2, color: '#c9a227',
    view: 'face', edit: 'ground' };
  function defaultBrocade() {
    var b = Object.assign({}, BROCADE_DEFAULTS);
    b.motif = codesToMatrix(Brocade.MOTIFS.diamond);
    return b;
  }
  state.brocade = defaultBrocade();
  var brocadeErrors = [];   // motif text errors

  var $ = function (id) { return document.getElementById(id); };
  var el = {};
  ['picks', 'preset', 'addPick', 'removePick', 'invert', 'messages', 'width', 'autoWidth',
   'oneMeans', 'warpColors', 'addWarpColor', 'removeWarpColor', 'warpOrder',
   'weftColors', 'addWeftColor', 'removeWeftColor', 'weftOrder', 'unitCell', 'repeatCell', 'nx', 'ny', 'repeatMode', 'sizeLabel', 'showBorders', 'showGrid',
   'floatLimit', 'showFloats', 'bindFloats', 'undoBind', 'floatStatus',
   'brOn', 'brOptions', 'brMotif', 'brPreset', 'brMode', 'brRatio', 'brTie', 'brStep', 'brColor', 'brView', 'brEdit',
   'unitStyle', 'repeatStyle', 'cover', 'palette',
   'saveJson', 'loadJson', 'copyLink', 'unitView', 'analysis', 'repeatView', 'repeatInfo',
   'exportUnit', 'exportRepeat'].forEach(function (id) { el[id] = $(id); });

  var parseMessages = { errors: [], warnings: [] };
  // Float control: binding points from the last bind (shown as dots), what to
  // restore on Undo, and the report line. All cleared by any other edit.
  var bindState = { points: [], undo: null, report: '' };
  var MAX_COLORS = 8;      // per thread system
  var MAX_UNITS = 64;      // repeat window, weave-unit mode (per axis)
  var MAX_THREADS = 2048;  // repeat window, thread mode (per axis)

  /**
   * The two thread systems share all colour logic. `key` prefixes the state
   * fields (<key>Colors, <key>Order) and the element ids.
   */
  var SYSTEMS = {
    warp: { key: 'warp', Key: 'Warp', label: 'Warp', axis: 'ends' },
    weft: { key: 'weft', Key: 'Weft', label: 'Weft', axis: 'picks' }
  };
  var HEX = /^#[0-9a-f]{6}$/i;
  var current = { matrix: [], disp: null, layout: null, unitSvg: '', repeatSvg: '' };

  // ------------------------------------------------------------ derivation

  function encodingOpts() {
    return { width: effectiveWidth(), lsbLeft: true, oneIsWarpUp: state.oneMeans === 'warp-up' };
  }

  /** Auto width = the longest code typed (codes keep leading and trailing 0s). */
  function autoWidthValue() {
    if (state.codeLengths && state.codeLengths.length) {
      return Math.min(MAX_WIDTH, state.codeLengths.reduce(function (a, n) { return Math.max(a, n); }, 1));
    }
    return Math.min(MAX_WIDTH, Math.max(state.width, Core.inferWidth(state.values)));
  }

  function effectiveWidth() {
    if (state.autoWidth) return autoWidthValue();
    return clampInt(state.width, 1, MAX_WIDTH);
  }

  function clampInt(v, lo, hi) {
    v = parseInt(v, 10);
    if (isNaN(v)) v = lo;
    return Math.max(lo, Math.min(hi, v));
  }

  /** Per-thread colours (cyclic list) of a system, from its colour list and order. */
  function colorSequence(sys) {
    var list = state[sys.key + 'Colors'];
    var o = Core.parseColorOrder(state[sys.key + 'Order'], list.length);
    return {
      colors: o.seq.map(function (i) { return list[i]; }),
      errors: o.errors.map(function (m) { return sys.label + ' ' + m.charAt(0).toLowerCase() + m.slice(1); })
    };
  }

  /** The picks as binary codes, one per line (exactly W digits each). */
  function valuesText() {
    var W = effectiveWidth();
    return state.values.map(function (v) { return Core.valueToCode(v, W); }).join('\n');
  }

  // --------------------------------------------------------------- render

  function render() {
    var opts = encodingOpts();
    var built = Core.buildMatrix(state.values, opts);
    current.matrix = built.matrix;
    el.width.value = opts.width;
    el.width.disabled = state.autoWidth;

    var msgs = [];
    parseMessages.errors.forEach(function (m) { msgs.push(['error', m]); });
    parseMessages.warnings.forEach(function (m) { msgs.push(['warn', m]); });
    if (built.truncated.length) {
      var list = built.truncated.slice(0, 8).map(function (i) { return i + 1; }).join(', ');
      msgs.push(['warn', built.truncated.length + ' pick(s) have more than ' + opts.width +
        ' digits; only the first ' + opts.width + ' are used (pick ' + list +
        (built.truncated.length > 8 ? ' …' : '') + ').']);
    }
    if (state.codeLengths && state.codeLengths.length === state.values.length) {
      var short = [];
      state.codeLengths.forEach(function (n, i) { if (n < opts.width) short.push(i); });
      if (short.length) {
        msgs.push(['warn', short.length + ' pick(s) are shorter than ' + opts.width +
          ' digits and were padded with 0s on the right (pick ' + listNums(short) + ').']);
      }
    }
    if (!state.values.length) msgs.push(['warn', 'No picks to show.']);
    var weft = colorSequence(SYSTEMS.weft), warp = colorSequence(SYSTEMS.warp);
    weft.errors.concat(warp.errors).forEach(function (m) { msgs.push(['error', m]); });
    brocadeErrors.forEach(function (m) { msgs.push(['error', 'Brocade motif: ' + m]); });
    var disp = displayModel(built.matrix, warp.colors, msgs);
    current.disp = disp;
    var colourRepeat = state.values.length ? Core.lcm(state.values.length, weft.colors.length) : 0;
    var colourRepeatX = Core.lcm(opts.width, warp.colors.length);
    if (colourRepeat > Render.MAX_TILE_ROWS) {
      msgs.push(['warn', 'Weave unit and weft colour order only repeat together every ' + colourRepeat +
        ' picks; the repeat window restarts the colour order each unit instead.']);
    }
    if (colourRepeatX > Render.MAX_TILE_ROWS) {
      msgs.push(['warn', 'Weave unit and warp colour order only repeat together every ' + colourRepeatX +
        ' ends; the repeat window restarts the colour order each unit instead.']);
    }
    el.messages.innerHTML = msgs.map(function (m) {
      return '<div class="msg ' + m[0] + '">' + Render.escape(m[1]) + '</div>';
    }).join('');

    if (!state.values.length) {
      el.unitView.innerHTML = ''; el.repeatView.innerHTML = ''; el.analysis.innerHTML = '';
      current.layout = null; current.unitSvg = current.repeatSvg = '';
      el.repeatInfo.textContent = '';
      updateHash();
      return;
    }

    // Label each pick with its code (as typed digits, padded/truncated to W) when it fits.
    var DW = disp.matrix[0].length, DH = disp.matrix.length;
    var shown = !disp.back && DW <= MAX_LABEL_WIDTH
      ? disp.matrix.map(function (_, r) { return Core.valueToCode(state.values[r % state.values.length], opts.width); }) : [];
    var longFloats = Core.findLongFloats(built.matrix, state.floatLimit);
    renderFloatStatus(longFloats);
    var brocadeOpt = disp.rows ? { rows: disp.rows, color: state.brocade.color } : null;
    var u = Render.unitSVG(disp.matrix, {
      cell: state.unitCell, warpColors: disp.warpColors, weftColors: weft.colors, values: shown,
      style: state.unitStyle, cover: state.cover / 100,
      // Float outlines and binding dots refer to the ground unit; hidden while it is tiled.
      longFloats: state.showFloats && !disp.tiled ? longFloats : null,
      bound: disp.tiled ? [] : bindState.points,
      brocade: brocadeOpt
    });
    current.unitSvg = u.svg;
    current.layout = u.layout;
    el.unitView.innerHTML = u.svg;

    current.repeatSvg = Render.repeatSVG(disp.matrix, {
      cell: state.repeatCell, warpColors: disp.warpColors, weftColors: weft.colors, brocade: brocadeOpt,
      nx: state.nx, ny: state.ny,
      ends: state.repeatMode === 'threads' ? state.ends : 0,
      picks: state.repeatMode === 'threads' ? state.picks : 0,
      showBorders: state.showBorders, showGrid: state.showGrid,
      style: state.repeatStyle, cover: state.cover / 100
    });
    el.repeatView.innerHTML = current.repeatSvg;
    el.repeatInfo.textContent = repeatSizeText(DW, DH) +
      fullRepeatText(warp.colors.length > 1 && colourRepeatX <= Render.MAX_TILE_ROWS ? colourRepeatX : 0,
                     weft.colors.length > 1 && colourRepeat <= Render.MAX_TILE_ROWS ? colourRepeat : 0);

    renderAnalysis(built.matrix);
    if (disp.info) el.analysis.insertAdjacentHTML('beforeend', brocadeAnalysisHTML(disp));
    updateHash();
  }

  /**
   * What the windows show: the ground alone, or (brocade on) the ground tiled to the
   * brocade unit with pattern-weft rows, optionally seen from the back.
   */
  function displayModel(ground, warpColors, msgs) {
    var b = state.brocade;
    var plain = { matrix: ground, rows: null, warpColors: warpColors, tiled: false, back: false, info: null };
    if (!b.on || !ground.length) return plain;
    var B = Brocade.build(ground, b.motif, b);
    if (B.error) { msgs.push(['error', B.error]); return plain; }
    var out = { matrix: B.matrix, rows: B.rows, warpColors: warpColors, tiled: true, back: false,
      info: Brocade.analyze(B.rows), unitW: B.unitW, unitH: B.unitH };
    if (b.view === 'back') {
      // Widen to the full warp-colour repeat first so the mirrored colours stay exact.
      var len = warpColors.length, Wd = B.unitW, Cw = Render.tileRows(Wd, len), m = B.matrix, rows = B.rows;
      if (Cw > Wd) {
        m = m.map(function (row) { var o = []; for (var c = 0; c < Cw; c++) o.push(row[c % Wd]); return o; });
        rows = rows.map(function (row) {
          if (!row) return null;
          var o = new Uint8Array(Cw); for (var c = 0; c < Cw; c++) o[c] = row[c % Wd]; return o;
        });
      }
      var bv = Brocade.backView(m, rows);
      out.matrix = bv.matrix; out.rows = bv.rows; out.back = true;
      out.warpColors = [];
      for (var c = 0; c < Cw; c++) out.warpColors.push(warpColors[(Cw - 1 - c) % len]);
    }
    return out;
  }

  function brocadeAnalysisHTML(disp) {
    var a = disp.info, b = state.brocade;
    var f = function (n) { return n === Infinity ? '∞ (a pattern pick with no motif)' : String(n); };
    var html = '<div class="structure">Brocade' + (disp.back ? ' (back view)' : '') + '</div><dl>';
    html += '<dt>Brocade unit</dt><dd>' + disp.unitW + ' ends × ' + disp.unitH + ' ground picks</dd>';
    html += '<dt>Pattern picks</dt><dd>' + a.picks + ' per unit (1 per ' + b.ratio + ' ground pick' + (b.ratio > 1 ? 's' : '') + ')</dd>';
    html += '<dt>Pattern on face</dt><dd>' + Math.round(a.coverage * 100) + ' % of pattern-pick cells</dd>';
    html += '<dt>Longest face float</dt><dd>' + f(a.maxFace) + '</dd>';
    if (b.mode === 'continuous') html += '<dt>Longest back float</dt><dd>' + f(a.maxBack) + '</dd>';
    else html += '<dt>Bobbins per pick</dt><dd>up to ' + a.maxSegments + '</dd>';
    html += '</dl>';
    var warn = [];
    if (a.maxFace > state.floatLimit) {
      warn.push('Pattern floats reach ' + a.maxFace + ' ends, over the float limit of ' + state.floatLimit +
        '; tie down more often (smaller "every").');
    }
    if (b.mode === 'continuous' && a.emptyPicks) {
      warn.push(a.emptyPicks + ' pattern pick' + (a.emptyPicks === 1 ? ' has' : 's have') +
        ' no motif, so the pattern weft runs the full width on the back there. Real cloth usually cuts these ' +
        'floats away or binds them with a binder warp; the discontinuous mode avoids them.');
    } else if (b.mode === 'continuous' && a.maxBack > 3 * state.floatLimit) {
      warn.push('Back floats reach ' + a.maxBack + ' ends; real cloth usually cuts them away or binds them with a binder warp.');
    }
    warn.forEach(function (w) { html += '<div class="msg warn">' + Render.escape(w) + '</div>'; });
    return html;
  }

  /** "48 ends × 48 picks · 12 × 12 weave units" (thread mode) or "4 × 4 repeats · 16 ends × 16 picks". */
  function repeatSizeText(W, H) {
    if (state.repeatMode === 'threads') {
      var f = function (n) { return Number.isInteger(n) ? String(n) : n.toFixed(1); };
      return state.ends + ' ends × ' + state.picks + ' picks · ' + f(state.ends / W) + ' × ' + f(state.picks / H) + ' weave units';
    }
    return state.nx + ' × ' + state.ny + ' repeats · ' + (W * state.nx) + ' ends × ' + (H * state.ny) + ' picks';
  }

  function fullRepeatText(ends, picks) {
    if (!ends && !picks) return '';
    var parts = [];
    if (ends) parts.push(ends + ' ends');
    if (picks) parts.push(picks + ' picks');
    return ' · full colour repeat ' + parts.join(' × ');
  }

  function fmtFloat(f) { return f === Infinity ? '∞ (never interlaces)' : String(f); }

  function renderAnalysis(m) {
    var a = Core.analyze(m);
    var s = a.structure;
    var known = ['plain', 'basket', 'warp-rib', 'weft-rib', 'extended-plain', 'twill', 'satin'].indexOf(s.id) >= 0;
    var html = '<div class="structure' + (known ? ' known' : '') + '">' + Render.escape(s.name) + '</div>';
    if (s.detail) html += '<div>' + Render.escape(s.detail) + '</div>';
    html += '<dl>';
    html += '<dt>Unit</dt><dd>' + a.width + ' ends × ' + a.height + ' picks</dd>';
    var px = s.repeat.px, py = s.repeat.py;
    if (px !== a.width || py !== a.height) {
      html += '<dt>Smallest repeat</dt><dd>' + px + ' × ' + py + ' (the unit holds ' +
        (a.width / px) + ' × ' + (a.height / py) + ' copies of it)</dd>';
    } else {
      html += '<dt>Smallest repeat</dt><dd>the whole unit</dd>';
    }
    if (s.face) html += '<dt>Face</dt><dd>' + s.face + '</dd>';
    html += '<dt>Longest weft float</dt><dd>' + fmtFloat(a.floats.maxWeftFloat) + '</dd>';
    html += '<dt>Longest warp float</dt><dd>' + fmtFloat(a.floats.maxWarpFloat) + '</dd>';
    html += '</dl>';
    var warn = [];
    if (a.floats.deadEnds.length) warn.push('Warp end(s) ' + listNums(a.floats.deadEnds) + ' never interlace.');
    if (a.floats.deadPicks.length) warn.push('Pick(s) ' + listNums(a.floats.deadPicks) + ' never interlace.');
    warn.forEach(function (w) { html += '<div class="msg warn">' + Render.escape(w) + '</div>'; });
    el.analysis.innerHTML = html;
  }

  function renderFloatStatus(longFloats) {
    var lines = [];
    if (bindState.report) lines.push(bindState.report);
    if (longFloats.length) {
      lines.push(longFloats.length + ' float' + (longFloats.length === 1 ? '' : 's') + ' longer than ' +
        state.floatLimit + ' (longest ' + fmtFloat(longFloats[0].length) + ')' + (state.showFloats ? ', outlined in the unit.' : '.'));
    } else {
      lines.push('All floats are within the limit of ' + state.floatLimit + '.');
    }
    el.floatStatus.textContent = lines.join(' ');
    el.bindFloats.disabled = !longFloats.length;
    el.undoBind.hidden = !bindState.undo;
  }

  /** Run float control on the current unit; `undoValues` is what Undo restores. */
  function bindCurrent(undoValues, label) {
    freezeWidth();
    var res = Core.bindFloats(current.matrix, state.floatLimit);
    bindState = {
      points: res.changes,
      undo: undoValues,
      report: (label || 'Added') + ' ' + res.changes.length + ' binding point' + (res.changes.length === 1 ? '' : 's') +
        ' (dots)' + (res.remaining.length ? '; ' + res.remaining.length + ' long floats could not be fixed.' : '.')
    };
    parseMessages = { errors: [], warnings: [] };
    setValues(valuesFromMatrix(res.matrix), { keepBind: true });
  }

  function listNums(idx) {
    var shown = idx.slice(0, 10).map(function (i) { return i + 1; }).join(', ');
    return shown + (idx.length > 10 ? ' …' : '');
  }

  // ------------------------------------------------------------ inputs

  /** Replace the picks. opts.lengths: digits typed per pick (only for typed input). */
  function setValues(values, opts) {
    opts = opts || {};
    var lengths = opts.lengths || null;
    if (values.length > MAX_PICKS) {
      values = values.slice(0, MAX_PICKS);
      if (lengths) lengths = lengths.slice(0, MAX_PICKS);
      parseMessages.warnings.push('Only the first ' + MAX_PICKS + ' picks are used.');
    }
    if (!lengths && state.autoWidth) state.width = effectiveWidth();  // keep W for edited picks
    state.values = values;
    state.codeLengths = lengths;
    if (!opts.keepBind) bindState = { points: [], undo: null, report: '' };
    if (opts.writeText !== false) el.picks.value = valuesText();
    render();
  }

  function onPicksInput() {
    var p = Core.parseCodes(el.picks.value);
    parseMessages = { errors: p.errors, warnings: [] };
    if (p.errors.length) { render(); return; }   // keep last valid design on screen
    setValues(p.values, { writeText: false, lengths: p.lengths });
  }

  function readSettings() {
    state.autoWidth = el.autoWidth.checked;
    if (!state.autoWidth) state.width = clampInt(el.width.value, 1, MAX_WIDTH);
    state.oneMeans = el.oneMeans.value;
    state.warpOrder = el.warpOrder.value;
    state.weftOrder = el.weftOrder.value;
    state.unitCell = clampInt(el.unitCell.value, 4, 64);
    state.repeatCell = clampInt(el.repeatCell.value, 1, 64);
    var newMode = el.repeatMode.value === 'units' ? 'units' : 'threads';
    if (newMode !== state.repeatMode) {
      // Switching mode: keep the visible size roughly the same, then show the new pair.
      var W = effectiveWidth(), H = Math.max(1, state.values.length);
      if (newMode === 'units') {
        state.nx = clampInt(Math.round(state.ends / W), 1, MAX_UNITS);
        state.ny = clampInt(Math.round(state.picks / H), 1, MAX_UNITS);
      } else {
        state.ends = clampInt(state.nx * W, 1, MAX_THREADS);
        state.picks = clampInt(state.ny * H, 1, MAX_THREADS);
      }
      state.repeatMode = newMode;
      writeRepeatSize();
    } else if (state.repeatMode === 'threads') {
      state.ends = clampInt(el.nx.value, 1, MAX_THREADS);
      state.picks = clampInt(el.ny.value, 1, MAX_THREADS);
    } else {
      state.nx = clampInt(el.nx.value, 1, MAX_UNITS);
      state.ny = clampInt(el.ny.value, 1, MAX_UNITS);
    }
    state.showBorders = el.showBorders.checked;
    state.showGrid = el.showGrid.checked;
    state.unitStyle = styleOr(el.unitStyle.value, 'flat');
    state.repeatStyle = styleOr(el.repeatStyle.value, 'woven');
    state.cover = clampInt(el.cover.value, 50, 100);
    state.floatLimit = clampInt(el.floatLimit.value, 3, 64);
    state.showFloats = el.showFloats.checked;
    render();
  }

  function writeSettingsToControls() {
    el.autoWidth.checked = state.autoWidth;
    el.width.value = state.width;
    el.oneMeans.value = state.oneMeans;
    el.warpOrder.value = state.warpOrder;
    el.weftOrder.value = state.weftOrder;
    buildSwatches(SYSTEMS.warp);
    buildSwatches(SYSTEMS.weft);
    el.unitCell.value = state.unitCell;
    el.repeatCell.value = state.repeatCell;
    writeRepeatSize();
    el.showBorders.checked = state.showBorders;
    el.showGrid.checked = state.showGrid;
    el.unitStyle.value = state.unitStyle;
    el.repeatStyle.value = state.repeatStyle;
    el.cover.value = state.cover;
    el.floatLimit.value = state.floatLimit;
    el.showFloats.checked = state.showFloats;
    writeBrocadeControls();
    el.picks.value = valuesText();
  }

  /** Show the active repeat-size pair (threads or units) in the two size inputs. */
  function writeRepeatSize() {
    var t = state.repeatMode === 'threads';
    el.repeatMode.value = state.repeatMode;
    el.sizeLabel.textContent = t ? 'Ends × picks' : 'Units across × down';
    el.nx.max = el.ny.max = t ? MAX_THREADS : MAX_UNITS;
    el.nx.value = t ? state.ends : state.nx;
    el.ny.value = t ? state.picks : state.ny;
  }

  /** Freeze the width before structural edits so columns don't vanish mid-edit. */
  function freezeWidth() {
    if (state.autoWidth) {
      state.width = effectiveWidth();
      state.autoWidth = false;
      el.autoWidth.checked = false;
    }
  }

  function valuesFromMatrix(m) {
    var opts = encodingOpts();
    return m.map(function (row) { return Core.rowToValue(row, opts); });
  }

  // ------------------------------------------------------- cell editing

  var paint = null; // { value } while dragging

  function cellAt(evt) {
    var L = current.layout, svg = el.unitView.querySelector('svg');
    if (!L || !svg) return null;
    var rect = svg.getBoundingClientRect();
    var x = evt.clientX - rect.left - L.x0, y = evt.clientY - rect.top - L.y0;
    var c = Math.floor(x / L.cell), r = Math.floor(y / L.cell);
    if (c < 0 || r < 0 || c >= L.W || r >= L.H) return null;
    return { r: r, c: c };
  }

  function setCell(r, c, v) {
    if (current.matrix[r][c] === v) return;
    freezeWidth();
    var m = current.matrix.map(function (row) { return row.slice(); });
    m[r][c] = v;
    parseMessages = { errors: [], warnings: [] };
    setValues(valuesFromMatrix(m));
  }

  function setMotifCell(r, c, v) {
    var m = state.brocade.motif;
    if (m[r][c] === v) return;
    m = m.map(function (row) { return row.slice(); });
    m[r][c] = v;
    state.brocade.motif = m;
    brocadeErrors = [];
    el.brMotif.value = matrixToCodes(m).join('\n');
    render();
  }

  /** Map a unit-window cell to what a click edits: a ground cell or a motif cell. */
  function editTarget(hit) {
    if (current.disp && current.disp.back) return null;            // the back is not editable
    if (state.brocade.on && state.brocade.edit === 'motif' && current.disp && current.disp.tiled) {
      var m = state.brocade.motif;
      return { motif: true, r: hit.r % m.length, c: hit.c % m[0].length, value: m[hit.r % m.length][hit.c % m[0].length] };
    }
    var H = current.matrix.length, W = current.matrix[0].length;
    return { motif: false, r: hit.r % H, c: hit.c % W, value: current.matrix[hit.r % H][hit.c % W] };
  }
  function paintAt(t, v) {
    if (t.motif) setMotifCell(t.r, t.c, v); else setCell(t.r, t.c, v);
  }

  el.unitView.addEventListener('pointerdown', function (evt) {
    var hit = cellAt(evt);
    if (!hit) return;
    var t = editTarget(hit);
    if (!t) return;
    evt.preventDefault();
    paint = { value: 1 - t.value, motif: t.motif };
    paintAt(t, paint.value);
  });
  el.unitView.addEventListener('pointermove', function (evt) {
    if (!paint) return;
    var hit = cellAt(evt);
    var t = hit && editTarget(hit);
    if (t && t.motif === paint.motif) paintAt(t, paint.value);
  });
  window.addEventListener('pointerup', function () { paint = null; });

  // ------------------------------------------------------------ brocade

  function writeBrocadeControls() {
    var b = state.brocade;
    el.brOn.checked = b.on;
    el.brOptions.hidden = !b.on;
    el.brMotif.value = matrixToCodes(b.motif).join('\n');
    el.brMode.value = b.mode;
    el.brRatio.value = String(b.ratio);
    el.brTie.value = b.tie;
    el.brStep.value = b.step;
    el.brColor.value = b.color;
    el.brView.value = b.view;
    el.brEdit.value = b.edit;
  }

  function readBrocade() {
    var b = state.brocade;
    b.on = el.brOn.checked;
    el.brOptions.hidden = !b.on;
    b.mode = el.brMode.value === 'discontinuous' ? 'discontinuous' : 'continuous';
    b.ratio = clampInt(el.brRatio.value, 1, 3);
    b.tie = clampInt(el.brTie.value, 2, 16);
    b.step = clampInt(el.brStep.value, 0, 15);
    if (HEX.test(el.brColor.value)) b.color = el.brColor.value;
    b.view = el.brView.value === 'back' ? 'back' : 'face';
    b.edit = el.brEdit.value === 'motif' ? 'motif' : 'ground';
    render();
  }
  ['brOn', 'brMode', 'brRatio', 'brTie', 'brStep', 'brColor', 'brView', 'brEdit'].forEach(function (id) {
    el[id].addEventListener('input', readBrocade);
    el[id].addEventListener('change', readBrocade);
  });
  el.brMotif.addEventListener('input', function () {
    var p = Core.parseCodes(el.brMotif.value);
    brocadeErrors = p.errors.slice();
    if (!p.errors.length && !p.values.length) brocadeErrors.push('enter at least one code.');
    if (!brocadeErrors.length) {
      state.brocade.motif = Core.buildMatrix(p.values, { width: p.width, lsbLeft: true, oneIsWarpUp: true }).matrix;
    }
    render();
  });
  el.brPreset.addEventListener('change', function () {
    var codes = Brocade.MOTIFS[el.brPreset.value];
    el.brPreset.value = '';
    if (!codes) return;
    state.brocade.motif = codesToMatrix(codes);
    state.brocade.on = true;
    brocadeErrors = [];
    writeBrocadeControls();
    render();
  });

  // ------------------------------------------------------------ buttons

  el.picks.addEventListener('input', onPicksInput);
  el.preset.addEventListener('change', function () {
    if (!el.preset.value) return;
    var text = el.preset.value;
    el.preset.value = '';
    // Presets are written in the default encoding.
    state.autoWidth = true;
    state.oneMeans = 'warp-up';
    writeSettingsToControls();
    el.picks.value = text;
    onPicksInput();
  });

  // Palette values are "warp1,warp2,…|weft1,weft2,…|weftOrder|warpOrder".
  el.palette.addEventListener('change', function () {
    if (!el.palette.value) return;
    var p = el.palette.value.split('|');
    el.palette.value = '';
    state.warpColors = p[0].split(',');
    state.weftColors = p[1].split(',');
    state.weftOrder = p[2] || 'A';
    state.warpOrder = p[3] || 'A';
    writeSettingsToControls();
    render();
  });

  function buildSwatches(sys) {
    var list = state[sys.key + 'Colors'], box = el[sys.key + 'Colors'];
    box.innerHTML = '';
    list.forEach(function (col, i) {
      var lab = document.createElement('label');
      var letter = String.fromCharCode(65 + i);
      lab.textContent = letter;
      var inp = document.createElement('input');
      inp.type = 'color';
      inp.value = col;
      inp.setAttribute('aria-label', sys.label + ' colour ' + letter);
      inp.addEventListener('input', function () { list[i] = inp.value; render(); });
      lab.appendChild(inp);
      box.appendChild(lab);
    });
    el['add' + sys.Key + 'Color'].disabled = list.length >= MAX_COLORS;
    el['remove' + sys.Key + 'Color'].disabled = list.length <= 1;
  }

  function addColor(sys) {
    var list = state[sys.key + 'Colors'];
    if (list.length >= MAX_COLORS) return;
    var last = list[list.length - 1];
    list.push(Render.mix(last, list.length % 2 ? '#ffffff' : '#000000', 0.25));
    // A new colour is only useful once it is in the order; append it once.
    state[sys.key + 'Order'] = (state[sys.key + 'Order'].trim() || 'A') + ' ' + String.fromCharCode(64 + list.length);
    writeSettingsToControls();
    render();
  }

  function removeColor(sys) {
    var list = state[sys.key + 'Colors'];
    if (list.length <= 1) return;
    list.pop();
    var gone = String.fromCharCode(65 + list.length);
    // Drop the removed letter (and its count) from the order.
    state[sys.key + 'Order'] = state[sys.key + 'Order'].replace(new RegExp('\\d*' + gone, 'gi'), '')
      .replace(/\s+/g, ' ').trim() || 'A';
    writeSettingsToControls();
    render();
  }

  [SYSTEMS.warp, SYSTEMS.weft].forEach(function (sys) {
    el['add' + sys.Key + 'Color'].addEventListener('click', function () { addColor(sys); });
    el['remove' + sys.Key + 'Color'].addEventListener('click', function () { removeColor(sys); });
  });

  el.bindFloats.addEventListener('click', function () {
    if (!state.values.length) return;
    bindCurrent(state.values.slice());
  });
  el.undoBind.addEventListener('click', function () {
    if (!bindState.undo) return;
    parseMessages = { errors: [], warnings: [] };
    setValues(bindState.undo);
  });

  el.addPick.addEventListener('click', function () {
    freezeWidth();
    parseMessages = { errors: [], warnings: [] };
    setValues(state.values.concat([0n]));
  });
  el.removePick.addEventListener('click', function () {
    if (!state.values.length) return;
    freezeWidth();
    parseMessages = { errors: [], warnings: [] };
    setValues(state.values.slice(0, -1));
  });
  el.invert.addEventListener('click', function () {
    freezeWidth();
    var m = current.matrix.map(function (row) { return row.map(function (x) { return 1 - x; }); });
    parseMessages = { errors: [], warnings: [] };
    setValues(valuesFromMatrix(m));
  });

  ['width', 'autoWidth', 'oneMeans', 'warpOrder', 'weftOrder', 'unitCell', 'repeatCell',
   'nx', 'ny', 'repeatMode', 'showBorders', 'showGrid', 'unitStyle', 'repeatStyle', 'cover',
   'floatLimit', 'showFloats'].forEach(function (id) {
    el[id].addEventListener('input', readSettings);
    el[id].addEventListener('change', readSettings);
  });

  // ------------------------------------------------------------- export

  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  function baseName() {
    return 'weave-' + effectiveWidth() + 'x' + state.values.length;
  }

  el.exportUnit.addEventListener('click', function () {
    if (current.unitSvg) download(baseName() + '-unit.svg', current.unitSvg, 'image/svg+xml');
  });
  el.exportRepeat.addEventListener('click', function () {
    if (current.repeatSvg) download(baseName() + '-repeat.svg', current.repeatSvg, 'image/svg+xml');
  });

  /**
   * Old links and files stored decimal pick numbers plus a bit order. Convert them
   * to the internal form (digit k = bit k, i.e. least significant bit = leftmost end).
   */
  function legacyValues(text, bitOrder, width) {
    var p = Core.parseInput(text);
    if (p.errors.length) return null;
    if (bitOrder !== 'msb-left') return p.values;
    var W = width || Core.inferWidth(p.values);
    var m = Core.buildMatrix(p.values, { width: W, lsbLeft: false, oneIsWarpUp: true }).matrix;
    return m.map(function (row) { return Core.rowToValue(row, { width: W, lsbLeft: true, oneIsWarpUp: true }); });
  }

  /** Brocade settings from a JSON object (missing or invalid fields take defaults). */
  function brocadeFrom(o) {
    var b = defaultBrocade();
    if (!o || typeof o !== 'object') return b;
    b.on = !!o.on;
    if (Array.isArray(o.motif) && o.motif.length) {
      var p = Core.parseCodes(o.motif.join(' '));
      if (!p.errors.length && p.values.length) b.motif = codesToMatrix(o.motif);
    }
    b.mode = o.mode === 'discontinuous' ? 'discontinuous' : 'continuous';
    if (o.ratio) b.ratio = clampInt(o.ratio, 1, 3);
    if (o.tie) b.tie = clampInt(o.tie, 2, 16);
    if (o.step !== undefined) b.step = clampInt(o.step, 0, 15);
    if (HEX.test(o.color || '')) b.color = o.color;
    b.view = o.view === 'back' ? 'back' : 'face';
    return b;
  }

  function toJSON() {
    var o = {
      format: 'weave-lift-plan',
      version: 1,
      codes: state.values.map(function (v) { return Core.valueToCode(v, effectiveWidth()); }),
      width: effectiveWidth(),
      autoWidth: state.autoWidth,
      oneMeans: state.oneMeans,
      colors: {
        warp: state.warpColors[0], warps: state.warpColors.slice(), warpOrder: state.warpOrder,
        weft: state.weftColors[0], wefts: state.weftColors.slice(), weftOrder: state.weftOrder
      },
      repeat: { mode: state.repeatMode, x: state.nx, y: state.ny, ends: state.ends, picks: state.picks },
      style: { unit: state.unitStyle, repeat: state.repeatStyle, yarnWidth: state.cover },
      floats: { limit: state.floatLimit },
      brocade: {
        on: state.brocade.on, motif: matrixToCodes(state.brocade.motif), mode: state.brocade.mode,
        ratio: state.brocade.ratio, tie: state.brocade.tie, step: state.brocade.step,
        color: state.brocade.color, view: state.brocade.view
      }
    };
    return o;
  }

  /**
   * Accepts our own format ({codes: ["0110", …]}), a bare array of code strings, or
   * an old file with decimal "picks" and "bitOrder" (converted to codes).
   */
  function fromJSON(o) {
    var codes = Array.isArray(o) ? o : o && o.codes, values, lengths = null;
    if (Array.isArray(codes)) {
      var p = Core.parseCodes(codes.join(' '));
      if (p.errors.length) throw new Error(p.errors[0]);
      values = p.values; lengths = p.lengths;
    } else if (o && Array.isArray(o.picks)) {
      values = legacyValues(o.picks.join(','), o.bitOrder, o.width);
      if (!values) throw new Error('The "picks" array is not a list of whole numbers.');
    } else {
      throw new Error('No "codes" array found.');
    }
    if (!Array.isArray(o)) {
      if (typeof o.autoWidth === 'boolean') state.autoWidth = o.autoWidth;
      if (o.width) state.width = clampInt(o.width, 1, MAX_WIDTH);
      if (!lengths && state.autoWidth) {   // old decimal files: keep the stored width
        state.autoWidth = false;
        state.width = clampInt(o.width || Core.inferWidth(values), 1, MAX_WIDTH);
      }
      if (o.oneMeans === 'warp-up' || o.oneMeans === 'weft-up') state.oneMeans = o.oneMeans;
      if (o.colors) {
        // Older files have only colors.warp / colors.weft (one colour each).
        [SYSTEMS.warp, SYSTEMS.weft].forEach(function (sys) {
          var many = o.colors[sys.key + 's'], one = o.colors[sys.key];
          if (Array.isArray(many) && many.length && many.every(function (c) { return HEX.test(c); })) {
            state[sys.key + 'Colors'] = many.slice(0, MAX_COLORS);
          } else if (HEX.test(one)) {
            state[sys.key + 'Colors'] = [one];
          }
          var order = o.colors[sys.key + 'Order'];
          state[sys.key + 'Order'] = typeof order === 'string' ? order : 'A';
        });
      }
      if (o.repeat) {
        if (o.repeat.x) state.nx = clampInt(o.repeat.x, 1, MAX_UNITS);
        if (o.repeat.y) state.ny = clampInt(o.repeat.y, 1, MAX_UNITS);
        if (o.repeat.ends) state.ends = clampInt(o.repeat.ends, 1, MAX_THREADS);
        if (o.repeat.picks) state.picks = clampInt(o.repeat.picks, 1, MAX_THREADS);
        // Files from before thread sizing only had x/y: keep showing them as units.
        state.repeatMode = o.repeat.mode === 'threads' ? 'threads' : (o.repeat.mode === 'units' || !o.repeat.ends ? 'units' : 'threads');
      }
      if (o.floats && o.floats.limit) state.floatLimit = clampInt(o.floats.limit, 3, 64);
      state.brocade = brocadeFrom(o.brocade);
      if (o.style) {
        state.unitStyle = styleOr(o.style.unit, state.unitStyle);
        state.repeatStyle = styleOr(o.style.repeat, state.repeatStyle);
        if (o.style.yarnWidth) state.cover = clampInt(o.style.yarnWidth, 50, 100);
      }
    }
    state.values = values;
    state.codeLengths = lengths;
    parseMessages = { errors: [], warnings: [] };
    writeSettingsToControls();
    render();
  }

  el.saveJson.addEventListener('click', function () {
    download(baseName() + '.json', JSON.stringify(toJSON(), null, 2), 'application/json');
  });
  el.loadJson.addEventListener('change', function () {
    var f = el.loadJson.files[0];
    if (!f) return;
    f.text().then(function (t) { fromJSON(JSON.parse(t)); }).catch(function (e) {
      parseMessages = { errors: ['Could not load file: ' + e.message], warnings: [] };
      render();
    });
    el.loadJson.value = '';
  });

  // ---------------------------------------------------------- URL hash

  var hashTimer = null;
  var lastHash = '';   // the hash we wrote last, so our own updates are not re-read
  function updateHash() {
    clearTimeout(hashTimer);
    hashTimer = setTimeout(function () {
      var q = new URLSearchParams();
      var W = effectiveWidth();
      q.set('c', state.values.map(function (v) { return Core.valueToCode(v, W); }).join('.'));
      q.set('w', state.autoWidth ? 'auto' : String(state.width));
      q.set('o', state.oneMeans === 'warp-up' ? 'u' : 'd');
      q.set('wc', state.warpColors.map(function (c) { return c.slice(1); }).join('-'));
      q.set('fc', state.weftColors.map(function (c) { return c.slice(1); }).join('-'));
      if (state.warpColors.length > 1 || state.warpOrder.trim() !== 'A') q.set('ao', state.warpOrder);
      if (state.weftColors.length > 1 || state.weftOrder.trim() !== 'A') q.set('wo', state.weftOrder);
      if (state.repeatMode === 'threads') q.set('t', state.ends + 'x' + state.picks);
      else q.set('r', state.nx + 'x' + state.ny);
      q.set('st', STYLE_CODE[state.unitStyle] + STYLE_CODE[state.repeatStyle] + state.cover);
      if (state.floatLimit !== 6) q.set('fl', String(state.floatLimit));
      var b = state.brocade;
      if (b.on) {
        q.set('br', (b.mode === 'discontinuous' ? 'd' : 'c') + b.ratio + '-' + b.tie + '-' + b.step + (b.view === 'back' ? '-b' : ''));
        q.set('bm', matrixToCodes(b.motif).join('.'));
        q.set('bc', b.color.slice(1));
      }
      lastHash = '#' + q.toString();
      try { history.replaceState(null, '', lastHash); } catch (e) { /* file:// in some browsers */ }
    }, 150);
  }

  function readHash() {
    if (location.hash.length < 2) return false;
    var q = new URLSearchParams(location.hash.slice(1));
    // A link describes the whole design: anything it leaves out takes its default,
    // so opening a link in a tab that already shows another design is exact.
    var w = q.get('w');
    var autoW = !w || w === 'auto', W = autoW ? 0 : clampInt(w, 1, MAX_WIDTH);
    if (q.has('c')) {                          // codes joined by "."
      var p = Core.parseCodes(q.get('c').replace(/\./g, ' '));
      if (p.errors.length || !p.values.length) return false;
      state.values = p.values;
      state.codeLengths = p.lengths;
    } else if (q.has('p')) {                   // old links: decimal numbers + bit order
      var v = legacyValues(q.get('p'), q.get('b') === 'm' ? 'msb-left' : 'lsb-left', W);
      if (!v) return false;
      state.values = v;
      state.codeLengths = null;
      if (autoW) { autoW = false; W = Core.inferWidth(v); }
    } else {
      return false;
    }
    state.autoWidth = autoW;
    if (!autoW) state.width = W;
    state.oneMeans = q.get('o') === 'd' ? 'weft-up' : 'warp-up';
    var hexList = /^[0-9a-f]{6}(-[0-9a-f]{6}){0,7}$/i;
    var toList = function (v) { return v.split('-').map(function (h) { return '#' + h; }); };
    state.warpColors = hexList.test(q.get('wc') || '') ? toList(q.get('wc')) : ['#1f2a44'];
    state.weftColors = hexList.test(q.get('fc') || '') ? toList(q.get('fc')) : ['#efe4cc'];
    state.warpOrder = q.has('ao') ? q.get('ao') : 'A';
    state.weftOrder = q.has('wo') ? q.get('wo') : 'A';
    var r = /^(\d+)x(\d+)$/.exec(q.get('r') || '');
    if (r) { state.nx = clampInt(r[1], 1, MAX_UNITS); state.ny = clampInt(r[2], 1, MAX_UNITS); state.repeatMode = 'units'; }
    var tt = /^(\d+)x(\d+)$/.exec(q.get('t') || '');
    if (tt) { state.ends = clampInt(tt[1], 1, MAX_THREADS); state.picks = clampInt(tt[2], 1, MAX_THREADS); state.repeatMode = 'threads'; }
    var st = /^([fws])([fws])(\d+)$/.exec(q.get('st') || '');
    if (st) {
      state.unitStyle = STYLES[st[1]];
      state.repeatStyle = STYLES[st[2]];
      state.cover = clampInt(st[3], 50, 100);
    }
    state.floatLimit = q.has('fl') ? clampInt(q.get('fl'), 3, 64) : 6;
    var br = /^([cd])(\d+)-(\d+)-(\d+)(-b)?$/.exec(q.get('br') || '');
    state.brocade = brocadeFrom(br ? {
      on: true, mode: br[1] === 'd' ? 'discontinuous' : 'continuous', ratio: +br[2], tie: +br[3], step: +br[4],
      view: br[5] ? 'back' : 'face', color: '#' + (q.get('bc') || ''),
      motif: q.has('bm') ? q.get('bm').split('.') : null
    } : null);
    brocadeErrors = [];
    return true;
  }

  el.copyLink.addEventListener('click', function () {
    var done = function () { el.copyLink.textContent = 'Copied'; setTimeout(function () { el.copyLink.textContent = 'Copy link'; }, 1200); };
    if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(done, function () {});
  });

  // ------------------------------------------------------ image → jacquard

  var Jq = window.WeaveJacquard;
  var img = { source: null, name: '' };   // loaded HTMLImageElement or canvas
  var J = {};
  ['imgFile', 'imgSample', 'imgPreview', 'imgEnds', 'imgPicks', 'imgAspect', 'imgMethod', 'imgTonesRow',
   'imgTones', 'imgStructs', 'imgStretch', 'imgInvert', 'imgBind', 'imgApply', 'imgStatus', 'imgTarget'].forEach(function (id) { J[id] = $(id); });
  var toneStructs = Jq.DEFAULTS[3].slice();

  function sourceSize() {
    var s = img.source;
    return s ? { w: s.naturalWidth || s.width, h: s.naturalHeight || s.height } : null;
  }

  function syncPicks() {
    var sz = sourceSize();
    if (sz && J.imgAspect.checked) J.imgPicks.value = Jq.picksFor(clampInt(J.imgEnds.value, 4, MAX_WIDTH), sz.w, sz.h);
  }

  /** Approximate colour a structure gives with warp A over weft A. */
  function toneColor(id) {
    var st = Jq.byId(id);
    return Render.mix(state.weftColors[0], state.warpColors[0], st ? st.cover : 0.5);
  }

  function buildToneSelects() {
    var k = parseInt(J.imgTones.value, 10);
    if (toneStructs.length !== k) toneStructs = Jq.DEFAULTS[k].slice();
    J.imgStructs.innerHTML = '';
    var structures = J.imgMethod.value === 'structures';
    J.imgTonesRow.hidden = !structures;
    if (!structures) return;
    toneStructs.forEach(function (id, t) {
      var row = document.createElement('div');
      row.className = 'row';
      var sw = document.createElement('span');
      sw.className = 'tone';
      var g = Math.round(255 * (k === 1 ? 0 : t / (k - 1)));
      sw.style.background = 'rgb(' + g + ',' + g + ',' + g + ')';
      sw.title = 'Tone ' + (t + 1) + ' of ' + k;
      var sel = document.createElement('select');
      sel.setAttribute('aria-label', 'Weave for tone ' + (t + 1));
      Jq.STRUCTURES.forEach(function (st) {
        var o = document.createElement('option');
        o.value = st.id;
        o.textContent = st.name + ' — ' + Math.round(st.cover * 100) + '% warp';
        sel.appendChild(o);
      });
      sel.value = id;
      sel.addEventListener('change', function () { toneStructs[t] = sel.value; applyImage(); });
      row.appendChild(sw);
      row.appendChild(sel);
      J.imgStructs.appendChild(row);
    });
  }

  /** Scale the image to ends × picks on a canvas and read its pixels as gray. */
  function sampleImage(w, h) {
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img.source, 0, 0, w, h);
    return Jq.toGray(ctx.getImageData(0, 0, w, h).data, w, h);
  }

  function drawPreview(gray, w, h, opts) {
    var scale = Math.max(1, Math.floor(240 / Math.max(w, h)));
    var cv = J.imgPreview;
    cv.width = w; cv.height = h;
    cv.style.width = (w * scale) + 'px';
    cv.style.height = (h * scale) + 'px';
    var ctx = cv.getContext('2d');
    var data = ctx.createImageData(w, h);
    var g = Jq.adjust(gray, opts);
    var tones = opts.method === 'structures' ? Jq.quantize(g, opts.tones) : null;
    var colors = tones ? toneStructs.map(function (id) { return Render.hexToRgb(toneColor(id)); }) : null;
    for (var i = 0; i < w * h; i++) {
      var rgb = tones ? colors[tones[i]] : [g[i] * 255, g[i] * 255, g[i] * 255];
      data.data[i * 4] = rgb[0]; data.data[i * 4 + 1] = rgb[1]; data.data[i * 4 + 2] = rgb[2]; data.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
    cv.hidden = false;
  }

  function applyImage() {
    if (!img.source) return;
    var w = clampInt(J.imgEnds.value, 4, MAX_WIDTH);
    var h = clampInt(J.imgPicks.value, 4, MAX_PICKS);
    var opts = {
      method: J.imgMethod.value,
      tones: parseInt(J.imgTones.value, 10),
      structures: toneStructs,
      stretch: J.imgStretch.checked,
      invert: J.imgInvert.checked
    };
    var gray = sampleImage(w, h);
    drawPreview(gray, w, h, opts);
    if (J.imgTarget.value === 'motif') {
      // Motif: a black/white mask (dark = pattern weft on the face); the ground is kept.
      var mask = Jq.convert(gray, w, h, { method: opts.method === 'dither' ? 'dither' : 'threshold',
        stretch: opts.stretch, invert: opts.invert });
      state.brocade.motif = mask;
      state.brocade.on = true;
      brocadeErrors = [];
      // Show two motif repeats across and down, as for a ground image.
      state.repeatMode = 'threads';
      state.ends = Math.min(MAX_THREADS, w * 2);
      state.picks = Math.min(MAX_THREADS, h * 2);
      state.repeatCell = clampInt(Math.floor(1000 / (w * 2)), 1, 12);
      state.unitCell = clampInt(Math.floor(720 / w), 6, 24);
      writeSettingsToControls();
      render();
      J.imgStatus.textContent = (img.name ? img.name + ': ' : '') + 'brocade motif ' + w + ' × ' + h +
        (opts.method === 'dither' ? ' (dithered).' : ' (threshold).');
      return;
    }
    var m = Jq.convert(gray, w, h, opts);
    // The design is exactly w ends wide, even if the rightmost ends are all down.
    state.autoWidth = false;
    state.width = w;
    // Fit both windows to the new size.
    state.unitCell = clampInt(Math.floor(720 / w), 6, 24);   // slider minimum is 6
    state.repeatMode = 'threads';
    state.ends = Math.min(MAX_THREADS, w * 2);
    state.picks = Math.min(MAX_THREADS, h * 2);
    state.repeatCell = clampInt(Math.floor(1000 / (w * 2)), 1, 12);
    parseMessages = { errors: [], warnings: [] };
    writeSettingsToControls();
    var raw = valuesFromMatrix(m);
    setValues(raw);
    var bound = J.imgBind.checked && Core.findLongFloats(current.matrix, state.floatLimit).length > 0;
    if (bound) bindCurrent(raw, 'Image: added');
    J.imgStatus.textContent = (img.name ? img.name + ': ' : '') + w + ' ends × ' + h + ' picks' +
      (opts.method === 'structures' ? ', ' + opts.tones + ' tones.'
        : ', ' + opts.method + '. Flat areas become loose threads that never interlace; use weave structures for real cloth.');
  }

  function useImage(source, name) {
    img.source = source;
    img.name = name;
    J.imgApply.disabled = false;
    syncPicks();
    applyImage();
  }

  J.imgFile.addEventListener('change', function () {
    var f = J.imgFile.files[0];
    if (!f) return;
    var url = URL.createObjectURL(f);
    var im = new Image();
    im.onload = function () { useImage(im, f.name); URL.revokeObjectURL(url); };
    im.onerror = function () { J.imgStatus.textContent = 'Could not read that image.'; URL.revokeObjectURL(url); };
    im.src = url;
    J.imgFile.value = '';
  });

  /** A built-in test picture: tonal bands, a dark disc and a mid-tone diamond. */
  function sampleCanvas() {
    var cv = document.createElement('canvas');
    cv.width = 240; cv.height = 300;
    var c = cv.getContext('2d');
    var grad = c.createLinearGradient(0, 0, 0, 300);
    grad.addColorStop(0, '#f2f2f2'); grad.addColorStop(1, '#bdbdbd');
    c.fillStyle = grad; c.fillRect(0, 0, 240, 300);
    c.fillStyle = '#7a7a7a';
    c.beginPath(); c.moveTo(120, 30); c.lineTo(215, 150); c.lineTo(120, 270); c.lineTo(25, 150); c.closePath(); c.fill();
    c.fillStyle = '#151515';
    c.beginPath(); c.arc(120, 150, 52, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#d0d0d0';
    c.beginPath(); c.arc(120, 150, 22, 0, Math.PI * 2); c.fill();
    return cv;
  }
  J.imgSample.addEventListener('click', function () { useImage(sampleCanvas(), 'sample'); });

  J.imgApply.addEventListener('click', applyImage);
  J.imgEnds.addEventListener('change', function () { syncPicks(); applyImage(); });
  J.imgPicks.addEventListener('change', function () { J.imgAspect.checked = false; applyImage(); });
  J.imgAspect.addEventListener('change', function () { syncPicks(); applyImage(); });
  J.imgMethod.addEventListener('change', function () { buildToneSelects(); applyImage(); });
  J.imgTones.addEventListener('change', function () { buildToneSelects(); applyImage(); });
  J.imgStretch.addEventListener('change', applyImage);
  J.imgInvert.addEventListener('change', applyImage);
  J.imgBind.addEventListener('change', applyImage);
  J.imgTarget.addEventListener('change', applyImage);
  buildToneSelects();

  // A link pasted into an open tab (or back/forward) changes only the hash.
  window.addEventListener('hashchange', function () {
    if (location.hash === lastHash) return;
    if (readHash()) {
      parseMessages = { errors: [], warnings: [] };
      writeSettingsToControls();
      render();
    }
  });

  // --------------------------------------------------------------- boot

  readHash();
  writeSettingsToControls();
  render();

  // Test hook (used by tests/app.html smoke checks; harmless otherwise).
  window.WeaveApp = { state: state, current: current, setCell: setCell, fromJSON: fromJSON, toJSON: toJSON, render: render,
    useImage: useImage, sampleCanvas: sampleCanvas, bindState: function () { return bindState; } };
})();
