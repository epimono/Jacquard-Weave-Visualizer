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
  // The unit window is always the flat drawdown; the repeat is woven or silk.
  function repeatStyleOr(v, dflt) { return v === 'woven' || v === 'silk' ? v : dflt; }
  // Repeat cell size (px) each style starts with: silk is finely set, so its threads start small.
  var STYLE_REPEAT_CELL = { woven: 12, silk: 2 };
  // Largest repeat cell (slider max) for each style: silk is fine thread, 1–5 px.
  var STYLE_REPEAT_MAX = { woven: 40, silk: 5 };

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
    // Colour gradients: when mode is not 'none' the system fades through its colours
    // A, B, C… in list order (the colour order is not used). 'mix' = thread-mix
    // dégradé (solid colours, changing proportions); 'smooth' = blended colours.
    warpGradient: { mode: 'none', length: 48, mirror: false },
    weftGradient: { mode: 'none', length: 48, mirror: false },
    unitCell: 24,
    repeatCell: 2,        // repeat cell size; with repeatFit, the largest it may be
    repeatFit: true,      // shrink the repeat cell so the whole width of the piece fits the window
    unitStyle: 'flat',
    repeatStyle: 'silk',
    cover: 86,            // vinyl strip width, % of thread spacing (woven vinyl style)
    repeatMode: 'units',       // 'threads': repeat window is ends × picks; 'units': nx × ny weave units
    ends: 48,
    picks: 48,
    nx: 24,               // 24 × 24 units of the default 2 × 2 plain weave = 48 × 48 threads
    ny: 24,
    showBorders: false,
    showGrid: false,
    floatLimit: 6,       // longest allowed float (float control)
    // Supplementary pattern weft (see js/brocade.js). motif: 0/1 matrix, 1 = pattern on the face.
    brocade: null,
    showFloats: true,    // outline floats longer than the limit in the unit
    // Look and analysis views (see PROJECT.md "Visual effects"):
    side: 'face',        // which side of the cloth both windows show ('face' | 'back')
    light: 45,           // light direction in degrees (0 = from the top); 45 = neutral
    texture: 'none',     // yarn texture: 'none' | 'twist' | 'strands'
    weftSpacing: 100,    // pick spacing as % of end spacing (repeat window)
    overlay: 'none'      // unit overlay: 'none' | 'floats' | 'regions'
  };
  var LOOK_DEFAULTS = { side: 'face', light: 45, texture: 'none', weftSpacing: 100, overlay: 'none' };
  var TEXTURES = { none: 'n', twist: 't', strands: 's' };
  var OVERLAYS = { none: 'n', floats: 'f', regions: 'r' };
  function keyOf(map, code) { for (var k in map) if (map[k] === code) return k; return null; }

  // The brocade's face/back view follows state.side (kept in b.view for older files).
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
  /**
   * Like $, but a control missing from the page (e.g. an old cached index.html with a
   * newer app.js) becomes a detached stand-in, so the rest of the app still starts
   * instead of stopping at the first addEventListener on null.
   */
  function control(id) {
    var e = $(id);
    if (e) return e;
    if (window.console) console.warn('Jacquard Weave Visualizer: control #' + id + ' is missing from the page; reload to update.');
    return document.createElement('div');
  }
  var el = {};
  ['picks', 'preset', 'addPick', 'removePick', 'invert', 'messages', 'width', 'autoWidth',
   'oneMeans', 'warpColors', 'addWarpColor', 'removeWarpColor', 'warpOrder',
   'weftColors', 'addWeftColor', 'removeWeftColor', 'weftOrder',
   'warpGradient', 'warpGradOptions', 'warpGradLength', 'warpGradMirror',
   'weftGradient', 'weftGradOptions', 'weftGradLength', 'weftGradMirror', 'unitCell', 'repeatCell', 'repeatFit', 'repeatCellValue', 'nx', 'ny', 'repeatMode', 'sizeLabel', 'showBorders', 'showGrid',
   'floatLimit', 'showFloats', 'bindFloats', 'undoBind', 'floatStatus',
   'brOn', 'brOptions', 'brMotif', 'brPreset', 'brMode', 'brRatio', 'brTie', 'brStep', 'brColor', 'brEdit',
   'unitCellShown', 'repeatCellShown', 'coverShown', 'side', 'light', 'lightValue', 'spinLight', 'texture', 'weftSpacing', 'weftSpacingValue',
   'overlay', 'overlayLegend', 'hoverInfo', 'crossPick', 'crossEnd', 'undoEdit', 'redoEdit',
   'repeatStyle', 'cover', 'palette',
   'saveJson', 'loadJson', 'copyLink', 'unitView', 'analysis', 'repeatView', 'repeatInfo',
   'exportUnit', 'exportRepeat'].forEach(function (id) { el[id] = control(id); });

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

  var GRADIENT_MODES = { none: 1, mix: 1, smooth: 1 };
  var GRADIENT_CODE = { mix: 'm', smooth: 's' };

  /** A gradient setting from saved data, with defaults and limits applied. */
  function gradientFrom(o) {
    o = o || {};
    return {
      mode: GRADIENT_MODES[o.mode] ? o.mode : 'none',
      length: clampInt(o.length || 48, 2, Core.MAX_GRADIENT),
      mirror: !!o.mirror
    };
  }

  /** Per-thread colours of a gradient through the colour list (A → B → …). */
  function gradientColors(list, g) {
    if (g.mode === 'mix') {
      return Core.gradientMix(list.length, g.length, g.mirror).map(function (i) { return list[i]; });
    }
    return Core.gradientPositions(g.length, g.mirror).map(function (t) {
      var seg = Core.gradientSegment(t, list.length);
      return Render.mix(list[seg.s], list[seg.s + 1], seg.u);
    });
  }

  /** Per-thread colours (cyclic list) of a system, from its colour list and order (or gradient). */
  function colorSequence(sys) {
    var list = state[sys.key + 'Colors'], g = state[sys.key + 'Gradient'];
    if (g.mode !== 'none') {
      if (list.length < 2) {
        return { colors: list.slice(0, 1), errors: [sys.label + ' gradient needs at least two colours (use +).'] };
      }
      return { colors: gradientColors(list, g), errors: [] };
    }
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
    // The repeat cell slider's range follows the style.
    var cellMax = STYLE_REPEAT_MAX[state.repeatStyle] || 40;
    if (+el.repeatCell.max !== cellMax) el.repeatCell.max = cellMax;
    if (state.repeatCell > cellMax) state.repeatCell = cellMax;
    if (+el.repeatCell.value !== state.repeatCell) el.repeatCell.value = state.repeatCell;
    // Sliders show their value as they move.
    el.unitCellShown.textContent = state.unitCell + ' px';
    el.repeatCellShown.textContent = state.repeatCell + ' px';
    el.coverShown.textContent = state.cover + ' %';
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
      current.layout = null; current.unitSvg = current.repeatSvg = ''; current.unitOpts = null;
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
    current.weftColors = weft.colors;
    var overlay = overlayModel(disp.matrix);
    var moved = disp.tiled || disp.back;   // the ground unit's coordinates no longer apply
    current.longFloats = longFloats;
    current.unitOpts = {
      cell: state.unitCell, warpColors: disp.warpColors, weftColors: weft.colors, values: shown,
      style: state.unitStyle, cover: state.cover / 100, light: state.light, texture: state.texture,
      // Float outlines and binding dots refer to the ground unit; hidden while it is tiled or turned over.
      longFloats: state.showFloats && !moved ? longFloats : null,
      bound: moved ? [] : bindState.points,
      brocade: disp.rows ? { rows: disp.rows, color: state.brocade.color } : null,
      cellOverlay: overlay
    };

    current.repeatOpts = {
      cell: state.repeatCell, warpColors: disp.warpColors, weftColors: weft.colors, brocade: current.unitOpts.brocade,
      nx: state.nx, ny: state.ny,
      ends: state.repeatMode === 'threads' ? state.ends : 0,
      picks: state.repeatMode === 'threads' ? state.picks : 0,
      showBorders: state.showBorders, showGrid: state.showGrid,
      style: state.repeatStyle, cover: state.cover / 100, light: state.light, texture: state.texture,
      weftSpacing: state.weftSpacing / 100
    };
    current.repeatEnds = state.repeatMode === 'threads' ? state.ends : DW * state.nx;
    current.repeatOpts.cell = fittedRepeatCell();
    drawViews();
    el.repeatInfo.textContent = repeatSizeText(DW, DH) +
      fullRepeatText(warp.colors.length > 1 && colourRepeatX <= Render.MAX_TILE_ROWS ? colourRepeatX : 0,
                     weft.colors.length > 1 && colourRepeat <= Render.MAX_TILE_ROWS ? colourRepeat : 0);

    renderAnalysis(built.matrix);
    if (disp.info) el.analysis.insertAdjacentHTML('beforeend', brocadeAnalysisHTML(disp));
    if (disp.back) {
      el.analysis.insertAdjacentHTML('afterbegin', '<div class="msg warn">Showing the back of the cloth ' +
        '(turned over left to right). The analysis describes the face; clicks do not edit the back.</div>');
    }
    renderInspector();
    updateHistoryButtons();
    updateHash();
  }

  /**
   * Build both SVGs from the options render() prepared. Light and texture changes only
   * call this (no re-analysis), so the light can be turned smoothly.
   */
  function drawViews() {
    if (!current.unitOpts) return;
    current.unitOpts.light = current.repeatOpts.light = state.light;
    var u = Render.unitSVG(current.disp.matrix, current.unitOpts);
    current.unitSvg = u.svg;
    current.layout = u.layout;
    el.unitView.innerHTML = u.svg;
    current.repeatSvg = Render.repeatSVG(current.disp.matrix, current.repeatOpts);
    el.repeatView.innerHTML = current.repeatSvg;
    showHighlight();
  }

  /**
   * Repeat cell size actually used: the slider value, or — with "fit width" on — smaller,
   * so the full width of the piece fits the repeat window without scrolling (≥ 1 px).
   */
  function fittedRepeatCell() {
    var cell = state.repeatCell;
    if (state.repeatFit && current.repeatEnds) {
      var avail = el.repeatView.clientWidth - 16;      // minus the 8 px padding each side
      if (avail > 0) cell = Math.max(1, Math.min(cell, Math.floor(avail / current.repeatEnds)));
    }
    el.repeatCellValue.textContent = cell < state.repeatCell ? 'now ' + cell + ' px (slider max ' + state.repeatCell + ')' : '';
    return cell;
  }

  // The window width changes the fitted size: redraw only when it actually changes.
  function refitRepeat() {
    if (!current.repeatOpts) return;
    var cell = fittedRepeatCell();
    if (cell !== current.repeatOpts.cell) { current.repeatOpts.cell = cell; drawViews(); }
  }
  // Watch the repeat window's own width, so anything that changes it refits: the
  // window, the controls column being hidden or shown, a scrollbar coming and going.
  var resizeTimer = null, lastRepeatWidth = 0;
  function scheduleRefit() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(refitRepeat, 120);
  }
  if (window.ResizeObserver) {
    new ResizeObserver(function () {
      var w = el.repeatView.clientWidth;
      if (w !== lastRepeatWidth) { lastRepeatWidth = w; scheduleRefit(); }
    }).observe(el.repeatView);
  } else {
    window.addEventListener('resize', scheduleRefit);
  }

  // ------------------------------------------------------- minimise the controls
  // The left column folds to a narrow strip; the choice is remembered on this computer.

  var SIDEBAR_KEY = 'jacquard-weave.sidebarCollapsed';
  var layoutEl = $('layout'), sidebarToggle = $('sidebarToggle');
  function setSidebar(collapsed, remember) {
    if (!layoutEl || !sidebarToggle) return;
    layoutEl.classList.toggle('sidebar-collapsed', collapsed);
    sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
    sidebarToggle.title = collapsed ? 'Show the controls' : 'Hide the controls to give the views the whole width';
    sidebarToggle.firstElementChild.textContent = collapsed ? '»' : '«';
    sidebarToggle.lastElementChild.textContent = collapsed ? 'Show controls' : 'Hide controls';
    if (remember) {
      try { localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0'); } catch (e) { /* storage off: not remembered */ }
    }
    refitRepeat();
    // Some browsers (Safari) settle the new column width only after a frame or two: refit again then.
    requestAnimationFrame(function () { requestAnimationFrame(refitRepeat); });
    setTimeout(refitRepeat, 250);
  }
  // Left-column cards fold to their heading. All but the first (Picks) and the last
  // (File) start folded on every visit; a click on the heading opens or closes one.
  (function () {
    var cards = Array.prototype.slice.call(document.querySelectorAll('.controls > section.card'));
    cards.forEach(function (card, i) {
      var h2 = card.querySelector(':scope > h2');
      if (!h2) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'card-fold';
      while (h2.firstChild) btn.appendChild(h2.firstChild);
      h2.appendChild(btn);
      var set = function (folded) {
        card.classList.toggle('folded', folded);
        btn.setAttribute('aria-expanded', String(!folded));
        btn.title = folded ? 'Show this card' : 'Fold this card';
      };
      set(i !== 0 && i !== cards.length - 1);
      btn.addEventListener('click', function () { set(!card.classList.contains('folded')); });
    });
  })();

  if (sidebarToggle) {
    sidebarToggle.addEventListener('click', function () {
      setSidebar(!layoutEl.classList.contains('sidebar-collapsed'), true);
    });
    var storedSidebar = null;
    try { storedSidebar = localStorage.getItem(SIDEBAR_KEY); } catch (e) { /* ignore */ }
    if (storedSidebar === '1') setSidebar(true, false);
  }

  // ------------------------------------------------------- analysis overlays

  // Heat map: one hue, light → dark as floats get longer (sequential blue ramp).
  var HEAT = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
  // Regions: a fixed hue per structure family; the weft-faced twin of a warp-faced
  // structure shares its hue and is hatched, so no more than six hues are needed.
  var REGION_STYLE = {
    'warp-satin5': ['#257de0', false], 'weft-sateen5': ['#257de0', true],
    'twill31': ['#f47230', false], 'twill13': ['#f47230', true],
    'twill21': ['#00b894', false], 'twill12': ['#00b894', true],
    'twill22': ['#f2a600', false], 'plain': ['#ee7fac', false], 'basket22': ['#008a17', false]
  };
  var overlayCache = { key: '', data: null };

  /** Heat-map step for a float length: 1 → lightest, limit+1 and longer → darkest. */
  function heatStep(len, limit) {
    if (len === Infinity || len > limit) return HEAT.length - 1;
    return Math.min(HEAT.length - 2, Math.round((len - 1) / Math.max(1, limit - 1) * (HEAT.length - 2)));
  }

  /** Cell grid + styles for the unit overlay, and the legend under the unit. */
  function overlayModel(m) {
    var kind = state.overlay;
    current.floatLengths = Core.faceFloatLengths(m);
    if (kind === 'none' || !m.length) { el.overlayLegend.innerHTML = ''; current.regions = null; return null; }
    if (kind === 'floats') {
      current.regions = null;
      var styles = {}, grid = current.floatLengths.map(function (row) {
        return row.map(function (len) { return heatStep(len, state.floatLimit); });
      });
      HEAT.forEach(function (c, i) { styles[i] = { fill: c }; });
      var lim = state.floatLimit, items = [];
      for (var L = 1; L <= lim; L++) {
        if (lim > 8 && L > 2 && L < lim - 1 && L % 2) continue;   // keep the legend short
        items.push([HEAT[heatStep(L, lim)], String(L)]);
      }
      items.push([HEAT[HEAT.length - 1], '> ' + lim + ' or ∞']);
      el.overlayLegend.innerHTML = '<span class="hint">Float length at each cell (warp floats where warp is up, weft floats elsewhere):</span> ' +
        items.map(function (it) { return legendItem(it[0], false, it[1]); }).join('');
      return { grid: grid, styles: styles, opacity: 0.85 };
    }
    var key = m.map(function (row) { return row.join(''); }).join('|');
    if (overlayCache.key !== key) overlayCache = { key: key, data: Jq.detectRegions(m) };
    var R = overlayCache.data;
    current.regions = R.grid;
    var rs = {}, total = m.length * m[0].length;
    Jq.STRUCTURES.forEach(function (st, i) { rs[i] = { fill: REGION_STYLE[st.id][0], hatch: REGION_STYLE[st.id][1] }; });
    var found = Jq.STRUCTURES.map(function (st, i) { return [st, R.counts[i]]; }).filter(function (x) { return x[1]; })
      .sort(function (a, b) { return b[1] - a[1]; });
    var pct = function (n) { var p = n / total * 100; return p < 1 ? '<1 %' : Math.round(p) + ' %'; };
    el.overlayLegend.innerHTML = '<span class="hint">Weave regions (library structures found in windows of at least 4 × 4):</span> ' +
      found.map(function (x) { var st = REGION_STYLE[x[0].id]; return legendItem(st[0], st[1], x[0].name + ' ' + pct(x[1])); }).join('') +
      (R.none ? legendItem(null, false, 'other / none ' + pct(R.none)) : '');
    return { grid: R.grid, styles: rs, opacity: 0.8 };
  }

  function legendItem(color, hatch, text) {
    var sw = color ? '<i class="sw' + (hatch ? ' hatch' : '') + '" style="background-color:' + color + '"></i>'
      : '<i class="sw none"></i>';
    return '<span class="legend-item">' + sw + Render.escape(text) + '</span>';
  }

  // ----------------------------------------------- hover: highlight + cross-section

  var hover = null;   // { r, c } in the displayed matrix

  /** Thread highlight in the unit window (DOM overlay, not part of the exported SVG). */
  function showHighlight() {
    [el.unitView, el.repeatView].forEach(function (box) {
      var old = box.querySelector('g.hover-hl');
      if (old) old.remove();
    });
    if (!hover || !current.layout) return;
    var NS = 'http://www.w3.org/2000/svg';
    var add = function (svg, rects) {
      if (!svg) return;
      var g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'hover-hl');
      g.setAttribute('pointer-events', 'none');
      rects.forEach(function (a) {
        var r = document.createElementNS(NS, 'rect');
        ['x', 'y', 'width', 'height'].forEach(function (k, i) { r.setAttribute(k, a[i]); });
        r.setAttribute('fill', '#fff'); r.setAttribute('fill-opacity', a[4]);
        r.setAttribute('stroke', '#e0457b'); r.setAttribute('stroke-width', a[5]);
        g.appendChild(r);
      });
      svg.appendChild(g);
    };
    var L = current.layout, x0 = L.x0, y0 = L.y0, cl = L.cell;
    add(el.unitView.querySelector('svg'), [
      [x0, y0 + hover.r * cl, L.W * cl, cl, 0.12, 1.5],
      [x0 + hover.c * cl, y0, cl, L.H * cl, 0.12, 1.5],
      [x0 + hover.c * cl, y0 + hover.r * cl, cl, cl, 0, 2.5]
    ]);
  }

  function renderInspector() {
    var m = current.disp && current.disp.matrix;
    if (!m || !m.length || !hover || hover.r >= m.length || hover.c >= m[0].length) {
      hover = null;
      el.hoverInfo.textContent = 'Point at the unit to see one pick and one end from the side.';
      el.crossPick.innerHTML = el.crossEnd.innerHTML = '';
      return;
    }
    var r = hover.r, c = hover.c, H = m.length, W = m[0].length;
    var col = m.map(function (row) { return row[c]; });
    var runs = function (arr, v) {
      var best = 0;
      Core.cyclicRuns(arr).forEach(function (x) { if (x.value === v) best = Math.max(best, x.length >= arr.length ? Infinity : x.length); });
      return best;
    };
    var up = m[r][c] === 1, len = current.floatLengths[r][c];
    var fmt = function (n) { return n === Infinity ? '∞' : String(n); };
    var region = current.regions ? current.regions[r][c] : null;
    var side = current.disp.back ? 'back, ' : '';
    el.hoverInfo.textContent = 'Pick ' + (r + 1) + ', end ' + (c + 1) + ' (' + side + 'as shown): ' +
      (up ? 'warp' : 'weft') + ' on top, in a ' + (up ? 'warp' : 'weft') + ' float of ' + fmt(len) + '. ' +
      'Longest in this pick: weft ' + fmt(runs(m[r], 0)) + ', warp ' + fmt(runs(m[r], 1)) + '. ' +
      'Longest in this end: warp ' + fmt(runs(col, 1)) + ', weft ' + fmt(runs(col, 0)) + '.' +
      (region !== null ? ' Region: ' + (region >= 0 ? Jq.STRUCTURES[region].name : 'other') + '.' : '');
    var cell = Math.max(8, Math.min(22, Math.floor(640 / Math.max(W, H))));
    var weftCol = current.weftColors[r % current.weftColors.length];
    var warpCols = current.disp.warpColors;
    var endCol = warpCols[c % warpCols.length];
    // Pick: the weft goes over an end where the cell is weft-up (0).
    el.crossPick.innerHTML = Render.crossSectionSVG(m[r].map(function (x) { return 1 - x; }), {
      cell: cell, color: weftCol, mark: c,
      crossColors: m[r].map(function (_, k) { return warpCols[k % warpCols.length]; }),
      label: 'Pick ' + (r + 1) + ' seen from the side (front of the cloth up); circles are the ends'
    });
    el.crossEnd.innerHTML = Render.crossSectionSVG(col, {
      cell: cell, color: endCol, mark: r,
      crossColors: col.map(function (_, k) { return current.weftColors[k % current.weftColors.length]; }),
      label: 'End ' + (c + 1) + ' seen from the side, pick 1 on the left; circles are the picks'
    });
  }

  function setHover(hit) {
    if (!hit || (hover && hover.r === hit.r && hover.c === hit.c)) return;
    hover = hit;
    renderInspector();
    showHighlight();
  }
  el.unitView.addEventListener('pointermove', function (evt) { setHover(cellAt(evt)); });

  /**
   * What the windows show: the ground alone, or (brocade on) the ground tiled to the
   * brocade unit with pattern-weft rows; either seen from the face or the back.
   */
  function displayModel(ground, warpColors, msgs) {
    var b = state.brocade;
    var out = { matrix: ground, rows: null, warpColors: warpColors, tiled: false, back: false, info: null };
    if (b.on && ground.length) {
      var B = Brocade.build(ground, b.motif, b);
      if (B.error) msgs.push(['error', B.error]);
      else {
        out = { matrix: B.matrix, rows: B.rows, warpColors: warpColors, tiled: true, back: false,
          info: Brocade.analyze(B.rows), unitW: B.unitW, unitH: B.unitH };
      }
    }
    if (state.side === 'back' && ground.length) {
      // Widen to the full warp-colour repeat first so the mirrored colours stay exact.
      var len = warpColors.length, Wd = out.matrix[0].length, Cw = Render.tileRows(Wd, len), m = out.matrix, rows = out.rows;
      if (Cw > Wd) {
        m = m.map(function (row) { var o = []; for (var c = 0; c < Cw; c++) o.push(row[c % Wd]); return o; });
        rows = rows && rows.map(function (row) {
          if (!row) return null;
          var o = new Uint8Array(Cw); for (var c = 0; c < Cw; c++) o[c] = row[c % Wd]; return o;
        });
      }
      // The back: columns mirrored (turned over left↔right), every crossing swapped.
      var bv = Brocade.backView(m, rows || []);
      out.matrix = bv.matrix; out.rows = rows ? bv.rows : null; out.back = true;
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
    [SYSTEMS.warp, SYSTEMS.weft].forEach(function (sys) {
      state[sys.key + 'Gradient'] = gradientFrom({
        mode: el[sys.key + 'Gradient'].value,
        length: el[sys.key + 'GradLength'].value,
        mirror: el[sys.key + 'GradMirror'].checked
      });
      if (state[sys.key + 'Gradient'].mode !== 'none' && state[sys.key + 'Colors'].length < 2) {
        // A gradient needs somewhere to go: add a second colour.
        addColor(sys, true);
      }
    });
    writeGradientControls();
    state.unitCell = clampInt(el.unitCell.value, 4, 64);
    state.repeatCell = clampInt(el.repeatCell.value, 1, 64);
    state.repeatFit = el.repeatFit.checked;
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
    var newStyle = repeatStyleOr(el.repeatStyle.value, 'woven');
    if (newStyle !== state.repeatStyle) {
      // A new style starts at its own default cell size; the slider still moves it.
      state.repeatCell = STYLE_REPEAT_CELL[newStyle];
      el.repeatCell.value = state.repeatCell;
    }
    state.repeatStyle = newStyle;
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
    writeGradientControls();
    el.unitCell.value = state.unitCell;
    el.repeatCell.value = state.repeatCell;
    el.repeatFit.checked = state.repeatFit;
    writeRepeatSize();
    el.showBorders.checked = state.showBorders;
    el.showGrid.checked = state.showGrid;
    el.repeatStyle.value = state.repeatStyle;
    el.cover.value = state.cover;
    el.floatLimit.value = state.floatLimit;
    el.showFloats.checked = state.showFloats;
    writeBrocadeControls();
    writeLookControls();
    el.picks.value = valuesText();
  }

  function writeGradientControls() {
    [SYSTEMS.warp, SYSTEMS.weft].forEach(function (sys) {
      var g = state[sys.key + 'Gradient'];
      el[sys.key + 'Gradient'].value = g.mode;
      el[sys.key + 'GradLength'].value = g.length;
      el[sys.key + 'GradMirror'].checked = g.mirror;
      el[sys.key + 'GradOptions'].hidden = g.mode === 'none';
      // The order is not used while a gradient runs through the colours.
      el[sys.key + 'Order'].disabled = g.mode !== 'none';
    });
  }

  // ------------------------------------------------------------- look

  function writeLookControls() {
    el.side.value = state.side;
    el.light.value = state.light;
    el.lightValue.textContent = lightName(state.light);
    el.texture.value = state.texture;
    el.weftSpacing.value = state.weftSpacing;
    el.weftSpacingValue.textContent = state.weftSpacing + ' %';
    el.overlay.value = state.overlay;
  }

  function lightName(a) {
    var names = ['top', 'top right', 'right', 'bottom right', 'bottom', 'bottom left', 'left', 'top left'];
    return a + '° (from the ' + names[Math.round(((a % 360) + 360) % 360 / 45) % 8] + ')';
  }

  /** Look settings that only change the drawing (no re-analysis). */
  function readLight() {
    state.light = clampInt(el.light.value, 0, 359);
    el.lightValue.textContent = lightName(state.light);
    scheduleDraw();
    updateHash();
  }
  var drawPending = false;
  function scheduleDraw() {
    if (drawPending) return;
    drawPending = true;
    requestAnimationFrame(function () { drawPending = false; drawViews(); });
  }

  function readLook() {
    state.side = el.side.value === 'back' ? 'back' : 'face';
    state.brocade.view = state.side;
    state.texture = TEXTURES[el.texture.value] ? el.texture.value : 'none';
    state.weftSpacing = clampInt(el.weftSpacing.value, 50, 200);
    el.weftSpacingValue.textContent = state.weftSpacing + ' %';
    state.overlay = OVERLAYS[el.overlay.value] ? el.overlay.value : 'none';
    render();
  }
  ['side', 'texture', 'weftSpacing', 'overlay'].forEach(function (id) {
    el[id].addEventListener('input', readLook);
    el[id].addEventListener('change', readLook);
  });
  el.light.addEventListener('input', readLight);

  // "Turn the light": sweep the light round once, slowly enough to watch a damask flip.
  var spin = null;
  el.spinLight.addEventListener('click', function () {
    if (spin) { cancelAnimationFrame(spin.raf); spin = null; el.spinLight.textContent = 'Turn the light'; updateHash(); return; }
    el.spinLight.textContent = 'Stop';
    spin = { t0: performance.now(), a0: state.light, raf: 0 };
    var step = function (t) {
      if (!spin) return;
      var a = Math.round(spin.a0 + (t - spin.t0) / 8000 * 360);   // one turn in 8 s
      if (a - spin.a0 >= 360) { a = spin.a0; spin = null; el.spinLight.textContent = 'Turn the light'; }
      state.light = ((a % 360) + 360) % 360;
      el.light.value = state.light;
      el.lightValue.textContent = lightName(state.light);
      drawViews();
      if (spin) spin.raf = requestAnimationFrame(step); else updateHash();
    };
    spin.raf = requestAnimationFrame(step);
  });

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
    paint = { value: 1 - t.value, motif: t.motif, before: snapshot() };
    paintAt(t, paint.value);
  });
  el.unitView.addEventListener('pointermove', function (evt) {
    if (!paint) return;
    var hit = cellAt(evt);
    var t = hit && editTarget(hit);
    if (t && t.motif === paint.motif) paintAt(t, paint.value);
  });
  window.addEventListener('pointerup', function () {
    if (paint) recordEdit(paint.before);
    paint = null;
  });

  // ------------------------------------------------- undo / redo (unit edits)

  /**
   * History of click/drag edits in the unit: one step per stroke (pointer down → up).
   * A step holds the design before and after. Any other change to the picks or motif
   * (typing, a preset, an image…) makes the history stale; it is then dropped, so
   * undo never throws away work that was not a click edit.
   */
  var edits = { undo: [], redo: [] };
  var MAX_HISTORY = 200;

  function snapshot() {
    return { values: state.values.slice(), codeLengths: state.codeLengths && state.codeLengths.slice(),
      width: state.width, autoWidth: state.autoWidth, motif: state.brocade.motif };
  }
  function snapKey(sn) {
    return sn.values.join(',') + '|' + sn.width + sn.autoWidth + '|' + (sn.codeLengths || []).join(',') + '|' +
      matrixToCodes(sn.motif).join('.');
  }
  function recordEdit(before) {
    var after = snapshot();
    if (snapKey(before) === snapKey(after)) return;
    edits.undo.push({ before: before, after: after });
    if (edits.undo.length > MAX_HISTORY) edits.undo.shift();
    edits.redo = [];
    updateHistoryButtons();
  }
  /** True when the design is still what the last undo/redo step left; otherwise forget the edits. */
  function historyValid(expected) {
    if (expected && snapKey(expected) === snapKey(snapshot())) return true;
    edits = { undo: [], redo: [] };
    updateHistoryButtons();
    return false;
  }
  function restore(sn) {
    state.width = sn.width;
    state.autoWidth = sn.autoWidth;
    el.autoWidth.checked = sn.autoWidth;
    state.brocade.motif = sn.motif;
    brocadeErrors = [];
    el.brMotif.value = matrixToCodes(sn.motif).join('\n');
    parseMessages = { errors: [], warnings: [] };
    setValues(sn.values.slice(), { lengths: sn.codeLengths && sn.codeLengths.slice() });
  }
  function undoEdit() {
    var step = edits.undo[edits.undo.length - 1];
    if (!step || !historyValid(step.after)) return;
    edits.undo.pop();
    edits.redo.push(step);
    restore(step.before);
    updateHistoryButtons();
  }
  function redoEdit() {
    var step = edits.redo[edits.redo.length - 1];
    if (!step || !historyValid(step.before)) return;
    edits.redo.pop();
    edits.undo.push(step);
    restore(step.after);
    updateHistoryButtons();
  }
  function updateHistoryButtons() {
    // Stale edits (the design changed some other way) shows as nothing to undo.
    var top = edits.undo[edits.undo.length - 1] || null, next = edits.redo[edits.redo.length - 1] || null;
    var now = snapKey(snapshot());
    el.undoEdit.disabled = !(top && snapKey(top.after) === now);
    el.redoEdit.disabled = !(next && snapKey(next.before) === now);
  }
  el.undoEdit.addEventListener('click', undoEdit);
  el.redoEdit.addEventListener('click', redoEdit);
  // ⌘Z / Ctrl+Z undo; ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y redo — not while typing in a field.
  document.addEventListener('keydown', function (evt) {
    var tag = evt.target && evt.target.tagName;
    if (tag === 'TEXTAREA' || (tag === 'INPUT' && /^(text|number|search)$/.test(evt.target.type))) return;
    if (!(evt.metaKey || evt.ctrlKey) || evt.altKey) return;
    var k = evt.key.toLowerCase();
    if (k === 'z' && !evt.shiftKey) { evt.preventDefault(); undoEdit(); }
    else if ((k === 'z' && evt.shiftKey) || (k === 'y' && evt.ctrlKey)) { evt.preventDefault(); redoEdit(); }
  });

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
    b.edit = el.brEdit.value === 'motif' ? 'motif' : 'ground';
    render();
  }
  ['brOn', 'brMode', 'brRatio', 'brTie', 'brStep', 'brColor', 'brEdit'].forEach(function (id) {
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
    state.warpGradient = gradientFrom();
    state.weftGradient = gradientFrom();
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

  /** Add a colour. `quiet`: only change the state (the caller redraws). */
  function addColor(sys, quiet) {
    var list = state[sys.key + 'Colors'];
    if (list.length >= MAX_COLORS) return;
    var last = list[list.length - 1];
    var lighter = list.length % 2;
    if (quiet) {
      // A gradient's second colour: clearly different, lighter for a dark colour and darker for a light one.
      lighter = Render.hexToRgb(last).reduce(function (t, v) { return t + v; }, 0) < 384;
    }
    list.push(Render.mix(last, lighter ? '#ffffff' : '#000000', quiet ? 0.6 : 0.25));
    // A new colour is only useful once it is in the order; append it once.
    state[sys.key + 'Order'] = (state[sys.key + 'Order'].trim() || 'A') + ' ' + String.fromCharCode(64 + list.length);
    if (quiet) { buildSwatches(sys); el[sys.key + 'Order'].value = state[sys.key + 'Order']; return; }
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

  ['width', 'autoWidth', 'oneMeans', 'warpOrder', 'weftOrder',
   'warpGradient', 'warpGradLength', 'warpGradMirror', 'weftGradient', 'weftGradLength', 'weftGradMirror', 'unitCell', 'repeatCell', 'repeatFit',
   'nx', 'ny', 'repeatMode', 'showBorders', 'showGrid', 'repeatStyle', 'cover',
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

  /** Look settings from a JSON "view" object; missing fields take defaults. */
  function lookFrom(v, brocadeView) {
    state.side = v.side === 'back' || (!v.side && brocadeView === 'back') ? 'back' : 'face';
    state.brocade.view = state.side;
    state.light = typeof v.light === 'number' && isFinite(v.light) ? clampInt(v.light, 0, 359) : LOOK_DEFAULTS.light;
    state.texture = TEXTURES[v.texture] ? v.texture : 'none';
    state.weftSpacing = v.weftSpacing ? clampInt(v.weftSpacing, 50, 200) : 100;
    state.overlay = OVERLAYS[v.overlay] ? v.overlay : 'none';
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
        weft: state.weftColors[0], wefts: state.weftColors.slice(), weftOrder: state.weftOrder,
        warpGradient: Object.assign({}, state.warpGradient),
        weftGradient: Object.assign({}, state.weftGradient)
      },
      repeat: { mode: state.repeatMode, x: state.nx, y: state.ny, ends: state.ends, picks: state.picks, fit: state.repeatFit },
      style: { unit: state.unitStyle, repeat: state.repeatStyle, yarnWidth: state.cover },
      floats: { limit: state.floatLimit },
      brocade: {
        on: state.brocade.on, motif: matrixToCodes(state.brocade.motif), mode: state.brocade.mode,
        ratio: state.brocade.ratio, tie: state.brocade.tie, step: state.brocade.step,
        color: state.brocade.color, view: state.side
      },
      view: { side: state.side, light: state.light, texture: state.texture, weftSpacing: state.weftSpacing,
              overlay: state.overlay }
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
          state[sys.key + 'Gradient'] = gradientFrom(o.colors[sys.key + 'Gradient']);
        });
      }
      if (o.repeat) {
        if (o.repeat.x) state.nx = clampInt(o.repeat.x, 1, MAX_UNITS);
        if (o.repeat.y) state.ny = clampInt(o.repeat.y, 1, MAX_UNITS);
        if (o.repeat.ends) state.ends = clampInt(o.repeat.ends, 1, MAX_THREADS);
        if (o.repeat.picks) state.picks = clampInt(o.repeat.picks, 1, MAX_THREADS);
        // Files from before thread sizing only had x/y: keep showing them as units.
        state.repeatFit = o.repeat.fit !== false;
        state.repeatMode = o.repeat.mode === 'threads' ? 'threads' : (o.repeat.mode === 'units' || !o.repeat.ends ? 'units' : 'threads');
      }
      if (o.floats && o.floats.limit) state.floatLimit = clampInt(o.floats.limit, 3, 64);
      state.brocade = brocadeFrom(o.brocade);
      lookFrom(o.view || {}, state.brocade.view);
      if (o.style) {
        state.repeatStyle = repeatStyleOr(o.style.repeat, state.repeatStyle);
        state.repeatCell = STYLE_REPEAT_CELL[state.repeatStyle];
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
      // Gradients: ag (warp) / fg (weft) = <m|s><length>[r], r = there and back.
      [['ag', state.warpGradient], ['fg', state.weftGradient]].forEach(function (p) {
        var g = p[1];
        if (g.mode !== 'none') q.set(p[0], GRADIENT_CODE[g.mode] + g.length + (g.mirror ? 'r' : ''));
      });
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
      // Look: only what differs from the defaults.
      if (!state.repeatFit) q.set('rf', '0');
      if (state.side === 'back') q.set('sd', 'b');
      if (state.light !== LOOK_DEFAULTS.light) q.set('la', String(state.light));
      if (state.texture !== 'none') q.set('tx', TEXTURES[state.texture]);
      if (state.weftSpacing !== 100) q.set('ws', String(state.weftSpacing));
      if (state.overlay !== 'none') q.set('ov', OVERLAYS[state.overlay]);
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
    [['ag', 'warpGradient'], ['fg', 'weftGradient']].forEach(function (p) {
      var g = /^([ms])(\d+)(r?)$/.exec(q.get(p[0]) || '');
      state[p[1]] = gradientFrom(g ? { mode: g[1] === 'm' ? 'mix' : 'smooth', length: +g[2], mirror: g[3] === 'r' } : null);
    });
    var r = /^(\d+)x(\d+)$/.exec(q.get('r') || '');
    if (r) { state.nx = clampInt(r[1], 1, MAX_UNITS); state.ny = clampInt(r[2], 1, MAX_UNITS); state.repeatMode = 'units'; }
    var tt = /^(\d+)x(\d+)$/.exec(q.get('t') || '');
    if (tt) { state.ends = clampInt(tt[1], 1, MAX_THREADS); state.picks = clampInt(tt[2], 1, MAX_THREADS); state.repeatMode = 'threads'; }
    var st = /^([fws])([fws])(\d+)$/.exec(q.get('st') || '');
    if (st) {
      state.repeatStyle = repeatStyleOr(STYLES[st[2]], 'woven');
      state.repeatCell = STYLE_REPEAT_CELL[state.repeatStyle];
      state.cover = clampInt(st[3], 50, 100);
    }
    state.floatLimit = q.has('fl') ? clampInt(q.get('fl'), 3, 64) : 6;
    state.repeatFit = q.get('rf') !== '0';
    var br = /^([cd])(\d+)-(\d+)-(\d+)(-b)?$/.exec(q.get('br') || '');
    state.brocade = brocadeFrom(br ? {
      on: true, mode: br[1] === 'd' ? 'discontinuous' : 'continuous', ratio: +br[2], tie: +br[3], step: +br[4],
      view: br[5] ? 'back' : 'face', color: '#' + (q.get('bc') || ''),
      motif: q.has('bm') ? q.get('bm').split('.') : null
    } : null);
    brocadeErrors = [];
    lookFrom({
      side: q.get('sd') === 'b' ? 'back' : null,
      light: q.has('la') ? +q.get('la') : undefined,
      texture: keyOf(TEXTURES, q.get('tx')), weftSpacing: +q.get('ws') || 0,
      overlay: keyOf(OVERLAYS, q.get('ov'))
    }, state.brocade.view);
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
   'imgTones', 'imgStructs', 'imgStretch', 'imgInvert', 'imgBind', 'imgApply', 'imgStatus', 'imgTarget'].forEach(function (id) { J[id] = control(id); });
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
      state.repeatCell = clampInt(Math.floor(1000 / (w * 2)), 1, STYLE_REPEAT_CELL[state.repeatStyle]);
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
    state.repeatMode = 'units';
    state.nx = 2;
    state.ny = 2;
    state.repeatCell = clampInt(Math.floor(1000 / (w * 2)), 1, STYLE_REPEAT_CELL[state.repeatStyle]);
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

  // ------------------------------------------------- cellular automaton
  // After L. Taalman, "AutoScarf: The Scarf That Designs Itself" (Bridges 2026).
  // See js/automaton.js and PROJECT.md "Cellular automaton".

  var CA = window.WeaveAutomaton;
  var A = {};
  ['caPreset', 'caRule', 'caRuleText', 'caCells', 'caGens', 'caStart', 'caReroll', 'caCodeRow', 'caCode',
   'caEdges', 'caTarget', 'caBlock', 'caStructs', 'caLive', 'caOff', 'caTrim', 'caBind', 'caPreview', 'caApply',
   'caStatus'].forEach(function (id) { A[id] = control(id); });
  var caSeed = 1;

  fillStructureSelect(A.caLive, 'warp-satin5');
  fillStructureSelect(A.caOff, 'weft-sateen5');

  function caRuleDescription(n) {
    var named = CA.RULES.filter(function (r) { return r.number === n; })[0];
    if (named) return named.name + ': ' + named.text + '.';
    var live = [];
    for (var i = 7; i >= 0; i--) if ((n >> i) & 1) live.push(('00' + i.toString(2)).slice(-3));
    return 'Rule ' + n + ': live after ' + (live.length ? live.join(', ') : 'no neighbourhood') + ' (L C R).';
  }

  function caControls() {
    var n = clampInt(A.caRule.value, 0, 255);
    A.caPreset.value = CA.RULES.some(function (r) { return r.number === n; }) ? String(n) : '';
    A.caRuleText.textContent = caRuleDescription(n);
    A.caCodeRow.hidden = A.caStart.value !== 'custom';
    A.caReroll.hidden = A.caStart.value !== 'random' && A.caStart.value !== 'symmetric';
    A.caStructs.hidden = A.caTarget.value !== 'structures';
    A.caBind.parentNode.hidden = A.caTarget.value === 'motif';
    A.caStructs.querySelector('.ca-live').style.background = toneColor(A.caLive.value);
    A.caStructs.querySelector('.ca-off').style.background = toneColor(A.caOff.value);
  }

  function drawCaPreview(rows) {
    var m = CA.toMatrix(rows, 1), h = m.length, w = h ? m[0].length : 0;
    var cv = A.caPreview;
    if (!w) { cv.hidden = true; return; }
    var scale = Math.max(1, Math.floor(240 / Math.max(w, h)));
    cv.width = w; cv.height = h;
    cv.style.width = (w * scale) + 'px';
    cv.style.height = (h * scale) + 'px';
    var ctx = cv.getContext('2d'), data = ctx.createImageData(w, h);
    var on = Render.hexToRgb(A.caTarget.value === 'structures' ? toneColor(A.caLive.value) : state.warpColors[0]);
    var off = Render.hexToRgb(A.caTarget.value === 'structures' ? toneColor(A.caOff.value) : state.weftColors[0]);
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
      var rgb = m[r][c] ? on : off, i = (r * w + c) * 4;
      data.data[i] = rgb[0]; data.data[i + 1] = rgb[1]; data.data[i + 2] = rgb[2]; data.data[i + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
    cv.hidden = false;
  }

  function applyAutomaton() {
    caControls();
    var target = A.caTarget.value;
    var b = target === 'direct' ? 1 : clampInt(A.caBlock.value, 1, 16);
    var maxCells = Math.max(3, Math.floor(MAX_WIDTH / b));
    var cells = clampInt(A.caCells.value, 3, Math.min(CA.MAX_CELLS, maxCells));
    var gens = clampInt(A.caGens.value, 1, Math.max(1, Math.floor(MAX_PICKS / b)));
    A.caCells.value = cells; A.caGens.value = gens;
    var run = CA.run({
      rule: clampInt(A.caRule.value, 0, 255), cells: cells, generations: gens,
      start: A.caStart.value, code: A.caCode.value, seed: caSeed, edges: A.caEdges.value
    });
    var rows = run.rows, cyc = run.cycle, trimmed = false;
    if (A.caTrim.checked && cyc && cyc.period * b <= MAX_PICKS) {
      rows = rows.slice(cyc.start, cyc.start + cyc.period);
      trimmed = true;
    }
    drawCaPreview(rows);
    var cellsM = CA.toMatrix(rows, b);
    var note = cyc ? ' Repeats every ' + cyc.period + ' generation' + (cyc.period > 1 ? 's' : '') +
      (cyc.start ? ' after the first ' + cyc.start : '') + (trimmed ? '; weaving one repeat, so it tiles with no seam.' : '.')
      : ' No repeat within ' + gens + ' generations.';
    var all = cellsM.every(function (row) { return row.every(function (x) { return x === cellsM[0][0]; }); });
    if (all) note += ' Every cell is ' + (cellsM[0][0] ? 'live' : 'off') + ': try another rule or start.';
    var res = applyCells(cellsM, { target: target, live: A.caLive.value, off: A.caOff.value,
      bind: A.caBind.checked, label: 'Cellular automaton: added' });
    A.caStatus.textContent = res.size + '.' + note + res.note;
  }

  /**
   * A 0/1 cell matrix (1 = live) becomes the design, as the cellular automaton and
   * OEIS cards both use it. opts: { target: 'structures' | 'direct' | 'motif',
   * live, off (structure ids for 'structures'), bind (add binding points), label }.
   * Returns { size: "W ends × H picks", note } for the card's status line.
   */
  function applyCells(cellsM, opts) {
    var w = cellsM[0].length, h = cellsM.length, size = w + ' ends × ' + h + ' picks';
    // Two repeats across and down: as 2 × 2 weave units for a design; in threads for a
    // brocade motif, whose size is not the unit's.
    var fitRepeat = function (motif) {
      if (motif) {
        state.repeatMode = 'threads';
        state.ends = Math.min(MAX_THREADS, w * 2);
        state.picks = Math.min(MAX_THREADS, h * 2);
      } else {
        state.repeatMode = 'units';
        state.nx = 2;
        state.ny = 2;
      }
      state.repeatCell = clampInt(Math.floor(1000 / (w * 2)), 1, STYLE_REPEAT_CELL[state.repeatStyle]);
    };
    if (opts.target === 'motif') {
      state.brocade.motif = cellsM;
      state.brocade.on = true;
      brocadeErrors = [];
      fitRepeat(true);
      writeSettingsToControls();
      render();
      return { size: 'Brocade motif ' + size, note: '' };
    }
    var m = opts.target === 'structures'
      ? Jq.structureMap(Uint8Array.from([].concat.apply([], cellsM).map(function (x) { return x ? 0 : 1; })), w, h,
          [opts.live, opts.off])
      : cellsM;
    state.autoWidth = false;
    state.width = w;
    state.unitCell = clampInt(Math.floor(720 / w), 6, 24);
    fitRepeat();
    parseMessages = { errors: [], warnings: [] };
    writeSettingsToControls();
    var raw = valuesFromMatrix(m);
    setValues(raw);
    if (opts.bind && Core.findLongFloats(current.matrix, state.floatLimit).length > 0) bindCurrent(raw, opts.label);
    return { size: size, note: opts.target === 'direct' ? ' Live cells lift the warp; large off or live areas float unless bound.' : '' };
  }

  /** Fill a structure <select> with the weave library. */
  function fillStructureSelect(sel, value) {
    Jq.STRUCTURES.forEach(function (st) {
      var o = document.createElement('option');
      o.value = st.id;
      o.textContent = st.name + ' — ' + Math.round(st.cover * 100) + '% warp';
      sel.appendChild(o);
    });
    sel.value = value;
  }

  A.caPreset.addEventListener('change', function () {
    if (A.caPreset.value) A.caRule.value = A.caPreset.value;
    else { A.caRule.focus(); }
    applyAutomaton();
  });
  A.caReroll.addEventListener('click', function () { caSeed = (caSeed * 1103515245 + 12345) >>> 0 || 1; applyAutomaton(); });
  A.caApply.addEventListener('click', applyAutomaton);
  ['caRule', 'caCells', 'caGens', 'caStart', 'caCode', 'caEdges', 'caTarget', 'caBlock', 'caLive', 'caOff',
   'caTrim', 'caBind'].forEach(function (id) { A[id].addEventListener('change', applyAutomaton); });
  caControls();

  // ------------------------------------------------------------- OEIS sequences
  // Each term of an integer sequence is one pick, written in binary (see js/oeis.js).
  // Terms are fetched from oeis.org only when asked (Get), or typed/pasted.

  var OE = window.WeaveOEIS;
  var Q = {};
  ['oeSuggest', 'oeId', 'oeGet', 'oeInfo', 'oeTerms', 'oeRule', 'oeOffset', 'oeFrom', 'oeCount', 'oeLayout', 'oeMirror', 'oeTarget', 'oeBlock',
   'oeStructs', 'oeLive', 'oeOff', 'oeBind', 'oePreview', 'oeApply', 'oeStatus'].forEach(function (id) { Q[id] = control(id); });
  fillStructureSelect(Q.oeLive, 'warp-satin5');
  fillStructureSelect(Q.oeOff, 'weft-sateen5');
  OE.SUGGESTIONS.forEach(function (sg) {
    var o = document.createElement('option');
    o.value = sg.id;
    o.textContent = sg.id + ' · ' + sg.name;
    Q.oeSuggest.appendChild(o);
  });

  function oeControls() {
    Q.oeStructs.hidden = Q.oeTarget.value !== 'structures';
    Q.oeStructs.querySelector('.ca-live').style.background = toneColor(Q.oeLive.value);
    Q.oeStructs.querySelector('.ca-off').style.background = toneColor(Q.oeOff.value);
    Q.oeBind.parentNode.hidden = Q.oeTarget.value === 'motif';
  }

  function setOeInfo(id, name) {
    Q.oeInfo.innerHTML = '';
    if (!id) return;
    var a = document.createElement('a');
    a.href = 'https://oeis.org/' + id;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = id;
    Q.oeInfo.appendChild(a);
    Q.oeInfo.appendChild(document.createTextNode(name ? ': ' + name : ''));
  }

  var oeRequest = 0;
  function fetchSequence(idText) {
    var id = OE.normalizeId(idText);
    if (!id) { Q.oeStatus.textContent = 'Type an A-number such as A001317.'; return; }
    Q.oeId.value = id;
    var ticket = ++oeRequest;
    Q.oeGet.disabled = true;
    Q.oeStatus.textContent = 'Getting ' + id + ' from oeis.org…';
    fetch(OE.searchUrl(id)).then(function (r) {
      if (!r.ok) throw new Error('oeis.org answered ' + r.status);
      return r.json();
    }).then(function (json) {
      if (ticket !== oeRequest) return;
      var seq = OE.fromJSON(json);
      if (!seq) { Q.oeStatus.textContent = 'oeis.org has no sequence ' + id + '.'; return; }
      setOeInfo(seq.id, seq.name);
      Q.oeTerms.value = seq.terms.split(',').join(', ');
      var sg = OE.SUGGESTIONS.filter(function (x) { return x.id === seq.id; })[0];
      if (sg) { Q.oeLayout.value = sg.layout; Q.oeMirror.checked = sg.layout === 'numbers'; }
      Q.oeRule.value = sg ? sg.rule : '';
      Q.oeOffset.value = seq.offset;
      Q.oeFrom.value = 1;
      Q.oeCount.value = '';
      applySequence();
    }).catch(function (e) {
      if (ticket !== oeRequest) return;
      Q.oeStatus.textContent = 'Could not reach oeis.org (' + e.message + '). You can paste the terms instead.';
    }).then(function () { if (ticket === oeRequest) Q.oeGet.disabled = false; });
  }

  function drawOePreview(rows) {
    var h = rows.length, w = h ? rows[0].length : 0, cv = Q.oePreview;
    if (!w) { cv.hidden = true; return; }
    var scale = Math.max(1, Math.floor(240 / Math.max(w, h)));
    cv.width = w; cv.height = h;
    cv.style.width = (w * scale) + 'px';
    cv.style.height = (h * scale) + 'px';
    var ctx = cv.getContext('2d'), data = ctx.createImageData(w, h);
    var structures = Q.oeTarget.value === 'structures';
    var on = Render.hexToRgb(structures ? toneColor(Q.oeLive.value) : state.warpColors[0]);
    var off = Render.hexToRgb(structures ? toneColor(Q.oeOff.value) : state.weftColors[0]);
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
      var rgb = rows[r][c] ? on : off, i = (r * w + c) * 4;
      data.data[i] = rgb[0]; data.data[i + 1] = rgb[1]; data.data[i + 2] = rgb[2]; data.data[i + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
    cv.hidden = false;
  }

  function applySequence() {
    oeControls();
    var p = OE.parseTerms(Q.oeTerms.value);
    if (p.errors.length) { Q.oeStatus.textContent = p.errors.join(' '); return; }
    var target = Q.oeTarget.value;
    var b = target === 'direct' ? 1 : clampInt(Q.oeBlock.value, 1, 16);
    var maxCount = Math.max(1, Math.floor(MAX_PICKS / b));
    var from = Math.max(1, parseInt(Q.oeFrom.value, 10) || 1);
    var want = Q.oeCount.value ? clampInt(Q.oeCount.value, 1, maxCount) : 0;
    // A recurrence calculates the terms still missing (and checks the given ones).
    var ext = null, all = p.terms;
    if (Q.oeRule.value.trim()) {
      var need = want ? from - 1 + want : all.length;
      ext = OE.extend(all, Q.oeRule.value, need, parseInt(Q.oeOffset.value, 10) || 0);
      all = ext.terms;
    }
    from = Math.min(from, Math.max(1, all.length));
    var terms = all.slice(from - 1, from - 1 + (want || maxCount));
    if (!terms.length) {
      Q.oeStatus.textContent = (ext && ext.error) || 'No terms: get a sequence or paste its terms.';
      Q.oePreview.hidden = true;
      return;
    }
    // Mirrored: each row runs on into its own reverse (sharing the middle end), 2w − 1 wide.
    var mirror = Q.oeMirror.checked, maxBits = Math.floor(MAX_WIDTH / b);
    var t = OE.toRows(terms, Q.oeLayout.value, mirror ? Math.floor((maxBits + 1) / 2) : maxBits);
    var rows = mirror ? t.rows.map(function (r) { return r.concat(r.slice(0, -1).reverse()); }) : t.rows;
    drawOePreview(rows);
    var res = applyCells(CA.toMatrix(rows, b), { target: target, live: Q.oeLive.value, off: Q.oeOff.value,
      bind: Q.oeBind.checked, label: 'Sequence: added' });
    var notes = [];
    notes.push(terms.length + ' term' + (terms.length === 1 ? '' : 's') + ' (from term ' + from + '), ' + t.width + ' bits wide' + (mirror ? ', mirrored to ' + rows[0].length : ''));
    if (t.truncated) notes.push(t.truncated + ' term(s) longer than ' + t.width + ' bits keep only their lowest bits');
    if (p.negatives) notes.push(p.negatives + ' negative term(s) used without their sign');
    if (ext) {
      if (ext.computed) notes.push(ext.computed + ' calculated with the recurrence');
      if (ext.mismatch !== null) notes.push('the recurrence does not match the given term a(' + ext.mismatch + ')');
      else if (ext.checked) notes.push('the recurrence matches all ' + ext.checked + ' given terms it can check');
    }
    Q.oeStatus.textContent = res.size + '. ' + notes.join('; ') + '.' + res.note + (ext && ext.error ? ' ' + ext.error : '');
  }

  Q.oeSuggest.addEventListener('change', function () {
    if (Q.oeSuggest.value) fetchSequence(Q.oeSuggest.value);
    Q.oeSuggest.value = '';
  });
  Q.oeGet.addEventListener('click', function () { fetchSequence(Q.oeId.value); });
  Q.oeId.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); fetchSequence(Q.oeId.value); } });
  Q.oeApply.addEventListener('click', applySequence);
  Q.oeTerms.addEventListener('change', function () { setOeInfo('', ''); applySequence(); });
  ['oeRule', 'oeOffset', 'oeFrom', 'oeCount', 'oeLayout', 'oeMirror', 'oeTarget', 'oeBlock', 'oeLive', 'oeOff', 'oeBind'].forEach(function (id) {
    Q[id].addEventListener('change', applySequence);
  });
  oeControls();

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
