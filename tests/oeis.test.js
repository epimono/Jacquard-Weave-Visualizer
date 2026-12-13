/* Tests for js/oeis.js (integer sequences as picks). No network: terms are given as text. */
(function () {
  'use strict';
  var O = window.WeaveOEIS;
  var str = function (rows) { return rows.map(function (r) { return r.join(''); }); };

  test('oeis: A-numbers are normalised', function (a) {
    a.equal(O.normalizeId('A1317'), 'A001317');
    a.equal(O.normalizeId(' a001317 '), 'A001317');
    a.equal(O.normalizeId('1317'), 'A001317');
    a.equal(O.normalizeId('A1234567'), 'A1234567');
    a.equal(O.normalizeId('Fibonacci'), '');
    a.equal(O.searchUrl('A000045'), 'https://oeis.org/search?fmt=json&q=id:A000045');
  });

  test('oeis: terms parse as big integers; junk is an error, signs are dropped', function (a) {
    var p = O.parseTerms('1, 3,5\n15 1103806595329');
    a.equal(p.terms.length, 5);
    a.equal(p.terms[4], 1103806595329n);
    a.equal(O.parseTerms('1, x, 2').errors.length, 1);
    var n = O.parseTerms('-5, 2');
    a.equal(n.negatives, 1); a.equal(n.terms[0], 5n);
  });

  test('oeis: Sierpinski A001317 as written is Pascal\'s triangle mod 2', function (a) {
    var t = O.toRows(O.parseTerms('1, 3, 5, 15, 17, 51, 85, 255').terms, 'numbers', 256);
    a.equal(t.width, 8);
    a.deepEqual(str(t.rows), ['00000001', '00000011', '00000101', '00001111',
      '00010001', '00110011', '01010101', '11111111']);
    // Row n, cell k from the right is C(n, k) mod 2.
    t.rows.forEach(function (row, n) {
      for (var k = 0; k < 8; k++) a.equal(row[7 - k], (k & n) === k && k <= n ? 1 : 0, 'n ' + n + ' k ' + k);
    });
  });

  test('oeis: layouts — mirrored puts bit k on end k+1; centred pads both sides', function (a) {
    var terms = O.parseTerms('1, 6, 13').terms;   // 1, 110, 1101
    a.deepEqual(str(O.toRows(terms, 'mirror', 256).rows), ['1000', '0110', '1011']);
    a.deepEqual(str(O.toRows(terms, 'centre', 256).rows), ['0100', '1100', '1101']);
    // Rule 90 terms (A038183) centred make the symmetric triangle.
    var r90 = O.toRows(O.parseTerms('1, 5, 17, 85').terms, 'centre', 256);
    a.deepEqual(str(r90.rows), ['0001000', '0010100', '0100010', '1010101']);
  });

  test('oeis: zero is a blank pick; long terms keep their lowest bits', function (a) {
    var t = O.toRows(O.parseTerms('0, 1').terms, 'numbers', 256);
    a.deepEqual(str(t.rows), ['0', '1']);
    var c = O.toRows(O.parseTerms('255, 1').terms, 'numbers', 4);
    a.equal(c.width, 4); a.equal(c.truncated, 1);
    a.deepEqual(str(c.rows), ['1111', '0001']);
  });

  // First 16 terms of each suggestion, from oeis.org (2026-12-13).
  var DATA = {
    A001317: '1,3,5,15,17,51,85,255,257,771,1285,3855,4369,13107,21845,65535',
    A038183: '1,5,17,85,257,1285,4369,21845,65537,327685,1114129,5570645,16843009,84215045,286331153,1431655765',
    A110240: '1,7,25,111,401,1783,6409,28479,102849,456263,1641433,7287855,26332369,116815671,420186569,1865727615',
    A038184: '1,7,21,107,273,1911,5189,28123,65793,460551,1381653,7039851,17829905,124809335,340873541,1840690907',
    A118108: '1,7,17,119,273,1911,4369,30583,69905,489335,1118481,7829367,17895697,125269879,286331153,2004318071',
    A118173: '1,3,5,15,29,55,93,247,477,887,1501,3959,7645,14199,24029,63351',
    A006977: '1,3,5,15,23,59,93,239,375,955,1501,3823,6007,15291,24029,61167',
    A000045: '0,1,1,2,3,5,8,13,21,34,55,89,144,233,377,610',
    A001045: '0,1,1,3,5,11,21,43,85,171,341,683,1365,2731,5461,10923',
    A001333: '1,1,3,7,17,41,99,239,577,1393,3363,8119,19601,47321,114243,275807',
    A000695: '0,1,4,5,16,17,20,21,64,65,68,69,80,81,84,85',
    A001196: '0,3,12,15,48,51,60,63,192,195,204,207,240,243,252,255',
    A000225: '0,1,3,7,15,31,63,127,255,511,1023,2047,4095,8191,16383,32767',
    A000040: '2,3,5,7,11,13,17,19,23,29,31,37,41,43,47,53'
  };

  test('oeis: every suggestion\'s recurrence reproduces its OEIS terms from the first one or two', function (a) {
    O.SUGGESTIONS.forEach(function (sg) {
      var want = O.parseTerms(DATA[sg.id]).terms;
      var start = /a\(n-2\)/.test(sg.rule) ? 2 : 1;
      var ext = O.extend(want.slice(0, start), sg.rule, want.length, 0);
      a.equal(ext.error, '', sg.id + ' error');
      a.deepEqual(ext.terms.map(String), want.map(String), sg.id + ' ' + sg.rule);
      var check = O.extend(want, sg.rule, want.length, 0);
      a.equal(check.mismatch, null, sg.id + ' given terms match');
      a.ok(check.checked >= want.length - 2, sg.id + ' checked ' + check.checked);
    });
  });

  test('oeis: recurrence language — precedence, a(n) = prefix, n, floor division, power', function (a) {
    var val = function (txt, n, terms) {
      var c = O.compile(txt);
      a.ok(c.ast, txt + ' parses: ' + c.error);
      return O.evaluate(c.ast, BigInt(n), function (i) { return terms[Number(i)]; });
    };
    a.equal(val('a(n) = 1 + 2 * 3', 0, []), 7n);
    a.equal(val('2^3^2', 0, []), 512n, 'power is right-associative');
    a.equal(val('-2^2', 0, []), -4n);
    a.equal(val('1 << 2 + 1', 0, []), 8n, 'shift looser than +');
    a.equal(val('6 and 3 xor 1 or 8', 0, []), 11n, 'and, then xor, then or');
    a.equal(val('-7 / 2', 0, []), -4n, 'division rounds down');
    a.equal(val('-7 mod 3', 0, []), 2n);
    a.equal(val('a(n-1) * n', 3, [5n, 6n, 7n]), 21n);
    a.equal(val('a(n/2)', 5, [10n, 11n, 12n]), 12n);
  });

  test('oeis: recurrence errors are reported, not thrown', function (a) {
    a.ok(O.compile('a(n-1) +').error, 'ends too soon');
    a.ok(O.compile('a(n-1)) ').error, 'stray bracket');
    a.ok(O.compile('alert(1)').error, 'unknown words are rejected');
    a.ok(O.compile('a(n-1) $ 2').error, 'unknown symbol');
    a.equal(O.compile('').error, '', 'empty is no recurrence');
    var e = O.extend([1n], 'a(n-1) + a(n-2)', 5, 0);
    a.equal(e.terms.length, 1); a.ok(/give more first terms/.test(e.error), e.error);
    var m = O.extend([1n, 1n, 2n, 4n], 'a(n-1) + a(n-2)', 6, 0);
    a.equal(m.mismatch, 3, 'a(3) = 4 is not 1 + 2');
    a.deepEqual(m.terms.map(String), ['1', '1', '2', '4', '6', '10'], 'given terms are kept');
    var big = O.extend([2n], 'a(n-1)^2', 30, 0);
    a.ok(/stopped/.test(big.error), 'runaway growth stops');
  });

  test('oeis: primes — isprime and nextprime, small and large', function (a) {
    var small = [];
    for (var i = 0n; i < 100n; i++) if (O.isPrime(i)) small.push(Number(i));
    a.equal(small.length, 25);
    a.equal(small.join(','), '2,3,5,7,11,13,17,19,23,29,31,37,41,43,47,53,59,61,67,71,73,79,83,89,97');
    a.equal(O.isPrime(3215031751n), false, 'strong pseudoprime to bases 2, 3, 5, 7');
    a.equal(O.isPrime(2n ** 61n - 1n), true, 'Mersenne prime M61');
    a.equal(O.nextPrime(0n), 2n); a.equal(O.nextPrime(2n), 3n); a.equal(O.nextPrime(89n), 97n);
    a.equal(O.nextPrime(1000000000000n), 1000000000039n);
    var c = O.compile('isprime(n) * n');
    a.equal(O.evaluate(c.ast, 7n, null), 7n); a.equal(O.evaluate(c.ast, 9n, null), 0n);
    var e = O.extend([2n], 'nextprime(a(n-1))', 1000, 1);
    a.equal(e.terms.length, 1000); a.equal(e.terms[999], 7919n, 'the 1000th prime');
  });

  test('oeis: the offset sets n for the first term', function (a) {
    var e = O.extend([1n], 'a(n-1) * n', 5, 1);   // factorials from 1! = 1
    a.deepEqual(e.terms.map(String), ['1', '2', '6', '24', '120']);
  });

  test('oeis: the JSON answer is read', function (a) {
    var s = O.fromJSON([{ number: 1317, name: 'Sierpinski', data: '1,3,5', offset: '0,2' }]);
    a.deepEqual(s, { id: 'A001317', name: 'Sierpinski', terms: '1,3,5', offset: 0 });
    a.equal(O.fromJSON([]), null);
    a.equal(O.fromJSON(null), null);
  });
})();
