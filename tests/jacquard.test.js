/* Tests for js/jacquard.js (image → jacquard design). Synthetic gray images; no canvas needed. */
(function () {
  'use strict';
  var J = window.WeaveJacquard, C = window.WeaveCore;

  function fill(w, h, f) {
    var g = new Float64Array(w * h);
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) g[r * w + c] = f(r, c);
    return g;
  }

  test('structure library: every structure interlaces and covers are ordered dark → light', function (a) {
    var prev = 1.01;
    J.STRUCTURES.forEach(function (s) {
      var f = C.floats(s.m);
      a.ok(f.deadEnds.length === 0 && f.deadPicks.length === 0, s.id + ' interlaces');
      a.ok(s.cover <= prev + 1e-9, s.id + ' cover order');
      prev = s.cover;
    });
  });
  test('structure library: classifier agrees with the names', function (a) {
    a.equal(C.classify(J.byId('plain').m).id, 'plain');
    a.equal(C.classify(J.byId('twill31').m).name, '3/1 twill');
    a.equal(C.classify(J.byId('twill13').m).name, '1/3 twill');
    a.equal(C.classify(J.byId('warp-satin5').m).id, 'satin');
    a.equal(C.classify(J.byId('weft-sateen5').m).id, 'satin');
    a.equal(C.classify(J.byId('basket22').m).id, 'basket');
  });
  test('defaults exist for 2–5 tones and reference real structures', function (a) {
    [2, 3, 4, 5].forEach(function (k) {
      a.equal(J.DEFAULTS[k].length, k);
      J.DEFAULTS[k].forEach(function (id) { a.ok(J.byId(id), id); });
    });
  });
  test('toGray: luminance, and transparency counts as white', function (a) {
    var g = J.toGray([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0], 3, 1);
    a.equal(g[0], 0);
    a.ok(Math.abs(g[1] - 1) < 1e-9, 'white ≈ 1'); a.ok(Math.abs(g[2] - 1) < 1e-9, 'transparent ≈ 1');
  });
  test('adjust: stretch to full range and invert', function (a) {
    var g = J.adjust(Float64Array.from([0.25, 0.5, 0.75]), { stretch: true });
    a.deepEqual(Array.from(g), [0, 0.5, 1]);
    g = J.adjust(Float64Array.from([0.25]), { invert: true });
    a.equal(g[0], 0.75);
    g = J.adjust(Float64Array.from([0.4, 0.4]), { stretch: true });  // flat image: unchanged
    a.deepEqual(Array.from(g), [0.4, 0.4]);
  });
  test('quantize: equal bands, darkest = 0, white = k-1', function (a) {
    a.deepEqual(Array.from(J.quantize(Float64Array.from([0, 0.32, 0.34, 0.66, 0.67, 1]), 3)), [0, 0, 1, 1, 2, 2]);
  });
  test('structureMap: each region shows its structure in cloth coordinates', function (a) {
    // Left half tone 0 (plain), right half tone 1 (3/1 twill); 8×8.
    var tones = new Uint8Array(64);
    for (var i = 0; i < 64; i++) tones[i] = (i % 8) >= 4 ? 1 : 0;
    var m = J.structureMap(tones, 8, 8, ['plain', 'twill31']);
    var tw = J.byId('twill31').m;
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var want = c < 4 ? (r + c) % 2 === 0 ? 1 : 0 : tw[r % 4][c % 4];
        a.equal(m[r][c], want, 'cell ' + r + ',' + c);
      }
    }
  });
  test('convert (structures): a uniform image is exactly the tiled structure', function (a) {
    var g = fill(10, 10, function () { return 0.05; });           // darkest tone
    var m = J.convert(g, 10, 10, { method: 'structures', tones: 3, structures: ['warp-satin5', 'plain', 'weft-sateen5'] });
    var cls = C.classify(m);
    a.equal(cls.id, 'satin'); a.equal(cls.face, 'warp-faced');
  });
  test('convert (structures): dark and light halves give warp- and weft-faced regions; no dead threads', function (a) {
    var g = fill(20, 20, function (r, c) { return c < 10 ? 0 : 1; });
    var m = J.convert(g, 20, 20, { method: 'structures', tones: 2 });
    var leftUp = 0, rightUp = 0;
    m.forEach(function (row) { row.forEach(function (x, c) { if (c < 10) leftUp += x; else rightUp += x; }); });
    a.ok(leftUp > rightUp * 3, 'left (dark) shows mostly warp');
    var f = C.floats(m);
    a.equal(f.deadEnds.length + f.deadPicks.length, 0);
    a.ok(f.maxWeftFloat <= 5 && f.maxWarpFloat <= 5, 'floats bounded by the structures');
  });
  test('threshold: dark → warp up', function (a) {
    var m = J.threshold(Float64Array.from([0.1, 0.9, 0.49, 0.51]), 2, 2);
    a.deepEqual(m, [[1, 0], [1, 0]]);
  });
  test('dither: average warp-up share follows darkness', function (a) {
    [0.25, 0.5, 0.75].forEach(function (v) {
      var m = J.dither(fill(40, 40, function () { return v; }), 40, 40);
      var ones = 0;
      m.forEach(function (row) { row.forEach(function (x) { ones += x; }); });
      a.ok(Math.abs(ones / 1600 - (1 - v)) < 0.03, 'gray ' + v + ' → ' + ones / 1600);
    });
  });
  test('picksFor keeps the aspect ratio', function (a) {
    a.equal(J.picksFor(64, 240, 300), 80);
    a.equal(J.picksFor(10, 1000, 1), 1);
  });
  test('design round trip: matrix → codes → matrix', function (a) {
    var g = fill(12, 9, function (r, c) { return ((r * 7 + c * 3) % 10) / 10; });
    var m = J.convert(g, 12, 9, { method: 'structures', tones: 4 });
    var o = { width: 12, lsbLeft: true, oneIsWarpUp: true };
    var vals = m.map(function (row) { return C.rowToValue(row, o); });
    a.deepEqual(C.buildMatrix(vals, o).matrix, m);
  });
  test('detectRegions: finds each structure of a two-region design and nothing else', function (a) {
    var plain = J.byId('plain').m, satin = J.byId('warp-satin5').m;
    // 10 picks × 20 ends: plain on the left half, 5-end satin on the right half.
    var m = [];
    for (var r = 0; r < 10; r++) {
      var row = [];
      for (var c = 0; c < 20; c++) row.push(c < 10 ? plain[r % 2][c % 2] : satin[r % 5][c % 5]);
      m.push(row);
    }
    var R = J.detectRegions(m), iPlain = J.STRUCTURES.indexOf(J.byId('plain')), iSat = J.STRUCTURES.indexOf(J.byId('warp-satin5'));
    a.equal(R.grid[3][2], iPlain); a.equal(R.grid[3][17], iSat);
    a.equal(R.counts[iPlain] + R.counts[iSat] + R.none, 200);
    a.ok(R.counts[iPlain] >= 80 && R.counts[iSat] >= 80, 'most cells labelled: ' + R.counts[iPlain] + '/' + R.counts[iSat]);
  });
  test('detectRegions: every library structure tiled alone is recognised everywhere', function (a) {
    J.STRUCTURES.forEach(function (st, i) {
      var m = [];
      for (var r = 0; r < 60; r++) {          // 60 = a multiple of every structure size: no seam
        var row = [];
        for (var c = 0; c < 60; c++) row.push(st.m[r % st.m.length][c % st.m[0].length]);
        m.push(row);
      }
      var R = J.detectRegions(m);
      a.equal(R.counts[i], 3600, st.id);
    });
  });
})();
