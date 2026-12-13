/* Tests for js/automaton.js (cellular automata, after Taalman's AutoScarf, Bridges 2026). */
(function () {
  'use strict';
  var A = window.WeaveAutomaton;
  var str = function (row) { return row.join(''); };
  var run = function (o) { return A.run(Object.assign({ rule: 90, layout: 'grid', cells: 7, generations: 4, start: 'single', edges: 'wrap' }, o)); };

  test('automaton: the four named rules do what their sentences say', function (a) {
    var count = { 90: function (L, C, R) { return L + R === 1; }, 22: function (L, C, R) { return L + C + R === 1; },
      150: function (L, C, R) { return (L + C + R) % 2 === 1; }, 105: function (L, C, R) { return (L + C + R) % 2 === 0; } };
    A.RULES.forEach(function (r) {
      for (var i = 0; i < 8; i++) {
        var L = i >> 2 & 1, C = i >> 1 & 1, R = i & 1;
        a.equal(A.apply(r.number, L, C, R), count[r.number](L, C, R) ? 1 : 0, r.name + ' on ' + L + C + R);
      }
    });
  });

  test('automaton: rule 90 from one cell (grid, wrap) spreads as the Sierpinski triangle', function (a) {
    var rows = run({}).rows.map(str);
    a.deepEqual(rows, ['0001000', '0010100', '0100010', '1010101']);
    // Away from the edges, generation g has cell j (from the centre) live iff C(g, (g+j)/2) is odd.
    var big = run({ cells: 65, generations: 30 }).rows, mid = 32;
    var binomOdd = function (n, k) { return (k & n) === k; };   // Lucas: C(n,k) odd iff k ⊆ n bitwise
    for (var g = 0; g < 30; g++) for (var j = -g; j <= g; j++) {
      var want = (g + j) % 2 === 0 && binomOdd(g, (g + j) / 2) ? 1 : 0;
      a.equal(big[g][mid + j], want, 'g ' + g + ' j ' + j);
    }
  });

  test('automaton: edges wrap, stay off or stay live', function (a) {
    var o = { cells: 5, generations: 2, start: 'custom', code: '10000' };
    a.equal(str(run(Object.assign({ edges: 'wrap' }, o)).rows[1]), '01001');
    a.equal(str(run(Object.assign({ edges: 'off' }, o)).rows[1]), '01000');
    a.equal(str(run(Object.assign({ edges: 'on' }, o)).rows[1]), '11001');
    a.equal(str(run({ cells: 5, generations: 2, start: 'custom', code: '00000', edges: 'on' }).rows[1]), '10001');
  });

  test('automaton: starts — custom repeats, symmetric is a palindrome, random is reproducible', function (a) {
    a.equal(str(A.firstRow(7, 'custom', { code: '110' })), '1101101');
    a.equal(str(A.firstRow(4, 'single')), '0100');
    for (var s = 1; s < 20; s++) {
      var row = A.firstRow(11, 'symmetric', { seed: s });
      a.equal(str(row), str(row.slice().reverse()), 'seed ' + s);
    }
    a.equal(str(A.firstRow(30, 'random', { seed: 7 })), str(A.firstRow(30, 'random', { seed: 7 })));
    a.ok(str(A.firstRow(30, 'random', { seed: 7 })) !== str(A.firstRow(30, 'random', { seed: 8 })), 'seeds differ');
  });

  test('automaton: the repeat found is a real repeat', function (a) {
    ['grid', 'brick', 'lock'].forEach(function (layout) {
      [90, 22, 150, 105].forEach(function (rule) {
        var r = run({ layout: layout, rule: rule, cells: 8, generations: 600, start: 'random', seed: 3 });
        a.ok(r.cycle, layout + ' rule ' + rule + ' repeats within 600');
        var s = r.cycle.start, p = r.cycle.period;
        if (layout !== 'grid') a.equal(p % 2, 0, 'staggered period is even');
        for (var g = s; g + p < r.rows.length && g < s + 3 * p; g++) {
          a.equal(str(r.rows[g + p]), str(r.rows[g]), layout + ' rule ' + rule + ' generation ' + g);
        }
      });
    });
  });

  test('automaton: staggered rows use the two cells below and the cell two rows down', function (a) {
    var rows = run({ layout: 'brick', cells: 5, generations: 3, start: 'custom', code: '00100' }).rows.map(str);
    // Odd row: L = (r−1, k), R = (r−1, k+1). Even row: L = (r−1, k−1), R = (r−1, k).
    a.deepEqual(rows, ['00100', '01100', '01010']);
    var c = run({ layout: 'brick', rule: 150, cells: 5, generations: 3, start: 'custom', code: '00100' }).rows.map(str);
    // LCR-odd: generation 2 counts C = generation 0 too.
    a.deepEqual(c, ['00100', '01100', '01110']);
  });

  test('automaton: cells become threads (grid, brick, lock)', function (a) {
    var rows = [[1, 0], [0, 1]];
    a.deepEqual(A.toMatrix(rows, 'grid', 2), [[1, 1, 0, 0], [1, 1, 0, 0], [0, 0, 1, 1], [0, 0, 1, 1]]);
    // Brick: cells 2 ends wide; odd generations shifted right one end (wrapping).
    a.deepEqual(A.toMatrix(rows, 'brick', 1), [[1, 1, 0, 0], [1, 0, 0, 1]]);
    // Lock: columns 2k + p hold generations of parity p, two picks tall; odd columns start one pick down.
    a.deepEqual(A.toMatrix(rows, 'lock', 1), [[1, 0, 0, 0], [1, 0, 0, 1]]);
    // As one repeat (cyclic), the pick above the first is the last generation, so the matrix tiles.
    a.deepEqual(A.toMatrix(rows, 'lock', 1, true), [[1, 0, 0, 1], [1, 0, 0, 1]]);
    var m = A.toMatrix([[1, 0, 1]], 'brick', 3);
    a.equal(m.length, 3); a.equal(m[0].length, 18);
  });
})();
