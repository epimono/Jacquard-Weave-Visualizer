/*
 * stitch-app.js — the Cross-Stitch Visualizer page: state, controls, editing,
 * links and files. Uses StitchCore, StitchRender, and the weave app's
 * WeaveAutomaton and WeaveOEIS (../js/).
 */
(function () {
  'use strict';
  var C = window.StitchCore, R = window.StitchRender, A = window.WeaveAutomaton, OE = window.WeaveOEIS;
  var EMPTY = C.EMPTY;
  var $ = function (id) { return document.getElementById(id); };

  // ------------------------------------------------------------ examples
  function heartChart() {
    var rows = ['..AAA...AAA..', '.AAAAA.AAAAA.', 'AAAAAAAAAAAAA', 'AAAAAAAAAAAAA', 'AAAAAAAAAAAAA',
      '.AAAAAAAAAAA.', '..AAAAAAAAA..', '...AAAAAAA...', '....AAAAA....', '.....AAA.....', '......A......'];
    var g = C.margin(C.parseChart(rows.join('\n')).grid, 1), h = g.length, w = C.width(g);
    var out = C.clone(g);
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
      if (g[r][c] !== 0) continue;
      var edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(function (d) { var y = r + d[0], x = c + d[1]; return g[y] === undefined || g[y][x] !== 0; });
      if (edge) out[r][c] = 1;
    }
    out[3][3] = out[3][4] = out[4][3] = 2;   // a highlight
    return out;
  }
  function snowflakeChart() {
    var n = 21, m = 10, g = C.makeGrid(n, n), pts = [];
    for (var k = 0; k <= 9; k++) pts.push([0, k]);
    for (var d = 1; d <= 6; d++) pts.push([d, d]);
    pts.push([1, 4], [2, 5], [1, 7], [2, 8], [3, 6], [4, 6], [3, 3]);
    pts.forEach(function (p) {
      [[p[0], p[1]], [p[1], p[0]]].forEach(function (q) {
        [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s) { g[m + s[1] * q[1]][m + s[0] * q[0]] = 0; });
      });
    });
    g[m][m] = 1;
    return g;
  }
  var EXAMPLES = [
    { id: 'heart', name: 'Heart (outlined)', grid: heartChart,
      palette: [['#c8202f', 'Christmas red'], ['#7d1420', 'Garnet'], ['#f39ab0', 'Blush']] },
    { id: 'strawberry', name: 'Strawberry', text: '....B.B.B...\n.....BBB....\n...BBBBBB...\n..AAABBBAAA.\n.AAACAAAACAA\n.AAAAAACAAAA\n.ACAAAAAAACA\n..AAACAAAAA.\n..AAAAAACAA.\n...ACAAAAA..\n....AAAAC...\n.....AAA....\n......A.....',
      palette: [['#d42a35', 'Strawberry red'], ['#3f8a3a', 'Leaf green'], ['#f6e27a', 'Seed yellow']] },
    { id: 'snowflake', name: 'Snowflake on navy', grid: snowflakeChart, fabric: '#1f2a44',
      palette: [['#f5f8ff', 'Snow white'], ['#8fc1e8', 'Ice blue']] },
    { id: 'border', name: 'Folk border (repeats across)', text: 'AAAAAAAA\n........\n...BB...\n..B..B..\n.B.CC.B.\n..B..B..\n...BB...\n........\nAAAAAAAA', tile: [6, 1],
      palette: [['#25467d', 'Navy'], ['#c8202f', 'Christmas red'], ['#f2c230', 'Sunflower']] },
    { id: 'checks', name: 'Gingham (repeats)', text: 'AAABBB\nAAABBB\nAAABBB\nBBBCCC\nBBBCCC\nBBBCCC', tile: [5, 5],
      palette: [['#b8262f', 'Barn red'], ['#e5a0a3', 'Pale red'], ['#fbfaf5', 'Snow white']] }
  ];

  var FABRIC_COLORS = [['#ffffff', 'White'], ['#f7f3e8', 'Antique white'], ['#eadfc8', 'Ecru'], ['#d9cbb0', 'Oatmeal'],
    ['#b7c4a8', 'Sage'], ['#c9dbe8', 'Sky'], ['#1f2a44', 'Navy'], ['#1c1c1e', 'Black']];

  // ------------------------------------------------------------ state
  var state = {
    grid: heartChart(),
    palette: EXAMPLES[0].palette.map(function (p) { return { hex: p[0], name: p[1] }; }),
    fabricType: '14', fabric: '#f7f3e8', strands: 2, style: 'full', holes: true,
    stitchCell: 18, nx: 1, ny: 1, chartMode: 'both', chartCell: 18, bold: true, centre: true
  };
  var ui = { tool: 'pencil', brush: 0, mirror: 'none' };

  function fabricInfo() { return C.FABRICS.filter(function (f) { return f.id === state.fabricType; })[0] || C.FABRICS[1]; }
  function snapshot() { return JSON.stringify({ g: state.grid, p: state.palette }); }
  function restore(s) { var o = JSON.parse(s); state.grid = o.g; state.palette = o.p; }

  /** Make sure every letter used has a thread colour. */
  function ensurePalette() {
    var need = C.maxIndex(state.grid) + 1;
    while (state.palette.length < need) {
      var d = C.DEFAULT_PALETTE[state.palette.length];
      state.palette.push({ hex: d.hex, name: d.name });
    }
    if (!state.palette.length) state.palette.push({ hex: C.DEFAULT_PALETTE[0].hex, name: C.DEFAULT_PALETTE[0].name });
    if (ui.brush >= state.palette.length) ui.brush = state.palette.length - 1;
  }

  // ------------------------------------------------------------ history
  var undoStack = [], redoStack = [], pending = null;
  function beginEdit() { if (pending === null) pending = snapshot(); }
  function endEdit() {
    if (pending === null) return;
    if (pending !== snapshot()) { undoStack.push(pending); if (undoStack.length > 200) undoStack.shift(); redoStack = []; }
    pending = null;
    updateHistoryButtons();
    saveHash();
  }
  /** One undoable change: fn mutates state. */
  function edit(fn) { beginEdit(); fn(); ensurePalette(); endEdit(); renderAll(); }
  function undo() {
    if (!undoStack.length) return;
    redoStack.push(snapshot()); restore(undoStack.pop()); ensurePalette(); renderAll(); updateHistoryButtons(); saveHash();
  }
  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshot()); restore(redoStack.pop()); ensurePalette(); renderAll(); updateHistoryButtons(); saveHash();
  }
  function updateHistoryButtons() { $('undo').disabled = !undoStack.length; $('redo').disabled = !redoStack.length; }

  // ------------------------------------------------------------ messages
  function setMessages(list) {
    var box = $('messages');
    box.innerHTML = '';
    list.forEach(function (m) {
      var d = document.createElement('div');
      d.className = 'msg ' + (m.type || 'warn');
      d.textContent = m.text;
      box.appendChild(d);
    });
  }

  // ------------------------------------------------------------ rendering
  function renderChart() {
    $('chartView').innerHTML = R.chartSVG(state.grid, state.palette, {
      cell: state.chartCell, mode: state.chartMode, bold: state.bold ? 10 : 0, numbers: state.bold, centre: state.centre });
  }
  function renderStitched() {
    $('stitchedView').innerHTML = stitchedMarkup();
  }
  function stitchedMarkup() {
    return R.stitchedSVG(state.grid, state.palette, { cell: state.stitchCell, fabric: state.fabric, nx: state.nx, ny: state.ny,
      style: state.style, strands: state.strands, holes: state.holes });
  }
  function fmt(v, d) { return v.toFixed(d === undefined ? 1 : d); }
  function renderKey() {
    var counts = C.counts(state.grid, state.palette.length), f = fabricInfo(), rows = [], total = 0, totalM = 0, totalSk = 0;
    state.palette.forEach(function (p, i) {
      var n = counts[i], est = C.flossEstimate(n, f.count, state.strands);
      total += n; totalM += est.metres; totalSk += Math.ceil(est.skeins - 1e-9);
      rows.push('<tr' + (n ? '' : ' class="unused" style="opacity:.45"') + '><td><span class="sw" style="background:' + p.hex + '"></span></td>' +
        '<td class="sym">' + C.SYMBOLS[i] + '</td><td>' + C.LETTERS[i] + ' · ' + R.esc(p.name || p.hex) + '</td>' +
        '<td class="num">' + n + '</td><td class="num">' + (n ? fmt(est.metres) + ' m' : '') + '</td>' +
        '<td class="num">' + (n ? Math.max(1, Math.ceil(est.skeins - 1e-9)) + ' <span class="hint">(' + fmt(est.skeins, 2) + ')</span>' : '') + '</td></tr>');
    });
    rows.push('<tr class="total"><td></td><td></td><td><b>Total</b></td><td class="num"><b>' + total + '</b></td><td class="num"><b>' + fmt(totalM) + ' m</b></td><td class="num"><b>' + totalSk + '</b></td></tr>');
    $('keyBody').innerHTML = rows.join('');
    var w = C.width(state.grid), h = state.grid.length, sz = C.finishedSize(w, h, f.count);
    $('sizeNote').textContent = w + ' × ' + h + ' stitches · ' + fmt(sz.inW) + ' × ' + fmt(sz.inH) + ' in (' + fmt(sz.cmW) + ' × ' + fmt(sz.cmH) + ' cm) on ' + f.name +
      (state.nx * state.ny > 1 ? ', shown ' + state.nx + ' × ' + state.ny : '');
    $('totalNote').textContent = total + ' stitches in ' + counts.filter(function (n) { return n > 0; }).length + ' colours';
  }
  function renderPalette() {
    var counts = C.counts(state.grid, state.palette.length), list = $('paletteList');
    list.innerHTML = '';
    state.palette.forEach(function (p, i) {
      var row = document.createElement('div');
      row.className = 'palette-row';
      row.innerHTML = '<span class="letter">' + C.LETTERS[i] + '</span><span class="sym">' + C.SYMBOLS[i] + '</span>' +
        '<input type="color" value="' + p.hex + '" aria-label="Colour ' + C.LETTERS[i] + '">' +
        '<input type="text" value="' + R.esc(p.name || '') + '" aria-label="Name of colour ' + C.LETTERS[i] + '" placeholder="name">' +
        '<span class="count">' + counts[i] + '</span>' +
        '<button type="button" title="Remove colour ' + C.LETTERS[i] + ' (its stitches become bare fabric)">×</button>';
      var col = row.children[2], name = row.children[3], del = row.children[5];
      col.addEventListener('input', function () { beginEdit(); p.hex = col.value; renderViews(); renderBrush(); });
      col.addEventListener('change', function () { endEdit(); renderKey(); });
      name.addEventListener('input', function () { beginEdit(); p.name = name.value; renderKey(); });
      name.addEventListener('change', endEdit);
      del.disabled = state.palette.length <= 1;
      del.addEventListener('click', function () {
        edit(function () { state.grid = C.removeColor(state.grid, i); state.palette.splice(i, 1); });
      });
      list.appendChild(row);
    });
    $('addColor').disabled = state.palette.length >= C.MAX_COLORS;
  }
  function renderBrush() {
    var box = $('brush');
    box.innerHTML = '';
    state.palette.forEach(function (p, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = ui.brush === i ? 'active' : '';
      b.title = C.LETTERS[i] + ' · ' + (p.name || p.hex);
      b.innerHTML = '<span class="sw" style="background:' + p.hex + ';color:' + (C.luminance(p.hex) > 0.35 ? '#1d1d1f' : '#fff') + '">' + C.SYMBOLS[i] + '</span>' + C.LETTERS[i];
      b.addEventListener('click', function () { ui.brush = i; renderBrush(); });
      box.appendChild(b);
    });
    var e = document.createElement('button');
    e.type = 'button';
    e.className = 'eraser' + (ui.brush === EMPTY ? ' active' : '');
    e.title = 'Bare fabric (remove stitches)';
    e.innerHTML = '<span class="sw">.</span>none';
    e.addEventListener('click', function () { ui.brush = EMPTY; renderBrush(); });
    box.appendChild(e);
  }
  function syncText() {
    var t = $('chartText');
    if (document.activeElement !== t) t.value = C.chartToText(state.grid);
    $('chartW').value = C.width(state.grid);
    $('chartH').value = state.grid.length;
  }
  function renderViews() { renderChart(); renderStitched(); renderKey(); }
  function renderAll() { syncText(); renderPalette(); renderBrush(); renderViews(); }

  // ------------------------------------------------------------ chart editing
  var drag = null, rafId = 0;
  function cellAt(ev) {
    var svg = $('chartView').querySelector('svg');
    if (!svg) return null;
    var rect = svg.getBoundingClientRect(), sw = +svg.getAttribute('width');
    var k = sw / rect.width, pad = state.bold ? 26 : 6, s = state.chartCell;
    var c = Math.floor(((ev.clientX - rect.left) * k - pad) / s), r = Math.floor(((ev.clientY - rect.top) * k - pad) / s);
    if (r < 0 || c < 0 || r >= state.grid.length || c >= C.width(state.grid)) return null;
    return [r, c];
  }
  function paint(rc, value) {
    C.mirrorCells(state.grid, rc[0], rc[1], ui.mirror).forEach(function (p) { state.grid[p[0]][p[1]] = value; });
    if (!rafId) rafId = requestAnimationFrame(function () { rafId = 0; renderChart(); });
  }
  $('chartView').addEventListener('pointerdown', function (ev) {
    if (ev.button !== 0) return;
    var rc = cellAt(ev);
    if (!rc) return;
    ev.preventDefault();
    var value = ev.altKey ? EMPTY : ui.brush;
    if (ui.tool === 'pick') { ui.brush = state.grid[rc[0]][rc[1]]; renderBrush(); return; }
    if (ui.tool === 'fill') {
      edit(function () { C.mirrorCells(state.grid, rc[0], rc[1], ui.mirror).forEach(function (p) { state.grid = C.fill(state.grid, p[0], p[1], value); }); });
      return;
    }
    beginEdit();
    drag = { value: value, last: rc };
    ev.currentTarget.setPointerCapture(ev.pointerId);
    paint(rc, value);
  });
  $('chartView').addEventListener('pointermove', function (ev) {
    if (!drag) return;
    var rc = cellAt(ev);
    if (!rc || rc.join() === drag.last.join()) return;
    // Fill in the squares between the last one and this one, so fast drags leave no gaps.
    var a = drag.last, n = Math.max(Math.abs(rc[0] - a[0]), Math.abs(rc[1] - a[1]));
    for (var i = 1; i <= n; i++) paint([Math.round(a[0] + (rc[0] - a[0]) * i / n), Math.round(a[1] + (rc[1] - a[1]) * i / n)], drag.value);
    drag.last = rc;
  });
  function endDrag() {
    if (!drag) return;
    drag = null;
    endEdit();
    renderAll();
  }
  $('chartView').addEventListener('pointerup', endDrag);
  $('chartView').addEventListener('pointercancel', endDrag);

  Array.prototype.forEach.call(document.querySelectorAll('.tool'), function (b) {
    b.addEventListener('click', function () {
      ui.tool = b.dataset.tool;
      Array.prototype.forEach.call(document.querySelectorAll('.tool'), function (x) { x.classList.toggle('active', x === b); });
    });
  });
  $('mirror').addEventListener('change', function () { ui.mirror = this.value; });
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
  document.addEventListener('keydown', function (ev) {
    var t = ev.target;
    if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type !== 'checkbox' && t.type !== 'range'))) return;
    var mod = ev.metaKey || ev.ctrlKey, key = ev.key.toLowerCase();
    if (mod && key === 'z' && !ev.shiftKey) { ev.preventDefault(); undo(); }
    else if (mod && (key === 'y' || (key === 'z' && ev.shiftKey))) { ev.preventDefault(); redo(); }
  });

  // ------------------------------------------------------------ chart card
  var textTimer = 0;
  $('chartText').addEventListener('input', function () {
    clearTimeout(textTimer);
    textTimer = setTimeout(function () {
      var p = C.parseChart($('chartText').value);
      setMessages(p.warnings.map(function (t) { return { text: t }; }));
      beginEdit();
      state.grid = p.grid;
      ensurePalette();
      $('chartW').value = p.width; $('chartH').value = p.height;
      renderPalette(); renderBrush(); renderViews();
    }, 250);
  });
  $('chartText').addEventListener('change', endEdit);
  $('chartText').addEventListener('blur', function () { endEdit(); syncText(); });
  function resizeTo() {
    var w = +$('chartW').value, h = +$('chartH').value;
    if (!(w >= 1 && h >= 1)) return;
    if (w === C.width(state.grid) && h === state.grid.length) return;
    edit(function () { state.grid = C.resize(state.grid, w, h); });
  }
  $('chartW').addEventListener('change', resizeTo);
  $('chartH').addEventListener('change', resizeTo);
  $('flipH').addEventListener('click', function () { edit(function () { state.grid = C.flipH(state.grid); }); });
  $('flipV').addEventListener('click', function () { edit(function () { state.grid = C.flipV(state.grid); }); });
  $('rotate').addEventListener('click', function () { edit(function () { state.grid = C.rotate(state.grid); }); });
  $('trim').addEventListener('click', function () { edit(function () { state.grid = C.trim(state.grid); }); });
  $('addMargin').addEventListener('click', function () { edit(function () { state.grid = C.margin(state.grid, 1); }); });
  $('clear').addEventListener('click', function () { edit(function () { state.grid = C.makeGrid(C.width(state.grid), state.grid.length); }); });

  EXAMPLES.forEach(function (ex) {
    var o = document.createElement('option');
    o.value = ex.id; o.textContent = ex.name;
    $('example').appendChild(o);
  });
  $('example').addEventListener('change', function () {
    var ex = EXAMPLES.filter(function (e) { return e.id === this.value; }, this)[0];
    this.value = '';
    if (!ex) return;
    edit(function () {
      state.grid = ex.grid ? ex.grid() : C.parseChart(ex.text).grid;
      state.palette = ex.palette.map(function (p) { return { hex: p[0], name: p[1] }; });
      ui.brush = 0;
    });
    setFabric(ex.fabric || '#f7f3e8');
    setTiles(ex.tile ? ex.tile[0] : 1, ex.tile ? ex.tile[1] : 1);
    setMessages([]);
  });

  // ------------------------------------------------------------ threads
  $('addColor').addEventListener('click', function () {
    if (state.palette.length >= C.MAX_COLORS) return;
    edit(function () {
      var used = state.palette.map(function (p) { return p.hex; });
      var d = C.DEFAULT_PALETTE.filter(function (x) { return used.indexOf(x.hex) < 0; })[0] || C.DEFAULT_PALETTE[0];
      state.palette.push({ hex: d.hex, name: d.name });
      ui.brush = state.palette.length - 1;
    });
  });
  $('dropUnused').addEventListener('click', function () {
    edit(function () {
      var counts = C.counts(state.grid, state.palette.length);
      for (var i = state.palette.length - 1; i >= 0; i--) {
        if (!counts[i] && state.palette.length > 1) { state.grid = C.removeColor(state.grid, i); state.palette.splice(i, 1); }
      }
    });
  });

  /** A plain-words name for a colour (hue family and lightness). */
  function colorName(hex) {
    var rgb = C.hexToRgb(hex).map(function (v) { return v / 255; });
    var mx = Math.max.apply(null, rgb), mn = Math.min.apply(null, rgb), l = (mx + mn) / 2, d = mx - mn;
    var s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), hue = 0;
    if (d) {
      if (mx === rgb[0]) hue = 60 * (((rgb[1] - rgb[2]) / d) % 6);
      else if (mx === rgb[1]) hue = 60 * ((rgb[2] - rgb[0]) / d + 2);
      else hue = 60 * ((rgb[0] - rgb[1]) / d + 4);
      if (hue < 0) hue += 360;
    }
    if (s < 0.12 || d < 0.06) return l < 0.12 ? 'Black' : l < 0.3 ? 'Charcoal' : l < 0.55 ? 'Grey' : l < 0.82 ? 'Silver' : 'White';
    var name = hue < 12 ? 'red' : hue < 40 ? (l < 0.45 ? 'brown' : 'orange') : hue < 66 ? (l < 0.4 ? 'olive' : 'yellow') :
      hue < 160 ? 'green' : hue < 195 ? 'teal' : hue < 250 ? 'blue' : hue < 290 ? 'violet' : hue < 335 ? 'plum' : 'red';
    if (name === 'red' && l > 0.68) name = 'pink';
    var pre = (l < 0.25 ? 'dark ' : l > 0.8 ? 'pale ' : l > 0.65 ? 'light ' : '') + (s < 0.3 ? 'dusty ' : '');
    var out = pre + name;
    return out.charAt(0).toUpperCase() + out.slice(1);
  }

  // ------------------------------------------------------------ image → cross stitch
  var img = { source: null, result: null, timer: 0 };
  function sampleCanvas() {
    var cv = document.createElement('canvas'), W = 240, H = 240;
    cv.width = W; cv.height = H;
    var x = cv.getContext('2d');
    var sky = x.createLinearGradient(0, 0, 0, H * 0.62);
    sky.addColorStop(0, '#2b3d7a'); sky.addColorStop(0.55, '#d8628a'); sky.addColorStop(1, '#f6b55a');
    x.fillStyle = sky; x.fillRect(0, 0, W, H);
    x.fillStyle = '#fde7a2'; x.beginPath(); x.arc(W * 0.62, H * 0.5, 34, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#4b3765';
    x.beginPath(); x.moveTo(0, H * 0.6); x.lineTo(W * 0.22, H * 0.38); x.lineTo(W * 0.42, H * 0.58); x.lineTo(W * 0.56, H * 0.46); x.lineTo(W * 0.8, H * 0.62); x.lineTo(W, H * 0.5); x.lineTo(W, H); x.lineTo(0, H); x.fill();
    var sea = x.createLinearGradient(0, H * 0.62, 0, H);
    sea.addColorStop(0, '#e48a6c'); sea.addColorStop(1, '#253867');
    x.fillStyle = sea; x.fillRect(0, H * 0.62, W, H * 0.38);
    x.fillStyle = 'rgba(253,231,162,0.8)';
    for (var i = 0; i < 6; i++) x.fillRect(W * 0.62 - 26 + i * 3, H * 0.66 + i * 9, 52 - i * 6, 3);
    x.fillStyle = '#1d2438';
    x.fillRect(W * 0.16, H * 0.55, 6, 70);
    x.beginPath(); x.arc(W * 0.17, H * 0.53, 22, 0, Math.PI * 2); x.fill();
    return cv;
  }
  function useImage(source, label) {
    img.source = source;
    var sw = source.naturalWidth || source.width, sh = source.naturalHeight || source.height;
    if ($('imgAspect').checked) $('imgH').value = Math.max(8, Math.round(+$('imgW').value * sh / sw));
    $('imgApply').disabled = false;
    $('imgStatus').textContent = 'Image: ' + label + ' (' + sw + ' × ' + sh + ' px).';
    previewImage();
  }
  function previewImage() {
    clearTimeout(img.timer);
    img.timer = setTimeout(function () {
      if (!img.source) return;
      var w = Math.max(8, Math.min(400, +$('imgW').value | 0)), h = Math.max(8, Math.min(400, +$('imgH').value | 0));
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      var x = cv.getContext('2d');
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
      x.drawImage(img.source, 0, 0, w, h);
      var data = x.getImageData(0, 0, w, h).data;
      img.result = C.quantize(data, w, h, { colors: +$('imgColors').value, dither: $('imgDither').checked,
        background: $('imgBackground').checked ? 'fabric' : 'keep', cleanup: $('imgCleanup').checked });
      var pv = $('imgPreview'), k = Math.max(1, Math.floor(300 / Math.max(w, h)));
      pv.width = w * k; pv.height = h * k; pv.hidden = false;
      var px = pv.getContext('2d');
      px.fillStyle = state.fabric; px.fillRect(0, 0, pv.width, pv.height);
      img.result.grid.forEach(function (row, r) {
        row.forEach(function (v, c) { if (v >= 0) { px.fillStyle = img.result.palette[v]; px.fillRect(c * k, r * k, k, k); } });
      });
      $('imgStatus').textContent = w + ' × ' + h + ' stitches, ' + img.result.palette.length + ' colours. Press Make chart to use it.';
    }, 150);
  }
  $('imgFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    var url = URL.createObjectURL(f), im = new Image();
    im.onload = function () { useImage(im, f.name); };
    im.onerror = function () { $('imgStatus').textContent = 'Could not read that image.'; };
    im.src = url;
  });
  $('imgSample').addEventListener('click', function () { useImage(sampleCanvas(), 'sample sunset'); });
  $('imgW').addEventListener('input', function () {
    if ($('imgAspect').checked && img.source) {
      var sw = img.source.naturalWidth || img.source.width, sh = img.source.naturalHeight || img.source.height;
      $('imgH').value = Math.max(8, Math.round(+this.value * sh / sw));
    }
    previewImage();
  });
  ['imgH', 'imgColors'].forEach(function (id) { $(id).addEventListener('input', previewImage); });
  ['imgDither', 'imgBackground', 'imgCleanup', 'imgAspect'].forEach(function (id) { $(id).addEventListener('change', previewImage); });
  $('imgApply').addEventListener('click', function () {
    if (!img.result) return;
    edit(function () {
      state.grid = C.clone(img.result.grid);
      var seen = {};
      state.palette = img.result.palette.map(function (hex) {
        var nm = colorName(hex);
        seen[nm] = (seen[nm] || 0) + 1;
        return { hex: hex, name: seen[nm] > 1 ? nm + ' ' + seen[nm] : nm };
      });
      ui.brush = 0;
    });
    setTiles(1, 1);
    setMessages([]);
  });

  // ------------------------------------------------------------ cellular automaton
  $('caPreset').addEventListener('change', function () { if (this.value) $('caRule').value = this.value; });
  $('caRule').addEventListener('input', function () {
    var v = this.value, o = Array.prototype.filter.call($('caPreset').options, function (x) { return x.value === v; })[0];
    $('caPreset').value = o ? v : '';
  });
  $('caApply').addEventListener('click', function () {
    var cells = Math.max(3, Math.min(200, +$('caCells').value | 0)), gens = Math.max(1, Math.min(400, +$('caGens').value | 0));
    var block = +$('caBlock').value, cyc = $('caCycle').checked, edges = $('caEdges').value;
    var opts = { rule: +$('caRule').value & 255, cells: cells, generations: cyc ? A.MAX_GENERATIONS : gens,
      start: $('caStart').value, seed: +$('caSeed').value || 1, edges: edges };
    var res = A.run(opts), rows = res.rows.slice(0, gens), note = '';
    if (cyc) {
      if (res.cycle && res.cycle.period * block <= C.MAX_SIZE) {
        rows = res.rows.slice(res.cycle.start, res.cycle.start + res.cycle.period);
        note = 'Rows ' + (res.cycle.start + 1) + '–' + (res.cycle.start + res.cycle.period) + ' repeat (period ' + res.cycle.period + '), so the chart tiles without a seam.';
        if (edges === 'wrap') setTiles(2, 2);
      } else {
        rows = res.rows.slice(0, gens);
        note = res.cycle ? 'The repeat is ' + res.cycle.period + ' rows, too long for a chart; showing the first ' + gens + '.' :
          'No repeat found in ' + A.MAX_GENERATIONS + ' rows; showing the first ' + gens + '.';
      }
    }
    if (rows.length * block > C.MAX_SIZE) rows = rows.slice(0, Math.floor(C.MAX_SIZE / block));
    var dead = $('caDead').checked;
    edit(function () { state.grid = C.fromBits(rows, 0, dead ? 1 : EMPTY, block); });
    if (!cyc) setTiles(1, 1);
    $('caStatus').textContent = (C.width(state.grid)) + ' × ' + state.grid.length + ' stitches. ' + note;
  });

  // ------------------------------------------------------------ OEIS
  var oe = { offset: 0 };
  // First terms used when oeis.org cannot be reached (offset 0 for all suggestions).
  var OE_SEEDS = { A001317: '1', A038183: '1', A110240: '1', A038184: '1', A118108: '1', A118173: '1', A006977: '1',
    A000045: '0, 1', A001045: '0, 1', A001333: '1, 1', A000695: '0', A001196: '0', A000225: '0', A000040: '2' };
  OE.SUGGESTIONS.forEach(function (s) {
    var o = document.createElement('option');
    o.value = s.id; o.textContent = s.name + ' (' + s.id + ')';
    $('oeSuggest').appendChild(o);
  });
  $('oeSuggest').addEventListener('change', function () {
    var s = OE.SUGGESTIONS.filter(function (x) { return x.id === this.value; }, this)[0];
    if (!s) return;
    $('oeId').value = s.id; $('oeRule').value = s.rule; $('oeLayout').value = s.layout;
    $('oeMirror').checked = s.layout === 'numbers';
    $('oeTerms').value = OE_SEEDS[s.id] || '';
    oe.offset = 0;
    getSequence();
  });
  function getSequence() {
    var id = OE.normalizeId($('oeId').value);
    if (!id) { $('oeStatus').textContent = 'Give an A-number such as A001317.'; return; }
    $('oeId').value = id;
    $('oeStatus').textContent = 'Getting ' + id + ' from oeis.org…';
    fetch(OE.searchUrl(id)).then(function (r) {
      if (!r.ok) throw new Error('oeis.org answered ' + r.status);
      return r.json();
    }).then(function (json) {
      var seq = OE.fromJSON(json);
      if (!seq) { $('oeStatus').textContent = 'oeis.org has no sequence ' + id + '.'; return; }
      $('oeTerms').value = seq.terms.replace(/,/g, ', ');
      oe.offset = seq.offset;
      $('oeStatus').innerHTML = '<a href="https://oeis.org/' + seq.id + '" target="_blank" rel="noopener">' + seq.id + '</a>: ' + R.esc(seq.name);
    }).catch(function (e) {
      $('oeStatus').textContent = 'Could not reach oeis.org (' + e.message + '). ' + ($('oeTerms').value ? 'The recurrence will make the terms from the first ones.' : 'You can paste the terms instead.');
    });
  }
  $('oeGet').addEventListener('click', getSequence);
  $('oeId').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') getSequence(); });
  $('oeApply').addEventListener('click', function () {
    var parsed = OE.parseTerms($('oeTerms').value), count = Math.max(1, Math.min(400, +$('oeCount').value | 0)), notes = [];
    var terms = parsed.terms, rule = $('oeRule').value.trim();
    if (parsed.errors.length) notes.push(parsed.errors.join(' '));
    if (rule && terms.length < count) {
      var ext = OE.extend(terms, rule, count, oe.offset);
      if (ext.error) notes.push(ext.error);
      else if (ext.mismatch !== null) notes.push('The recurrence does not give term ' + ext.mismatch + '.');
      terms = ext.terms;
      if (ext.computed) notes.push(ext.computed + ' terms from the recurrence.');
    }
    terms = terms.slice(0, count);
    if (!terms.length) { $('oeStatus').textContent = 'No terms yet: press Get, or paste terms.'; return; }
    var made = OE.toRows(terms, $('oeLayout').value, $('oeMirror').checked ? 200 : 400), rows = made.rows;
    if (made.truncated) notes.push(made.truncated + ' terms were too wide and keep only their lowest bits.');
    if ($('oeMirror').checked) rows = rows.map(function (r) { return r.concat(r.slice(0, -1).reverse()); });
    var dead = $('oeDead').checked;
    edit(function () { state.grid = C.fromBits(rows, 0, dead ? 1 : EMPTY, 1); });
    setTiles(1, 1);
    $('oeStatus').textContent = C.width(state.grid) + ' × ' + state.grid.length + ' stitches. ' + notes.join(' ');
  });

  // ------------------------------------------------------------ display
  C.FABRICS.forEach(function (f) {
    var o = document.createElement('option');
    o.value = f.id; o.textContent = f.name;
    $('fabricType').appendChild(o);
  });
  FABRIC_COLORS.forEach(function (fc) {
    var b = document.createElement('button');
    b.type = 'button'; b.title = fc[1]; b.style.background = fc[0];
    b.addEventListener('click', function () { setFabric(fc[0]); });
    $('fabricSwatches').appendChild(b);
  });
  function setFabric(hex) { state.fabric = hex; $('fabricColor').value = hex; renderStitched(); saveHash(); }
  function setTiles(x, y) { state.nx = x; state.ny = y; $('tileX').value = x; $('tileY').value = y; renderStitched(); renderKey(); saveHash(); }
  function bindDisplay(id, key, ev, conv, after) {
    $(id).addEventListener(ev || 'change', function () {
      state[key] = conv ? conv(this) : this.value;
      if (after) after();
      renderViews();
      saveHash();
    });
  }
  bindDisplay('fabricType', 'fabricType');
  bindDisplay('fabricColor', 'fabric', 'input');
  bindDisplay('strands', 'strands', 'change', function (e) { return +e.value; });
  bindDisplay('stitchStyle', 'style');
  bindDisplay('holes', 'holes', 'change', function (e) { return e.checked; });
  bindDisplay('stitchCell', 'stitchCell', 'input', function (e) { return +e.value; }, function () { $('stitchCellOut').textContent = state.stitchCell + ' px'; });
  bindDisplay('tileX', 'nx', 'input', function (e) { return Math.max(1, Math.min(12, +e.value | 0 || 1)); });
  bindDisplay('tileY', 'ny', 'input', function (e) { return Math.max(1, Math.min(12, +e.value | 0 || 1)); });
  bindDisplay('chartMode', 'chartMode');
  bindDisplay('chartCell', 'chartCell', 'input', function (e) { return +e.value; }, function () { $('chartCellOut').textContent = state.chartCell + ' px'; });
  bindDisplay('bold10', 'bold', 'change', function (e) { return e.checked; });
  bindDisplay('centreMarks', 'centre', 'change', function (e) { return e.checked; });

  function syncDisplay() {
    $('fabricType').value = state.fabricType; $('fabricColor').value = state.fabric; $('strands').value = state.strands;
    $('stitchStyle').value = state.style; $('holes').checked = state.holes;
    $('stitchCell').value = state.stitchCell; $('stitchCellOut').textContent = state.stitchCell + ' px';
    $('tileX').value = state.nx; $('tileY').value = state.ny;
    $('chartMode').value = state.chartMode; $('chartCell').value = state.chartCell; $('chartCellOut').textContent = state.chartCell + ' px';
    $('bold10').checked = state.bold; $('centreMarks').checked = state.centre;
  }

  // ------------------------------------------------------------ links and files
  var DISPLAY_KEYS = ['fabricType', 'fabric', 'strands', 'style', 'holes', 'stitchCell', 'nx', 'ny', 'chartMode', 'chartCell', 'bold', 'centre'];
  function design() {
    var d = { app: 'cross-stitch', version: 1, chart: C.chartToRLE(state.grid), width: C.width(state.grid),
      threads: state.palette.map(function (p) { return [p.hex, p.name || '']; }) };
    DISPLAY_KEYS.forEach(function (k) { d[k] = state[k]; });
    return d;
  }
  function loadDesign(d) {
    if (!d || typeof d.chart !== 'string') throw new Error('not a cross-stitch design');
    var p = C.parseChart(d.chart);
    var g = d.width ? C.resize(p.grid, d.width, p.height) : p.grid;
    var pal = (d.threads || []).slice(0, C.MAX_COLORS).map(function (t) { return { hex: /^#[0-9a-f]{6}$/i.test(t[0]) ? t[0] : '#808080', name: String(t[1] || '') }; });
    edit(function () { state.grid = g; state.palette = pal; });
    DISPLAY_KEYS.forEach(function (k) { if (d[k] !== undefined && typeof d[k] === typeof state[k]) state[k] = d[k]; });
    if (!/^#[0-9a-f]{6}$/i.test(state.fabric)) state.fabric = '#f7f3e8';
    syncDisplay();
    renderViews();
  }
  var hashTimer = 0;
  function saveHash() {
    clearTimeout(hashTimer);
    hashTimer = setTimeout(function () {
      history.replaceState(null, '', '#d=' + encodeURIComponent(JSON.stringify(design())));
    }, 300);
  }
  function download(name, text, type) {
    var blob = text instanceof Blob ? text : new Blob([text], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  $('saveJson').addEventListener('click', function () { download('cross-stitch.json', JSON.stringify(design(), null, 2), 'application/json'); });
  $('openJson').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    f.text().then(function (t) { loadDesign(JSON.parse(t)); setMessages([]); })
      .catch(function (e) { setMessages([{ type: 'error', text: 'Could not open ' + f.name + ': ' + e.message + '.' }]); });
    this.value = '';
  });
  /** The thread key for SVG exports (colours in use only), as StitchRender.withKey wants it. */
  function exportKey() {
    var counts = C.counts(state.grid, state.palette.length), f = fabricInfo(), rows = [], tn = 0, tm = 0, ts = 0;
    var w = C.width(state.grid), h = state.grid.length, sz = C.finishedSize(w, h, f.count);
    state.palette.forEach(function (p, i) {
      if (!counts[i]) return;
      var est = C.flossEstimate(counts[i], f.count, state.strands), sk = Math.max(1, Math.ceil(est.skeins - 1e-9));
      tn += counts[i]; tm += est.metres; ts += sk;
      rows.push({ hex: p.hex, symbol: C.SYMBOLS[i], ink: C.luminance(p.hex) > 0.35 ? '#1d1d1f' : '#ffffff', letter: C.LETTERS[i],
        name: p.name || p.hex, stitches: counts[i], length: fmt(est.metres, est.metres < 1 ? 2 : 1) + ' m', skeins: sk });
    });
    return { title: 'Thread key', rows: rows, total: { stitches: tn, length: fmt(tm) + ' m', skeins: ts },
      note: [w + ' × ' + h + ' stitches · ' + fmt(sz.inW) + ' × ' + fmt(sz.inH) + ' in (' + fmt(sz.cmW) + ' × ' + fmt(sz.cmH) + ' cm) on ' + f.name,
        state.strands + ' strands · lengths are estimates, from 8 m skeins of six strands'] };
  }
  function chartExport() {
    return R.withKey(R.chartSVG(state.grid, state.palette, { cell: state.chartCell, mode: state.chartMode, bold: state.bold ? 10 : 0, numbers: state.bold, centre: state.centre }), exportKey());
  }
  function stitchedExport() { return R.withKey(stitchedMarkup(), exportKey()); }
  $('exportChart').addEventListener('click', function () { download('cross-stitch-chart.svg', chartExport(), 'image/svg+xml'); });
  $('exportStitched').addEventListener('click', function () { download('cross-stitch.svg', stitchedExport(), 'image/svg+xml'); });
  $('exportPng').addEventListener('click', function () {
    var svg = stitchedExport(), im = new Image(), url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    im.onload = function () {
      var cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
      cv.getContext('2d').drawImage(im, 0, 0);
      URL.revokeObjectURL(url);
      cv.toBlob(function (b) { download('cross-stitch.png', b); }, 'image/png');
    };
    im.src = url;
  });
  // Printing (and "Save as PDF"): the page prints only #printArea, which holds the
  // chart with its thread key (the same picture as Chart SVG), in colour, scaled to
  // fit one sheet. It is filled just before printing, from the button, ⌘P or the
  // browser's menu (beforeprint). Printing from the page itself works in every
  // browser; Safari prints a hidden frame as a blank page.
  function fillPrintArea() {
    var area = $('printArea');
    if (!area) {
      area = document.createElement('div');
      area.id = 'printArea';
      document.body.appendChild(area);
    }
    area.innerHTML = chartExport();
    // One sheet whatever the paper and the browser's print scaling: the picture is
    // printed at the full page width, so a tall picture gets white space at its sides
    // until it is no taller than 1.25 × its width (A4 and US Letter, less margins,
    // are both a little taller than that). No physical units: browsers differ in how
    // they map them when printing.
    var svg = area.firstChild, w = +svg.getAttribute('width'), h = +svg.getAttribute('height');
    var W = Math.max(w, h / 1.25);
    svg.setAttribute('viewBox', (-(W - w) / 2).toFixed(1) + ' 0 ' + W.toFixed(1) + ' ' + h);
    svg.setAttribute('width', W.toFixed(1));
  }
  window.addEventListener('beforeprint', fillPrintArea);
  window.addEventListener('afterprint', function () { var a = $('printArea'); if (a) a.innerHTML = ''; });
  $('print').addEventListener('click', function () { fillPrintArea(); window.print(); });

  // ------------------------------------------------------------ layout: sidebar and folding cards
  var layout = $('layout'), toggle = $('sidebarToggle'), KEY = 'cross-stitch.sidebarCollapsed';
  function setCollapsed(on) {
    layout.classList.toggle('sidebar-collapsed', on);
    toggle.setAttribute('aria-expanded', String(!on));
    toggle.querySelector('span').textContent = on ? '»' : '«';
    toggle.querySelector('.sidebar-toggle-text').textContent = on ? 'Show controls' : 'Hide controls';
    try { localStorage.setItem(KEY, on ? '1' : ''); } catch (e) { /* private mode */ }
  }
  toggle.addEventListener('click', function () { setCollapsed(!layout.classList.contains('sidebar-collapsed')); });
  try { if (localStorage.getItem(KEY)) setCollapsed(true); } catch (e) { /* private mode */ }
  var cards = document.querySelectorAll('.controls > .card'), OPEN = ['Chart', 'Threads', 'File'];
  Array.prototype.forEach.call(cards, function (card) {
    var h = card.querySelector('h2'), title = h.textContent, b = document.createElement('button');
    b.type = 'button'; b.className = 'card-fold'; b.textContent = title;
    h.textContent = ''; h.appendChild(b);
    var setFold = function (f) { card.classList.toggle('folded', f); b.setAttribute('aria-expanded', String(!f)); };
    setFold(OPEN.indexOf(title) < 0);
    b.addEventListener('click', function () { setFold(!card.classList.contains('folded')); });
  });

  // ------------------------------------------------------------ start
  var loaded = false;
  var m = /#d=(.*)$/.exec(location.hash);
  if (m) {
    try { loadDesign(JSON.parse(decodeURIComponent(m[1]))); undoStack = []; loaded = true; }
    catch (e) { setMessages([{ type: 'error', text: 'The link’s design could not be read (' + e.message + ').' }]); }
  }
  ensurePalette();
  syncDisplay();
  renderAll();
  updateHistoryButtons();
  if (!loaded) saveHash();

  window.StitchApp = { chartExport: chartExport, stitchedExport: stitchedExport, fillPrintArea: fillPrintArea, state: state, ui: ui, undo: undo, redo: redo, design: design, loadDesign: loadDesign, colorName: colorName };
})();
