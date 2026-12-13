/* Tests for js/core.js — the mathematical correctness criteria in PROJECT.md §6. */
(function () {
  'use strict';
  var C = window.WeaveCore;
  var DEF = { lsbLeft: true, oneIsWarpUp: true };

  function mat(text, opts) {
    var v = C.parseInput(text).values;
    var o = Object.assign({ width: C.inferWidth(v) }, DEF, opts || {});
    return C.buildMatrix(v, o).matrix;
  }
  function cls(text, opts) { return C.classify(mat(text, opts)); }
  function tile(m, kx, ky) {
    var out = [];
    for (var j = 0; j < ky; j++) m.forEach(function (row) {
      var r = [];
      for (var i = 0; i < kx; i++) r = r.concat(row);
      out.push(r);
    });
    return out;
  }

  // ---- binary codes (the only input the UI accepts)
  function codes(text) {
    var p = C.parseCodes(text);
    return C.buildMatrix(p.values, Object.assign({ width: p.width }, DEF)).matrix;
  }
  test('parseCodes: spaces, commas, semicolons and new lines separate codes', function (a) {
    var p = C.parseCodes(' 10, 01 11;00\n1,,0110 ');
    a.equal(p.values.length, 6);
    a.deepEqual(p.lengths, [2, 2, 2, 2, 1, 4]);
    a.equal(p.width, 4);
    a.equal(p.errors.length, 0);
  });
  test('parseCodes: anything but 0 and 1 is an error', function (a) {
    var p = C.parseCodes('101 12 abc 1.0 -1 0b11');
    a.equal(p.values.length, 1);
    a.equal(p.errors.length, 5);
    a.ok(/binary code/.test(p.errors[0]));
  });
  test('parseCodes: empty input gives no codes and no errors', function (a) {
    var p = C.parseCodes(' \n ');
    a.equal(p.values.length, 0); a.equal(p.errors.length, 0); a.equal(p.width, 1);
  });
  test('parseCodes: leading and trailing 0s count towards the width', function (a) {
    var p = C.parseCodes('0010 0000');
    a.equal(p.width, 4);
    a.deepEqual(codes('0010 0000'), [[0, 0, 1, 0], [0, 0, 0, 0]]);
  });
  test('a code reads exactly like its row: digit k is end k+1', function (a) {
    a.deepEqual(codes('1100 0110 0011 1001'), [[1, 1, 0, 0], [0, 1, 1, 0], [0, 0, 1, 1], [1, 0, 0, 1]]);
  });
  test('codeToValue / valueToCode round trip, with padding and truncation', function (a) {
    ['0', '1', '10', '01', '0110', '1000000000000000000000000000000000000000000000000000000000000001'].forEach(function (s) {
      a.equal(C.valueToCode(C.codeToValue(s), s.length), s);
    });
    a.equal(C.codeToValue('1101'), 11n);           // digit k is bit k
    a.equal(C.valueToCode(1n, 4), '1000');         // padded on the right
    a.equal(C.valueToCode(C.codeToValue('110011'), 3), '110');   // first W digits kept
  });
  test('long codes keep only the first W digits', function (a) {
    var p = C.parseCodes('110011 01');
    var b = C.buildMatrix(p.values, Object.assign({ width: 3 }, DEF));
    a.deepEqual(b.matrix, [[1, 1, 0], [0, 1, 0]]);
    a.deepEqual(b.truncated, [0]);
  });
  test('example codes give the named structures', function (a) {
    a.equal(C.classify(codes('10 01')).id, 'plain');
    a.equal(C.classify(codes('1100 0110 0011 1001')).name, '2/2 twill');
    a.equal(C.classify(codes('1110 0111 1011 1101')).name, '3/1 twill');
    a.equal(C.classify(codes('1100 1100 0011 0011')).id, 'basket');
    a.equal(C.classify(codes('10000 00100 00001 01000 00010')).id, 'satin');
  });

  // ---- legacy decimal parsing (old links and JSON files only)
  test('legacy parse: commas, spaces, semicolons, newlines', function (a) {
    var p = C.parseInput(' 1, 2 3;4\n5,,6 ');
    a.deepEqual(p.values, [1n, 2n, 3n, 4n, 5n, 6n]);
    a.equal(p.errors.length, 0);
  });
  test('legacy parse: rejects non-integers', function (a) {
    var p = C.parseInput('1, 2.5, x, 0x10');
    a.deepEqual(p.values, [1n]);
    a.equal(p.errors.length, 3);
  });
  test('legacy parse: decimal n and its binary code give the same row', function (a) {
    a.deepEqual(mat('3,6,12,9'), codes('1100 0110 0011 1001'));
  });

  // ---- bit length / width
  test('bitLength and inferWidth', function (a) {
    a.equal(C.bitLength(0n), 0); a.equal(C.bitLength(1n), 1); a.equal(C.bitLength(8n), 4);
    a.equal(C.bitLength(255n), 8); a.equal(C.bitLength(1n << 100n), 101);
    a.equal(C.inferWidth([]), 1); a.equal(C.inferWidth([0n]), 1); a.equal(C.inferWidth([3n, 9n]), 4);
  });

  // ---- encoding
  test('buildMatrix: LSB-left', function (a) {
    a.deepEqual(C.buildMatrix([5n], { width: 4, lsbLeft: true, oneIsWarpUp: true }).matrix, [[1, 0, 1, 0]]);
  });
  test('buildMatrix: MSB-left', function (a) {
    a.deepEqual(C.buildMatrix([5n], { width: 4, lsbLeft: false, oneIsWarpUp: true }).matrix, [[0, 1, 0, 1]]);
  });
  test('buildMatrix: 1 means weft up inverts cells', function (a) {
    a.deepEqual(C.buildMatrix([5n], { width: 4, lsbLeft: true, oneIsWarpUp: false }).matrix, [[0, 1, 0, 1]]);
  });
  test('buildMatrix: truncates to the low W bits and reports which picks', function (a) {
    var b = C.buildMatrix([37n, 3n], { width: 4, lsbLeft: true, oneIsWarpUp: true }); // 37 = 100101b
    a.deepEqual(b.matrix[0], [1, 0, 1, 0]);    // low 4 bits = 0101 = 5
    a.deepEqual(b.truncated, [0]);
    a.equal(C.truncateValue(37n, 4), 5n);
  });
  test('rowToValue inverts buildMatrix for all option combinations', function (a) {
    var vals = [0n, 1n, 2n, 5n, 6n, 13n, 255n, 170n, 1023n];
    [true, false].forEach(function (lsb) {
      [true, false].forEach(function (up) {
        var o = { width: 10, lsbLeft: lsb, oneIsWarpUp: up };
        C.buildMatrix(vals, o).matrix.forEach(function (row, i) {
          a.equal(C.rowToValue(row, o), vals[i], 'lsb=' + lsb + ' up=' + up + ' v=' + vals[i]);
        });
      });
    });
  });

  // ---- periodicity
  test('minimalPeriods finds the smallest repeat of a tiled unit', function (a) {
    var base = mat('3,6,12,9');
    a.deepEqual(C.minimalPeriods(tile(base, 3, 2)), { px: 4, py: 4 });
    a.deepEqual(C.minimalPeriods(mat('1,2,1,2,1,2')), { px: 2, py: 2 });
    a.deepEqual(C.minimalPeriods([[1, 1, 1]]), { px: 1, py: 1 });
  });

  // ---- floats
  test('longestCyclicRun wraps around and flags constant arrays', function (a) {
    a.equal(C.longestCyclicRun([1, 0, 0, 1]), 2);
    a.equal(C.longestCyclicRun([1, 1, 0, 1]), 3);
    a.equal(C.longestCyclicRun([0, 0, 0]), Infinity);
  });
  test('floats: plain weave = 1, 3/1 twill = 3', function (a) {
    var f = C.floats(mat('1,2'));
    a.equal(f.maxWeftFloat, 1); a.equal(f.maxWarpFloat, 1);
    f = C.floats(mat('7,14,13,11'));
    a.equal(f.maxWeftFloat, 3); a.equal(f.maxWarpFloat, 3);
  });
  test('floats: detects ends and picks that never interlace', function (a) {
    var f = C.floats(C.buildMatrix([1n, 1n],
      { width: 2, lsbLeft: true, oneIsWarpUp: true }).matrix);   // col 0 all up, col 1 all down
    a.deepEqual(f.deadEnds, [0, 1]);
    a.deepEqual(f.deadPicks, []);
    f = C.floats(C.buildMatrix([0n, 1n], { width: 2, lsbLeft: true, oneIsWarpUp: true }).matrix);
    a.deepEqual(f.deadPicks, [0]);
  });

  // ---- classification
  test('classify: plain weave', function (a) {
    var r = cls('1,2'); a.equal(r.id, 'plain'); a.equal(r.face, 'balanced');
    a.equal(cls('2,1').id, 'plain');
    a.equal(cls('5,10,5,10').id, 'plain', 'plain drawn on a 4×4 unit');
  });
  test('classify: twills, notation and direction', function (a) {
    var r = cls('3,6,12,9');
    a.equal(r.id, 'twill'); a.equal(r.name, '2/2 twill'); a.ok(/S-twill/.test(r.detail), r.detail);
    r = cls('3,6,5'); a.equal(r.name, '2/1 twill'); a.equal(r.face, 'warp-faced');
    r = cls('7,14,13,11'); a.equal(r.name, '3/1 twill');
    r = cls('3,9,12,6'); a.equal(r.id, 'twill'); a.ok(/Z-twill/.test(r.detail), r.detail);
  });
  test('classify: MSB-left mirrors twill direction', function (a) {
    var r = cls('3,6,12,9', { lsbLeft: false });
    a.equal(r.id, 'twill'); a.ok(/Z-twill/.test(r.detail), r.detail);
  });
  test('classify: inverting a 3/1 twill gives a 1/3 twill', function (a) {
    var r = cls('7,14,13,11', { oneIsWarpUp: false });
    a.equal(r.name, '1/3 twill'); a.equal(r.face, 'weft-faced');
  });
  test('classify: compound twill notation', function (a) {
    // row 1,1,0,1,0,0 (= 2/1/1/2), shifted right each pick
    var row = [1, 1, 0, 1, 0, 0], m = [];
    for (var i = 0; i < 6; i++) m.push(row.map(function (_, c) { return row[((c - i) % 6 + 6) % 6]; }));
    var r = C.classify(m);
    a.equal(r.id, 'twill'); a.equal(r.name, '2/1/1/2 twill');
  });
  test('classify: satins and sateens with move number', function (a) {
    var r = cls('1,4,16,2,8');
    a.equal(r.id, 'satin'); a.ok(/5-end sateen/.test(r.name), r.name); a.ok(/counter\) 2/.test(r.detail), r.detail);
    r = cls('254,247,191,253,239,127,251,223');
    a.equal(r.id, 'satin'); a.ok(/8-end satin/.test(r.name), r.name); a.ok(/counter\) 3/.test(r.detail), r.detail);
    a.equal(r.face, 'warp-faced');
  });
  test('classify: 4-end "satin" (no valid move number) is not called satin', function (a) {
    // shift 2 on 4 ends is not coprime → regular shifted or unknown, never satin
    a.ok(cls('1,4,2,8').id !== 'satin');
  });
  test('classify: basket and ribs', function (a) {
    var r = cls('3,3,12,12'); a.equal(r.id, 'basket'); a.ok(/2×2 basket/.test(r.name), r.name);
    r = cls('1,1,2,2'); a.equal(r.id, 'warp-rib'); a.equal(r.name, '2/2 warp rib');
    r = cls('3,12'); a.equal(r.id, 'weft-rib'); a.equal(r.name, '2/2 weft rib');
    r = cls('3,3,3,12,12,12'); a.equal(r.id, 'extended-plain');
  });
  test('classify: no interlacing', function (a) {
    a.equal(cls('3,3').id, 'solid');
    a.equal(C.classify(C.buildMatrix([0n], { width: 3, lsbLeft: true, oneIsWarpUp: true }).matrix).id, 'solid');
  });
  test('classify: regular shifted (non-twill, non-satin) weave', function (a) {
    // 5 ends, two up per pick, shift 2: 3 → 12 → 17(=48 mod 31 rotated) …
    var row = [1, 1, 0, 0, 0], m = [];
    for (var i = 0; i < 5; i++) m.push(row.map(function (_, c) { return row[((c - 2 * i) % 5 + 5) % 5]; }));
    a.equal(C.classify(m).id, 'shifted');
  });
  test('classify: irregular pattern is unknown', function (a) {
    a.equal(cls('1,3,4').id, 'unknown');
  });
  test('classify is invariant under tiling the unit', function (a) {
    ['1,2', '3,6,12,9', '1,4,16,2,8', '3,3,12,12', '7,14,13,11'].forEach(function (s) {
      var base = mat(s);
      var t = C.classify(tile(base, 2, 3));
      var b = C.classify(base);
      a.equal(t.id, b.id, s); a.equal(t.name, b.name, s);
      a.deepEqual(t.repeat, b.repeat, s);
    });
  });
  test('classify is invariant under cyclic shift of the unit', function (a) {
    var base = mat('3,6,12,9');
    var shifted = base.slice(1).concat(base.slice(0, 1)).map(function (row) { return row.slice(2).concat(row.slice(0, 2)); });
    a.equal(C.classify(shifted).name, '2/2 twill');
  });
  test('gcd', function (a) { a.equal(C.gcd(12, 8), 4); a.equal(C.gcd(5, 3), 1); a.equal(C.gcd(-4, 6), 2); });
  // ---- weft colour order
  test('parseColorOrder: letters, counts, separators', function (a) {
    a.deepEqual(C.parseColorOrder('A B C', 3).seq, [0, 1, 2]);
    a.deepEqual(C.parseColorOrder('2A B 2A C', 3).seq, [0, 0, 1, 0, 0, 2]);
    a.deepEqual(C.parseColorOrder('aab', 2).seq, [0, 0, 1]);
    a.deepEqual(C.parseColorOrder('3a,1b', 2).seq, [0, 0, 0, 1]);
    a.deepEqual(C.parseColorOrder('10A', 1).seq.length, 10);
  });
  test('parseColorOrder: empty means A; errors for unknown letters and junk', function (a) {
    a.deepEqual(C.parseColorOrder('', 2), { seq: [0], errors: [] });
    var r = C.parseColorOrder('A C', 2);
    a.deepEqual(r.seq, [0]); a.equal(r.errors.length, 1);
    r = C.parseColorOrder('A 2', 2);
    a.equal(r.errors.length, 1);
    r = C.parseColorOrder('0A B', 2);
    a.deepEqual(r.seq, [1]); a.equal(r.errors.length, 1);
  });
  test('parseColorOrder: length is capped', function (a) {
    var r = C.parseColorOrder('5000A', 1);
    a.equal(r.seq.length, 1024); a.equal(r.errors.length, 1);
  });
  // ---- colour gradients
  test('gradientPositions: 0 to 1 evenly; mirrored runs back without repeating the ends', function (a) {
    a.deepEqual(C.gradientPositions(5, false), [0, 0.25, 0.5, 0.75, 1]);
    a.deepEqual(C.gradientPositions(5, true), [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25]);
    a.deepEqual(C.gradientPositions(1, false), [0, 1], 'at least two threads');
    a.equal(C.gradientPositions(99999, false).length, C.MAX_GRADIENT);
  });
  test('gradientSegment: picks the stop pair and the place between them', function (a) {
    a.deepEqual(C.gradientSegment(0, 3), { s: 0, u: 0 });
    a.deepEqual(C.gradientSegment(0.25, 3), { s: 0, u: 0.5 });
    a.deepEqual(C.gradientSegment(0.5, 3), { s: 1, u: 0 });
    a.deepEqual(C.gradientSegment(1, 3), { s: 1, u: 1 });
  });
  test('gradientMix: solid colours, starts with A, ends with B, share of B grows', function (a) {
    var seq = C.gradientMix(2, 40, false);
    a.equal(seq.length, 40);
    a.ok(seq.every(function (i) { return i === 0 || i === 1; }), 'only stop indices');
    a.equal(seq[0], 0); a.equal(seq[39], 1);
    var b = function (from, to) { return seq.slice(from, to).filter(function (i) { return i === 1; }).length; };
    a.ok(b(0, 10) < b(10, 20) && b(10, 20) < b(20, 30) && b(20, 30) < b(30, 40), 'B share rises by quarter');
    var total = seq.filter(function (i) { return i === 1; }).length;
    a.ok(Math.abs(total - 20) <= 1, 'about half B overall, got ' + total);
  });
  test('gradientMix: three stops go A → B → C; mirror is the exact reverse', function (a) {
    var seq = C.gradientMix(3, 21, false);
    a.equal(seq[0], 0); a.equal(seq[10], 1); a.equal(seq[20], 2);
    a.ok(seq.slice(0, 10).every(function (i) { return i <= 1; }), 'first half only A/B');
    a.ok(seq.slice(11).every(function (i) { return i >= 1; }), 'second half only B/C');
    var m = C.gradientMix(2, 12, true);
    a.equal(m.length, 22);
    for (var k = 1; k < 11; k++) a.equal(m[11 + k], m[11 - k], 'symmetric at ' + k);
  });
  test('lcm', function (a) { a.equal(C.lcm(4, 6), 12); a.equal(C.lcm(24, 1), 24); a.equal(C.lcm(5, 3), 15); });
  // ---- float control
  function maxFloat(m) {
    var f = C.floats(m);
    return Math.max(f.maxWeftFloat, f.maxWarpFloat);
  }
  function lcg(seed) {              // small deterministic PRNG for random-matrix tests
    return function () { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  }

  test('cyclicRuns: wraps round the end; constant line is one run', function (a) {
    a.deepEqual(C.cyclicRuns([1, 0, 0, 1]), [{ start: 1, length: 2, value: 0 }, { start: 3, length: 2, value: 1 }]);
    a.deepEqual(C.cyclicRuns([0, 0, 0]), [{ start: 0, length: 3, value: 0 }]);
  });
  test('findLongFloats: weft and warp floats over the limit, cyclic, longest first', function (a) {
    var row = [1, 0, 0, 0, 0, 0, 0, 0];              // weft float of 7 (positions 1–7)
    var m = [row, [0, 1, 0, 1, 0, 1, 0, 1], [1, 0, 1, 0, 1, 0, 1, 0], [0, 1, 0, 1, 0, 1, 0, 1]];
    var f = C.findLongFloats(m, 6);
    a.equal(f.length, 1);
    a.deepEqual(f[0], { dir: 'weft', index: 0, start: 1, length: 7, value: 0 });
    // A run that wraps: 0 0 1 0 0 0 0 0 → zeros at 3..7 and 0..1 = 7 long, starting at 3.
    f = C.findLongFloats([[0, 0, 1, 0, 0, 0, 0, 0], [1, 0, 1, 0, 1, 0, 1, 0], [0, 1, 0, 1, 0, 1, 0, 1], [1, 0, 1, 0, 1, 0, 1, 0]], 6);
    a.equal(f[0].start, 3); a.equal(f[0].length, 7);
    // Warp float: column 0 up for 7 of 8 picks.
    var col = [];
    for (var r = 0; r < 8; r++) col.push([r === 7 ? 0 : 1, r % 2, 1 - r % 2]);
    f = C.findLongFloats(col, 6);
    a.equal(f.length, 1); a.equal(f[0].dir, 'warp'); a.equal(f[0].length, 7);
  });
  test('findLongFloats: a constant line is an endless float even when the unit is short', function (a) {
    var f = C.findLongFloats([[0, 0, 0], [1, 0, 1], [0, 1, 0]], 6);
    a.equal(f.length, 1);
    a.equal(f[0].dir, 'weft'); a.equal(f[0].index, 0); a.equal(f[0].length, Infinity);
  });
  test('findLongFloats: nothing to report for standard weaves within the limit', function (a) {
    a.equal(C.findLongFloats(mat('1,2'), 2).length, 0);
    a.equal(C.findLongFloats(mat('254,247,191,253,239,127,251,223'), 7).length, 0);
    a.equal(C.findLongFloats(mat('254,247,191,253,239,127,251,223'), 6).length, 16);  // 8-end satin: floats of 7
  });
  test('bindFloats: one binding point splits a 7-float into pieces within 6', function (a) {
    var m = [[1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 0, 1, 0, 1, 0, 1], [1, 0, 1, 0, 1, 0, 1, 0], [0, 1, 0, 1, 0, 1, 0, 1]];
    var res = C.bindFloats(m, 6);
    a.equal(res.changes.length, 1);
    a.equal(res.remaining.length, 0);
    a.ok(maxFloat(res.matrix) <= 6);
    a.deepEqual(m[0], [1, 0, 0, 0, 0, 0, 0, 0], 'input is not modified');
  });
  test('bindFloats: a 14-float with limit 6 needs exactly 2 binding points', function (a) {
    var row = [1].concat(new Array(14).fill(0));
    var alt = row.map(function (_, i) { return (i + 1) % 2; }), inv = alt.map(function (x) { return 1 - x; });
    var res = C.bindFloats([row, alt, inv, alt], 6);
    a.equal(res.changes.length, 2);
    a.equal(res.remaining.length, 0);
  });
  test('bindFloats: leaves designs already within the limit untouched', function (a) {
    ['1,2', '3,6,12,9', '1,4,16,2,8'].forEach(function (s) {
      var res = C.bindFloats(mat(s), 6);
      a.equal(res.changes.length, 0, s);
      a.deepEqual(res.matrix, mat(s), s);
    });
  });
  test('bindFloats: fixes threads that never interlace', function (a) {
    var m = C.buildMatrix([0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n], { width: 8 }).matrix;   // nothing interlaces
    var res = C.bindFloats(m, 3);
    a.equal(res.remaining.length, 0);
    a.ok(maxFloat(res.matrix) <= 3);
    var f = C.floats(res.matrix);
    a.equal(f.deadEnds.length + f.deadPicks.length, 0);
  });
  test('bindFloats: an 8-end satin bound to limit 6 gets every float within 6', function (a) {
    var res = C.bindFloats(mat('254,247,191,253,239,127,251,223'), 6);
    a.equal(res.remaining.length, 0);
    a.ok(maxFloat(res.matrix) <= 6);
  });
  test('bindFloats: random designs end within the limit (limits 3–8)', function (a) {
    var rnd = lcg(42);
    for (var t = 0; t < 40; t++) {
      var W = 4 + Math.floor(rnd() * 28), H = 4 + Math.floor(rnd() * 28), bias = rnd();
      var m = [];
      for (var r = 0; r < H; r++) {
        var row = [];
        for (var c = 0; c < W; c++) row.push(rnd() < bias ? 1 : 0);
        m.push(row);
      }
      var limit = 3 + (t % 6);
      var res = C.bindFloats(m, limit);
      a.equal(res.remaining.length, 0, 'case ' + t + ' (' + W + '×' + H + ', limit ' + limit + ')');
      a.ok(maxFloat(res.matrix) <= limit, 'case ' + t);
    }
  });
  test('bindFloats: limits below 3 are raised to 3', function (a) {
    var m = C.buildMatrix([0n, 0n, 0n, 0n, 0n, 0n], { width: 6 }).matrix;
    var res = C.bindFloats(m, 1);
    a.equal(res.remaining.length, 0);
    var f = C.floats(res.matrix);
    a.ok(Math.max(f.maxWeftFloat, f.maxWarpFloat) <= 3);
    a.ok(f.maxWeftFloat > 1 || f.maxWarpFloat > 1, 'limit 1 was not applied literally');
  });
  test('bindFloats: changes are few compared with the floats removed', function (a) {
    // Two-tone jacquard-like block: satin left, sateen right → long floats only at the seam.
    var J = window.WeaveJacquard;
    var tones = new Uint8Array(40 * 40);
    for (var i = 0; i < tones.length; i++) tones[i] = (i % 40) >= 20 ? 1 : 0;
    var m = J.structureMap(tones, 40, 40, ['warp-satin5', 'weft-sateen5']);
    var res = C.bindFloats(m, 4);
    a.equal(res.remaining.length, 0);
    a.ok(res.changes.length <= 40, 'changes ' + res.changes.length);
  });
  test('faceFloatLengths: warp floats on warp-up cells, weft floats elsewhere, cyclic', function (a) {
    var C = window.WeaveCore;
    a.deepEqual(C.faceFloatLengths([[1, 0], [0, 1]]), [[1, 1], [1, 1]]);
    // 3/1 twill: every warp-up cell is in a warp float of 3, every weft-up cell a weft float of 1.
    var t = [[1, 1, 1, 0], [0, 1, 1, 1], [1, 0, 1, 1], [1, 1, 0, 1]];
    C.faceFloatLengths(t).forEach(function (row, r) {
      row.forEach(function (len, c) { a.equal(len, t[r][c] ? 3 : 1, r + ',' + c); });
    });
    // Wrapping run and a dead pick.
    var m = [[0, 1, 0, 0], [1, 1, 1, 1]];
    var L = C.faceFloatLengths(m);
    a.equal(L[0][0], 3, 'weft run wraps 2→3→0'); a.equal(L[0][2], 3);
    a.equal(L[1][0], 1, 'warp in column 0 is up only in row 1'); a.equal(L[0][1], Infinity, 'column 1 never goes down');
  });
})();
