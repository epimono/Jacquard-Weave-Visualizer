/*
 * oeis.js — integer sequences (OEIS, https://oeis.org) as designs: each term is one
 * pick, written in binary, and a 1 bit is a live cell. Pure (no DOM, no network):
 * the app fetches terms and uses these helpers. Exposes `WeaveOEIS`.
 */
(function (root) {
  'use strict';

  /**
   * Sequences that weave well, checked against oeis.org on 2026-12-13. `rule` is a
   * recurrence that, from the first term(s), reproduces every term oeis.org returns
   * (offset 0 for all of these). For the cellular automata, each row is the one
   * before shifted and combined bit by bit (rule 30: L xor (C or R), with L = a,
   * C = a << 1, R = a << 2 for rows growing one cell on each side).
   */
  var SUGGESTIONS = [
    { id: 'A001317', name: 'Sierpiński triangle (Pascal mod 2)', layout: 'numbers', rule: 'a(n-1) xor (a(n-1) << 1)' },
    { id: 'A038183', name: 'Rule 90 cellular automaton', layout: 'centre', rule: '(a(n-1) << 2) xor a(n-1)' },
    { id: 'A110240', name: 'Rule 30 cellular automaton', layout: 'centre', rule: 'a(n-1) xor ((a(n-1) << 1) or (a(n-1) << 2))' },
    { id: 'A038184', name: 'Rule 150 cellular automaton', layout: 'centre', rule: '(a(n-1) << 2) xor (a(n-1) << 1) xor a(n-1)' },
    { id: 'A118108', name: 'Rule 54 cellular automaton', layout: 'centre', rule: '((a(n-1) << 2) or a(n-1)) xor (a(n-1) << 1)' },
    { id: 'A118173', name: 'Rule 188 cellular automaton', layout: 'numbers', rule: '(a(n-1) xor (a(n-1) << 1)) or (a(n-1) and (a(n-1) << 2))' },
    { id: 'A006977', name: 'Rule 230 cellular automaton', layout: 'numbers', rule: '((a(n-1) >> 1) and (a(n-1) or (a(n-1) << 1))) or (a(n-1) xor (a(n-1) << 1))' },
    { id: 'A000045', name: 'Fibonacci numbers', layout: 'numbers', rule: 'a(n-1) + a(n-2)' },
    { id: 'A001045', name: 'Jacobsthal numbers', layout: 'numbers', rule: 'a(n-1) + 2*a(n-2)' },
    { id: 'A001333', name: 'Pell–Lucas numbers', layout: 'numbers', rule: '2*a(n-1) + a(n-2)' },
    { id: 'A000695', name: 'Moser–de Bruijn sequence', layout: 'numbers', rule: '4*a(n/2) + n mod 2' },
    { id: 'A001196', name: 'Double-bitters', layout: 'numbers', rule: '4*a(n/2) + 3*(n mod 2)' },
    { id: 'A000225', name: '2ⁿ − 1', layout: 'numbers', rule: '2*a(n-1) + 1' },
    { id: 'A000040', name: 'Prime numbers', layout: 'numbers', rule: 'nextprime(a(n-1))' }
  ];

  // --------------------------------------------------------- recurrences
  // A small expression language, parsed here (never run as code), on BigInt:
  //   numbers, n, a(<expr>) (an earlier term), nextprime(<expr>) (the least prime
  //   above it), isprime(<expr>) (1 or 0), ( ), unary −,
  //   ^ or ** (power), * / (whole-number division, rounding down) mod or %,
  //   + −, << >>, and (&), xor, or (|) — loosest last.
  // An optional "a(n) =" at the start is ignored.

  var MAX_BITS = 1 << 16;   // stop when a term grows past this many bits

  function tokenize(text) {
    var t = String(text || '').trim().replace(/^a\s*\(\s*n\s*\)\s*=(?!=)/i, ''), out = [], m;
    var re = /\s*(\d+|\*\*|<<|>>|[A-Za-z]+|[-+*\/%^&|()])/y;
    re.lastIndex = 0;
    while (re.lastIndex < t.length) {
      var at = re.lastIndex;
      m = re.exec(t);
      if (!m) {
        if (/^\s*$/.test(t.slice(at))) break;
        throw new Error('cannot read "' + t.slice(at).trim().slice(0, 12) + '"');
      }
      out.push(m[1].toLowerCase());
    }
    return out;
  }

  /** Parse a recurrence. Returns { ast } or { error }. */
  function compile(text) {
    var toks, i = 0;
    try { toks = tokenize(text); } catch (e) { return { error: 'Recurrence: ' + e.message + '.' }; }
    if (!toks.length) return { error: '' };
    var peek = function () { return toks[i]; };
    var take = function (v) { if (toks[i] !== v) throw new Error('expected "' + v + '"' + (toks[i] ? ' before "' + toks[i] + '"' : ' at the end')); i++; };
    function binary(next, ops) {
      return function () {
        var left = next();
        while (ops[peek()]) { var op = ops[toks[i++]]; left = { op: op, l: left, r: next() }; }
        return left;
      };
    }
    function atom() {
      var tk = toks[i++];
      if (tk === undefined) throw new Error('the formula ends too soon');
      if (/^\d+$/.test(tk)) return { num: BigInt(tk) };
      if (tk === 'n') return { n: true };
      if (tk === 'a') { take('('); var e = expr(); take(')'); return { a: e }; }
      if (FUNCS[tk]) { take('('); var fx = expr(); take(')'); return { fn: tk, l: fx }; }
      if (tk === '(') { var x = expr(); take(')'); return x; }
      throw new Error('unexpected "' + tk + '"');
    }
    function power() {
      var base = atom();
      if (peek() === '^' || peek() === '**') { i++; return { op: 'pow', l: base, r: unary() }; }
      return base;
    }
    function unary() { if (peek() === '-') { i++; return { op: 'neg', l: unary() }; } if (peek() === '+') { i++; return unary(); } return power(); }
    var mul = binary(unary, { '*': 'mul', '/': 'div', '%': 'mod', mod: 'mod' });
    var add = binary(mul, { '+': 'add', '-': 'sub' });
    var shift = binary(add, { '<<': 'shl', '>>': 'shr' });
    var and = binary(shift, { and: 'and', '&': 'and' });
    var xor = binary(and, { xor: 'xor' });
    var expr = binary(xor, { or: 'or', '|': 'or' });
    try {
      var ast = expr();
      if (i < toks.length) throw new Error('unexpected "' + toks[i] + '"');
      return { ast: ast };
    } catch (e) { return { error: 'Recurrence: ' + e.message + '.' }; }
  }

  // ----- primes (BigInt). Miller–Rabin with the first 13 prime bases: exact below
  // 3.3 × 10^24, and a strong probable-prime test above that.
  var BASES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n];
  function powMod(b, e, m) {
    var r = 1n; b %= m;
    while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; }
    return r;
  }
  function isPrime(x) {
    if (x < 2n) return false;
    for (var i = 0; i < BASES.length; i++) { if (x === BASES[i]) return true; if (x % BASES[i] === 0n) return false; }
    var d = x - 1n, s = 0;
    while ((d & 1n) === 0n) { d >>= 1n; s++; }
    for (var j = 0; j < BASES.length; j++) {
      var y = powMod(BASES[j], d, x);
      if (y === 1n || y === x - 1n) continue;
      var composite = true;
      for (var k = 1; k < s; k++) { y = y * y % x; if (y === x - 1n) { composite = false; break; } }
      if (composite) return false;
    }
    return true;
  }
  function nextPrime(x) {
    if (x < 2n) return 2n;
    if ((x + 1n).toString(2).length > 4096) throw new Error('nextprime: number too large');
    var c = x + 1n;
    if (c > 2n && (c & 1n) === 0n) c++;
    while (!isPrime(c)) c += c === 2n ? 1n : 2n;
    return c;
  }
  var FUNCS = {
    nextprime: nextPrime,
    isprime: function (x) { return isPrime(x) ? 1n : 0n; }
  };

  function floorDiv(x, y) { var q = x / y; return (x % y !== 0n && (x < 0n) !== (y < 0n)) ? q - 1n : q; }

  /** Evaluate an AST at n; term(i) gives a(i) or throws. */
  function evaluate(node, n, term) {
    if (node.num !== undefined) return node.num;
    if (node.n) return n;
    if (node.a) return term(evaluate(node.a, n, term));
    if (node.fn) return FUNCS[node.fn](evaluate(node.l, n, term));
    var l = evaluate(node.l, n, term);
    if (node.op === 'neg') return -l;
    var r = evaluate(node.r, n, term);
    switch (node.op) {
      case 'add': return l + r;
      case 'sub': return l - r;
      case 'mul': return l * r;
      case 'div': if (r === 0n) throw new Error('division by 0'); return floorDiv(l, r);
      case 'mod': if (r === 0n) throw new Error('mod 0'); return ((l % r) + r) % r;
      case 'pow': if (r < 0n || r > 65536n) throw new Error('power out of range'); return l ** r;
      case 'shl': if (r > 65536n) throw new Error('shift too large'); return r < 0n ? l >> -r : l << r;
      case 'shr': return r < 0n ? l << -r : l >> r;
      case 'and': return l & r;
      case 'xor': return l ^ r;
      case 'or': return l | r;
    }
    throw new Error('unknown operation');
  }

  /**
   * Extend `terms` (BigInt[], a(n0), a(n0+1), …) to `count` terms with the recurrence.
   * Given terms are kept. Those the rule can compute from earlier ones are checked.
   * Returns { terms, computed: how many were added, checked, mismatch: first n where a
   * given term differs from the rule (or null), error }.
   */
  function extend(terms, ruleText, count, n0) {
    var c = compile(ruleText), out = { terms: terms.slice(), computed: 0, checked: 0, mismatch: null, error: c.error || '' };
    if (!c.ast) return out;
    var start = BigInt(n0 || 0), seq = out.terms;
    var at = function (k) {
      return function (idx) {
        var j = idx - start;
        if (j < 0n || j >= BigInt(k)) throw new Error('needs a(' + idx + ')');
        return seq[Number(j)];
      };
    };
    // Check the given terms the rule can reach.
    for (var k = 0; k < seq.length; k++) {
      var v;
      try { v = evaluate(c.ast, start + BigInt(k), at(k)); } catch (e) { continue; }   // an initial term
      out.checked++;
      if (v !== seq[k] && out.mismatch === null) out.mismatch = Number(start) + k;
    }
    if (!seq.length) { out.error = 'Give the first term(s) the recurrence starts from.'; return out; }
    try {
      while (seq.length < count) {
        var next = evaluate(c.ast, start + BigInt(seq.length), at(seq.length));
        if ((next < 0n ? -next : next).toString(2).length > MAX_BITS) { out.error = 'Terms grew past ' + MAX_BITS + ' bits; stopped.'; break; }
        seq.push(next);
        out.computed++;
      }
    } catch (e) {
      out.error = 'Recurrence at n = ' + (Number(start) + seq.length) + ': ' + e.message + (/needs a\(/.test(e.message) ? ' (give more first terms)' : '') + '.';
    }
    return out;
  }

  /** "A1317", "a001317", "1317" → "A001317"; anything else → "". */
  function normalizeId(text) {
    var m = /^\s*[aA]?\s*0*(\d{1,7})\s*$/.exec(String(text || ''));
    if (!m) return '';
    var n = m[1];
    return 'A' + ('000000' + n).slice(-Math.max(6, n.length));
  }

  /** The OEIS JSON search URL for one A-number (the API allows cross-origin requests). */
  function searchUrl(id) { return 'https://oeis.org/search?fmt=json&q=id:' + id; }

  /**
   * Terms from text: integers separated by commas, spaces or new lines.
   * Returns { terms: BigInt[], negatives: count of negative terms (their sign is
   * dropped), errors: string[] }.
   */
  function parseTerms(text) {
    var out = { terms: [], negatives: 0, errors: [] };
    var parts = String(text || '').split(/[\s,;]+/).filter(Boolean);
    parts.forEach(function (p) {
      if (!/^-?\d+$/.test(p)) { if (out.errors.length < 3) out.errors.push('"' + p + '" is not a whole number.'); return; }
      var v = BigInt(p);
      if (v < 0n) { out.negatives++; v = -v; }
      out.terms.push(v);
    });
    return out;
  }

  function bitLength(v) { return v === 0n ? 0 : v.toString(2).length; }

  /**
   * Terms → rows of 0/1 cells, all `width` cells wide (width = the longest term in
   * binary, at most maxWidth; longer terms keep their lowest bits).
   * layout: 'numbers' — most significant bit on the left, right-aligned, as the
   *           numbers are written (shorter terms padded with 0s on the left);
   *         'mirror'  — least significant bit on the left, left-aligned: bit k of a
   *           term lifts end k + 1;
   *         'centre'  — as written, centred (cellular automaton rows that grow on
   *           both sides); odd padding puts the extra 0 on the right.
   * Returns { rows, width, truncated: count of terms cut to maxWidth }.
   */
  function toRows(terms, layout, maxWidth) {
    var cap = Math.max(1, maxWidth || 256), truncated = 0;
    var width = Math.max(1, Math.min(cap, terms.reduce(function (a, v) { return Math.max(a, bitLength(v)); }, 1)));
    var rows = terms.map(function (v) {
      var bits = v === 0n ? '' : v.toString(2);
      if (bits.length > width) { truncated++; bits = bits.slice(-width); }
      var pad = width - bits.length, s;
      if (layout === 'mirror') s = bits.split('').reverse().join('') + '0'.repeat(pad);
      else if (layout === 'centre') s = '0'.repeat(Math.floor(pad / 2)) + bits + '0'.repeat(pad - Math.floor(pad / 2));
      else s = '0'.repeat(pad) + bits;
      return s.split('').map(Number);
    });
    return { rows: rows, width: width, truncated: truncated };
  }

  /** First OEIS JSON result → { id, name, terms (text), offset } or null. */
  function fromJSON(json) {
    var r = Array.isArray(json) ? json[0] : (json && json.results ? json.results[0] : null);
    if (!r || typeof r.data !== 'string') return null;
    return {
      id: 'A' + ('000000' + r.number).slice(-6),
      name: String(r.name || ''),
      terms: r.data,
      offset: parseInt(String(r.offset || '0').split(',')[0], 10) || 0
    };
  }

  var api = { SUGGESTIONS: SUGGESTIONS, normalizeId: normalizeId, searchUrl: searchUrl,
    parseTerms: parseTerms, toRows: toRows, fromJSON: fromJSON,
    compile: compile, evaluate: evaluate, extend: extend, isPrime: isPrime, nextPrime: nextPrime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeaveOEIS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
