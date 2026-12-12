/* Tests for js/brocade.js (supplementary pattern weft) and its rendering. */
(function () {
  'use strict';
  var B = window.WeaveBrocade, C = window.WeaveCore, R = window.WeaveRender;
  var plain = [[1, 0], [0, 1]];
  var full = function (h, w) { var m = []; for (var r = 0; r < h; r++) m.push(new Array(w).fill(1)); return m; };
  var empty = function (h, w) { var m = []; for (var r = 0; r < h; r++) m.push(new Array(w).fill(0)); return m; };
  var opts = function (o) { return Object.assign({ ratio: 1, tie: 4, step: 2, mode: 'continuous' }, o || {}); };

  test('brocade unit is lcm of ground, motif and tie-down sizes', function (a) {
    var b = B.build(plain, full(3, 3), opts());
    a.equal(b.error, '');
    a.equal(b.unitW, 12);          // lcm(2, 3, 4)
    a.equal(b.unitH, 6);           // lcm(2, 3, ratio·tiePeriod = 1·2)
    a.equal(b.matrix.length, 6); a.equal(b.matrix[0].length, 12);
    a.deepEqual(b.matrix[3].slice(0, 4), [0, 1, 0, 1], 'ground is tiled');
  });
  test('tiePeriod: pattern picks until tie-downs repeat', function (a) {
    a.equal(B.tiePeriod(4, 2), 2); a.equal(B.tiePeriod(4, 1), 4); a.equal(B.tiePeriod(4, 0), 1); a.equal(B.tiePeriod(5, 2), 5);
  });
  test('one pattern pick per `ratio` ground picks', function (a) {
    var b = B.build(plain, full(2, 2), opts({ ratio: 2 }));
    a.equal(b.rows.filter(Boolean).length, b.unitH / 2);
    a.ok(b.rows[0] === null && b.rows[1] !== null, 'after every 2nd ground pick');
  });
  test('inside the motif: face, with a tie-down every `tie` ends stepping by `step`', function (a) {
    var b = B.build(plain, full(2, 2), opts({ tie: 4, step: 1 }));
    // pattern pick p binds at ends c with (c − p) mod 4 = 0
    for (var p = 0; p < b.rows.length; p++) {
      var row = b.rows[p];
      for (var c = 0; c < b.unitW; c++) a.equal(row[c], ((c - p) % 4 + 4) % 4 === 0 ? B.BIND : B.FACE, 'p' + p + ' c' + c);
    }
  });
  test('outside the motif: back (continuous) or none (discontinuous)', function (a) {
    var m = [[1, 0, 0, 0]];
    var c = B.build(plain, m, opts()).rows[0], d = B.build(plain, m, opts({ mode: 'discontinuous' })).rows[0];
    a.deepEqual(Array.from(c.slice(1, 4)), [B.BACK, B.BACK, B.BACK]);
    a.deepEqual(Array.from(d.slice(1, 4)), [B.NONE, B.NONE, B.NONE]);
  });
  test('face floats never exceed tie − 1 inside a full motif', function (a) {
    [[3, 1], [4, 2], [6, 1], [8, 3]].forEach(function (ts) {
      var info = B.analyze(B.build(plain, full(4, 4), opts({ tie: ts[0], step: ts[1] })).rows);
      a.equal(info.maxFace, ts[0] - 1, 'tie ' + ts[0]);
    });
  });
  test('analyze: coverage, back floats, empty picks, bobbins', function (a) {
    var info = B.analyze(B.build(plain, empty(2, 4), opts()).rows);
    a.equal(info.coverage, 0); a.equal(info.maxBack, Infinity); a.equal(info.emptyPicks, info.picks);
    var motif = [[1, 1, 0, 0, 1, 1, 0, 0]];                  // two separate patches per pick
    var d = B.analyze(B.build(plain, motif, opts({ mode: 'discontinuous', tie: 8 })).rows);
    a.equal(d.maxSegments, 2);
    var c = B.analyze(B.build(plain, motif, opts({ tie: 8 })).rows);
    a.equal(c.maxBack, 2);
  });
  test('longestRun is cyclic', function (a) {
    a.equal(B.longestRun(Uint8Array.from([1, 0, 1, 1]), 1), 3);
    a.equal(B.longestRun(Uint8Array.from([1, 1]), 1), Infinity);
    a.equal(B.longestRun(Uint8Array.from([0, 0]), 1), 0);
  });
  test('too-large units are refused with a message', function (a) {
    var b = B.build(empty(1, 255), full(1, 254), opts({ tie: 2 }));
    a.ok(b.error.length > 0);
  });
  test('back view: mirrored, ground complemented, pattern visibility swapped', function (a) {
    var b = B.build([[1, 0, 0, 0]], [[1, 1, 0, 0]], opts({ tie: 2, step: 0 }));
    // front row: c0 bind (2), c1 face (1), c2 back (3), c3 back (3)
    a.deepEqual(Array.from(b.rows[0]), [2, 1, 3, 3]);
    var bv = B.backView(b.matrix, b.rows);
    a.deepEqual(bv.matrix[0], [1, 1, 1, 0]);
    a.deepEqual(Array.from(bv.rows[0]), [B.FACE, B.FACE, B.BACK, B.FACE]);
  });
  test('built-in motifs are rectangular binary codes', function (a) {
    Object.keys(B.MOTIFS).forEach(function (k) {
      var p = C.parseCodes(B.MOTIFS[k].join(' '));
      a.equal(p.errors.length, 0, k);
      a.ok(p.lengths.every(function (n) { return n === p.width; }), k + ' rows all ' + p.width + ' long');
    });
  });
  test('render: pattern weft appears in both styles and windows', function (a) {
    var b = B.build(plain, full(2, 2), opts());
    var o = { cell: 10, warpColors: ['#000000'], weftColors: ['#ffffff'], values: [], brocade: { rows: b.rows, color: '#c9a227' } };
    ['flat', 'woven'].forEach(function (style) {
      var u = R.unitSVG(b.matrix, Object.assign({ style: style }, o)).svg;
      var doc = new DOMParser().parseFromString(u, 'image/svg+xml');
      a.ok(!doc.querySelector('parsererror'), style + ' unit parses');
      a.ok(doc.querySelectorAll('g.brocade rect').length > 0, style + ' unit has pattern weft');
      var rp = R.repeatSVG(b.matrix, Object.assign({ style: style, nx: 2, ny: 2 }, o));
      a.ok(/class="brocade"/.test(rp), style + ' repeat has pattern weft');
    });
    var flat = R.unitSVG(b.matrix, Object.assign({ style: 'flat' }, o)).svg;
    a.ok(flat.indexOf('#c9a227') >= 0, 'flat uses the pattern colour');
  });
  test('render: no brocade option, no brocade layer', function (a) {
    a.ok(!/class="brocade"/.test(R.unitSVG(plain, { cell: 10, warpColor: '#000', weftColor: '#fff', values: [] }).svg));
  });
})();
