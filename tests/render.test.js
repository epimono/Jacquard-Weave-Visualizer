/* Tests for js/render.js. */
(function () {
  'use strict';
  var R = window.WeaveRender;
  var plain = [[1, 0], [0, 1]];
  var colors = { warpColor: '#112233', weftColor: '#ddeeff' };

  function parse(svg) { return new DOMParser().parseFromString(svg, 'image/svg+xml'); }

  test('unitSVG is well-formed and sized from the layout', function (a) {
    var u = R.unitSVG(plain, Object.assign({ cell: 20, values: ['1', '2'] }, colors));
    var doc = parse(u.svg);
    a.equal(doc.getElementsByTagName('parsererror').length, 0);
    a.equal(u.layout.W, 2); a.equal(u.layout.H, 2); a.equal(u.layout.cell, 20);
    var svg = doc.documentElement;
    a.ok(parseFloat(svg.getAttribute('width')) >= u.layout.x0 + 40);
  });
  test('unitSVG draws one warp rect per horizontal run', function (a) {
    var u = R.unitSVG([[1, 1, 0, 1]], Object.assign({ cell: 10, values: ['11'], showLabels: false }, colors));
    var rects = parse(u.svg).querySelectorAll('rect[fill="#112233"]');
    a.equal(rects.length, 2);
    a.equal(rects[0].getAttribute('width'), '20');
  });
  test('unitSVG warp cells sit at the right coordinates', function (a) {
    var u = R.unitSVG(plain, Object.assign({ cell: 10, values: ['1', '2'] }, colors));
    var rects = parse(u.svg).querySelectorAll('rect[fill="#112233"]');
    a.equal(+rects[0].getAttribute('x'), u.layout.x0);
    a.equal(+rects[0].getAttribute('y'), u.layout.y0);
    a.equal(+rects[1].getAttribute('x'), u.layout.x0 + 10);
    a.equal(+rects[1].getAttribute('y'), u.layout.y0 + 10);
  });
  test('unitSVG labels each pick with its code', function (a) {
    var u = R.unitSVG(plain, Object.assign({ cell: 20, values: ['10', '01'] }, colors));
    var texts = Array.prototype.map.call(parse(u.svg).querySelectorAll('text'), function (t) { return t.textContent; });
    a.ok(texts.indexOf('10') >= 0 && texts.indexOf('01') >= 0);
  });
  test('repeatSVG tiles with a pattern of the unit size', function (a) {
    var s = R.repeatSVG(plain, Object.assign({ cell: 5, nx: 3, ny: 4 }, colors));
    var doc = parse(s);
    a.equal(doc.getElementsByTagName('parsererror').length, 0);
    var svg = doc.documentElement, pat = doc.querySelector('pattern');
    a.equal(svg.getAttribute('width'), '30'); a.equal(svg.getAttribute('height'), '40');
    a.equal(pat.getAttribute('width'), '10'); a.equal(pat.getAttribute('height'), '10');
  });
  test('repeatSVG unit borders are optional', function (a) {
    var off = R.repeatSVG(plain, Object.assign({ cell: 5, nx: 2, ny: 2 }, colors));
    var on = R.repeatSVG(plain, Object.assign({ cell: 5, nx: 2, ny: 2, showBorders: true }, colors));
    a.ok(off.indexOf('stroke-dasharray') < 0); a.ok(on.indexOf('stroke-dasharray') >= 0);
  });
  test('escape neutralises markup in colours/labels', function (a) {
    a.equal(R.escape('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  });
  // ---- woven-vinyl style
  function wovenUnit(m, extra) {
    var u = R.unitSVG(m, Object.assign({ cell: 20, values: m.map(function () { return '0'; }), showLabels: false, style: 'woven', cover: 0.8 }, colors, extra || {}));
    return parse(u.svg);
  }
  function countFill(doc, idPart) {
    return Array.prototype.filter.call(doc.querySelectorAll('rect'), function (r) {
      return (r.getAttribute('fill') || '').indexOf(idPart) >= 0;
    }).length;
  }

  test('colour helpers', function (a) {
    a.deepEqual(R.hexToRgb('#ff8000'), [255, 128, 0]);
    a.deepEqual(R.hexToRgb('#fff'), [255, 255, 255]);
    a.equal(R.mix('#000000', '#ffffff', 0.5), '#808080');
    a.equal(R.darken('#ffffff', 1), '#000000');
    a.equal(R.lighten('#000000', 1), '#ffffff');
  });
  test('woven unit is well-formed with yarn gradients and grain', function (a) {
    var doc = wovenUnit([[1, 0], [0, 1]]);
    a.equal(doc.getElementsByTagName('parsererror').length, 0);
    a.equal(doc.querySelectorAll('linearGradient').length, 8);
    a.equal(doc.querySelectorAll('feTurbulence').length, 1);
  });
  test('woven: one warp-over segment per warp-up cell, all ends and picks drawn under', function (a) {
    var m = [[1, 1, 0], [0, 1, 0], [0, 0, 1]];
    var doc = wovenUnit(m);
    a.equal(countFill(doc, 'wv-warp-'), 4, 'warp over segments');
    a.equal(countFill(doc, 'wv-weftU-'), 4, 'weft re-shaded under each warp-up cell');
    a.equal(countFill(doc, 'wv-warpU-'), 3, 'full-length warp ends');
    a.equal(countFill(doc, 'wv-weft-'), 3, 'full-width weft picks');
  });
  test('woven: float-end dips are counted cyclically', function (a) {
    // Column 0 is warp-up on every pick: a float that never ends → no top/bottom dips there.
    var doc = wovenUnit([[1, 0], [1, 0]]);
    a.equal(countFill(doc, 'wv-capT-'), 0);
    a.equal(countFill(doc, 'wv-capB-'), 0);
    // Weft-up cell (r, 1) has a warp-up neighbour on both sides (cyclically) → 2 dips per row.
    a.equal(countFill(doc, 'wv-capL-'), 2);
    a.equal(countFill(doc, 'wv-capR-'), 2);
    // Plain weave: every warp-up cell is a 1-long float → a top and bottom dip each.
    doc = wovenUnit([[1, 0], [0, 1]]);
    a.equal(countFill(doc, 'wv-capT-'), 2);
    a.equal(countFill(doc, 'wv-capB-'), 2);
  });
  test('woven: yarn width follows cover', function (a) {
    var doc = wovenUnit([[1]], { cover: 0.5 });
    var seg = Array.prototype.filter.call(doc.querySelectorAll('rect'), function (r) {
      return r.getAttribute('fill').indexOf('wv-warp-') >= 0;
    })[0];
    a.equal(+seg.getAttribute('width'), 10);
  });
  test('woven repeat tiles a pattern and keeps grain outside the tile', function (a) {
    var s = R.repeatSVG([[1, 0], [0, 1]], Object.assign({ cell: 10, nx: 3, ny: 2, style: 'woven' }, colors));
    var doc = parse(s);
    a.equal(doc.getElementsByTagName('parsererror').length, 0);
    a.equal(doc.querySelector('pattern').querySelectorAll('[filter]').length, 0);
    a.equal(doc.querySelectorAll('rect[filter]').length, 1);
  });
  test('ids are unique per SVG so two woven SVGs can share a page', function (a) {
    var s1 = R.repeatSVG([[1, 0], [0, 1]], Object.assign({ cell: 10, nx: 1, ny: 1, style: 'woven' }, colors));
    var s2 = R.repeatSVG([[1, 0], [0, 1]], Object.assign({ cell: 10, nx: 1, ny: 1, style: 'woven' }, colors));
    var id = function (s) { return /id="(wv-warp-[a-z0-9-]+)"/.exec(s)[1]; };
    a.ok(id(s1) !== id(s2));
  });
  // ---- multi-colour wefts
  var multi = { warpColor: '#112233', weftColors: ['#ff0000', '#00ff00', '#ff0000', '#0000ff'] };
  function fills(doc, sel) {
    return Array.prototype.map.call(doc.querySelectorAll(sel), function (r) { return r.getAttribute('fill'); });
  }

  test('flat unit: weft bands follow the cyclic colour order', function (a) {
    var m = [[1, 0], [0, 1], [1, 0], [0, 1], [1, 0], [0, 1]];
    var u = R.unitSVG(m, Object.assign({ cell: 10, values: m.map(String), style: 'flat' }, multi));
    var doc = parse(u.svg);
    // Bands inside the grid, in pick order: R G R B R G (no two neighbours equal → 6 bands).
    var bands = Array.prototype.filter.call(doc.querySelectorAll('svg > rect'), function (r) {
      return +r.getAttribute('x') === u.layout.x0 && +r.getAttribute('width') === 20;
    }).map(function (r) { return r.getAttribute('fill'); });
    a.deepEqual(bands, ['#ff0000', '#00ff00', '#ff0000', '#0000ff', '#ff0000', '#00ff00']);
  });
  test('flat unit: consecutive same-colour picks merge into one band', function (a) {
    var u = R.unitSVG([[1], [0], [1]], { cell: 10, values: ['1', '0', '1'], showLabels: false, style: 'flat', warpColor: '#000000', weftColors: ['#abcdef'] });
    a.equal(fills(parse(u.svg), 'rect[fill="#abcdef"]').length, 1);
  });
  test('unit swatch column shows each pick colour', function (a) {
    var u = R.unitSVG([[1, 0], [0, 1]], Object.assign({ cell: 10, values: ['1', '2'] }, multi));
    a.deepEqual(fills(parse(u.svg), '.weft-swatches rect'), ['#ff0000', '#00ff00']);
  });
  test('woven: one gradient pair per distinct weft colour', function (a) {
    var u = R.unitSVG([[1, 0], [0, 1]], Object.assign({ cell: 10, values: ['1', '2'], style: 'woven' }, multi));
    // 2 warp + 2×3 weft (red, green, blue: red deduplicated) + 4 dips = 12
    a.equal(parse(u.svg).querySelectorAll('linearGradient').length, 12);
  });
  test('repeat tile height is lcm(unit picks, colour order length)', function (a) {
    var m = [[1, 0], [0, 1]];                       // 2 picks, order length 4 → 4
    var doc = parse(R.repeatSVG(m, Object.assign({ cell: 10, nx: 1, ny: 1 }, multi)));
    a.equal(doc.querySelector('pattern').getAttribute('height'), '40');
    var m3 = [[1, 0], [0, 1], [1, 1]];              // 3 picks, length 4 → 12
    doc = parse(R.repeatSVG(m3, Object.assign({ cell: 10, nx: 1, ny: 1, style: 'woven' }, multi)));
    a.equal(doc.querySelector('pattern').getAttribute('height'), '120');
    a.equal(doc.getElementsByTagName('parsererror').length, 0);
  });
  test('repeat tile falls back to the unit when the colour repeat is huge', function (a) {
    a.equal(R.tileRows(1000, 999), 1000);
    a.equal(R.tileRows(4, 6), 12);
  });
  test('weft colours are normalised (no markup can leak in)', function (a) {
    var u = R.unitSVG([[1]], { cell: 10, values: ['1'], warpColor: '#000000', weftColors: ['"><script>'] });
    a.ok(u.svg.indexOf('<script') < 0);
  });
  // ---- multi-colour warps
  test('flat: warp runs split where the warp colour changes', function (a) {
    var u = R.unitSVG([[1, 1, 1, 1]], { cell: 10, values: ['15'], showLabels: false, style: 'flat',
      warpColors: ['#ff0000', '#ff0000', '#0000ff'], weftColor: '#ffffff' });
    // ends: R R B R → runs R R | B | R
    var doc = parse(u.svg);
    a.equal(fills(doc, 'rect[fill="#ff0000"]').length, 2);
    a.equal(fills(doc, 'rect[fill="#0000ff"]').length, 1);
  });
  test('unit swatch row shows each end colour, merged into runs', function (a) {
    var u = R.unitSVG([[1, 0, 1, 0]], { cell: 10, values: ['5'], warpColors: ['#ff0000', '#ff0000', '#00ff00'], weftColor: '#ffffff' });
    a.deepEqual(fills(parse(u.svg), '.warp-swatches rect'), ['#ff0000', '#00ff00', '#ff0000']);
  });
  test('unit grid sits below the warp swatch row', function (a) {
    var u = R.unitSVG([[1]], { cell: 20, values: ['1'], warpColor: '#000000', weftColor: '#ffffff' });
    var sw = parse(u.svg).querySelector('.warp-swatches rect');
    a.ok(+sw.getAttribute('y') + +sw.getAttribute('height') <= u.layout.y0);
  });
  test('woven: one gradient pair per distinct warp colour', function (a) {
    var u = R.unitSVG([[1, 0], [0, 1]], { cell: 10, values: ['1', '2'], style: 'woven',
      warpColors: ['#111111', '#eeeeee', '#111111'], weftColor: '#888888' });
    // 2×2 warp + 2×1 weft + 4 dips = 10
    a.equal(parse(u.svg).querySelectorAll('linearGradient').length, 10);
  });
  test('woven: warp segments use their end colour', function (a) {
    var u = R.unitSVG([[1, 1]], { cell: 10, values: ['3'], style: 'woven', showLabels: false,
      warpColors: ['#111111', '#eeeeee'], weftColor: '#888888' });
    var segs = Array.prototype.filter.call(parse(u.svg).querySelectorAll('rect'), function (r) {
      return /wv-warp-/.test(r.getAttribute('fill'));
    }).map(function (r) { return r.getAttribute('fill').slice(-3); });
    a.deepEqual(segs, ['-0)', '-1)']);
  });
  test('repeat tile width is lcm(unit ends, warp order length)', function (a) {
    var m = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];    // 3 ends, warp order 2 → 6 ends; weft order 4 → 12 picks
    var doc = parse(R.repeatSVG(m, { cell: 10, nx: 1, ny: 1, warpColors: ['#111111', '#eeeeee'],
      weftColors: ['#ff0000', '#00ff00', '#ff0000', '#0000ff'] }));
    var pat = doc.querySelector('pattern');
    a.equal(pat.getAttribute('width'), '60'); a.equal(pat.getAttribute('height'), '120');
    var svg = doc.documentElement;
    a.equal(svg.getAttribute('width'), '30'); a.equal(svg.getAttribute('height'), '30');
  });
  // ---- repeat sized in threads
  test('repeat sized by threads is exactly ends × picks cells', function (a) {
    var m = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];     // 3×3 unit; 10 ends is 3⅓ units
    var doc = parse(R.repeatSVG(m, Object.assign({ cell: 5, ends: 10, picks: 7, nx: 99, ny: 99 }, colors)));
    var svg = doc.documentElement;
    a.equal(svg.getAttribute('width'), '50'); a.equal(svg.getAttribute('height'), '35');
    a.equal(doc.querySelector('pattern').getAttribute('width'), '15');
  });
  test('unit borders in thread mode stop at the piece edge', function (a) {
    var m = [[1, 0], [0, 1]];
    var s = R.repeatSVG(m, Object.assign({ cell: 10, ends: 5, picks: 4, showBorders: true }, colors));
    var d = parse(s).querySelector('path[stroke-dasharray]').getAttribute('d');
    // verticals at x = 0, 20, 40 (50 wide); horizontals at y = 0, 20, 40 (40 tall)
    a.equal((d.match(/v40/g) || []).length, 3);
    a.equal((d.match(/h50/g) || []).length, 3);
  });
  test('thread mode ignores nx/ny; unit mode ignores missing ends', function (a) {
    var m = [[1, 0], [0, 1]];
    var units = parse(R.repeatSVG(m, Object.assign({ cell: 10, nx: 3, ny: 2 }, colors))).documentElement;
    a.equal(units.getAttribute('width'), '60'); a.equal(units.getAttribute('height'), '40');
  });
  test('brocade silk: well-formed, sheen instead of grain, one rect per float', function (a) {
    var m = [[1, 1, 0, 0], [1, 0, 0, 0], [0, 0, 1, 1], [0, 0, 1, 0]];
    var o = { cell: 10, warpColors: ['#1f2a44'], weftColors: ['#c9a227'], values: [], style: 'silk' };
    var u = R.unitSVG(m, o).svg;
    var doc = new DOMParser().parseFromString(u, 'image/svg+xml');
    a.ok(!doc.querySelector('parsererror'), 'parses');
    a.ok(/id="wv-sheen-/.test(u) && /fill="url\(#wv-sheen-/.test(u), 'sheen gradient used');
    a.ok(!/filter="url\(#wv-grain-/.test(u), 'no vinyl grain');
    var warpId = /id="(wv-warp-[a-z0-9]+-0)"/.exec(u)[1], weftId = /id="(wv-weft-[a-z0-9]+-0)"/.exec(u)[1];
    var count = function (id) { return u.split('fill="url(#' + id + ')"').length - 1; };
    // warp floats (vertical runs of 1, not wrapping): col0 rows0-1, col1 row0, col2 rows2-3, col3 row2 → 4
    a.equal(count(warpId), 4);
    // weft floats (horizontal runs of 0): row0 1, row1 1, row2 1, row3 2 → 5
    a.equal(count(weftId), 5);
    var rp = R.repeatSVG(m, Object.assign({}, o, { nx: 2, ny: 2 }));
    a.ok(/fill="url\(#wv-sheen-/.test(rp) && !/filter="url\(#wv-grain-/.test(rp), 'repeat uses sheen');
  });
  test('brocade silk draws the pattern weft too', function (a) {
    var B = window.WeaveBrocade, b = B.build([[1, 0], [0, 1]], [[1, 1], [1, 1]], { ratio: 1, tie: 4, step: 2 });
    var u = R.unitSVG(b.matrix, { cell: 10, warpColors: ['#000000'], weftColors: ['#ffffff'], values: [], style: 'silk',
      brocade: { rows: b.rows, color: '#c9a227' } }).svg;
    a.ok(/class="brocade"/.test(u) && /id="wv-broc-/.test(u));
  });
})();
