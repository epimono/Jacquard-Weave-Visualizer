/*
 * core.js — pure weave math. No DOM access.
 *
 * Exposes `WeaveCore` as a browser global (classic script, so index.html
 * works from file://) and as a CommonJS module if `module` exists.
 *
 * Conventions (see PROJECT.md §2):
 *   - A pick (weft row) is a non-negative integer, held as a BigInt.
 *   - Bit k of the pick refers to warp end k (0-based).
 *   - matrix[r][c] === 1  means "warp on top" at pick r, displayed column c.
 *   - Row 0 is pick 1 and is drawn at the TOP.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- parsing

  /**
   * Legacy: decimal pick numbers, used only to open old links and JSON files
   * (the UI accepts binary codes only; see parseCodes).
   * Parse free text of decimal integers separated by commas/whitespace/semicolons.
   * Returns { values: BigInt[], errors: string[], warnings: string[] }.
   * Negative numbers are replaced by their absolute value (with a warning).
   */
  function parseInput(text) {
    var values = [], errors = [], warnings = [];
    var tokens = String(text).split(/[\s,;]+/).filter(function (t) { return t.length > 0; });
    var negs = [];
    tokens.forEach(function (tok, i) {
      if (!/^[+-]?\d+$/.test(tok)) {
        errors.push('"' + tok + '" is not a whole number');
        return;
      }
      var v = BigInt(tok);
      if (v < 0n) { negs.push(tok); v = -v; }
      values.push(v);
    });
    if (negs.length) {
      warnings.push('Negative values replaced by absolute value: ' + negs.slice(0, 5).join(', ') +
        (negs.length > 5 ? ' …' : ''));
    }
    return { values: values, errors: errors, warnings: warnings };
  }

  /**
   * Parse the user's input: binary codes (only 0 and 1) separated by commas,
   * semicolons, spaces or newlines. Code digit k is warp end k+1, read left to
   * right, so a code looks exactly like its row of the drawdown.
   * Internally a code is a BigInt with digit k as bit k (LSB = leftmost end).
   * Returns { values: BigInt[], lengths: number[], width: longest code (≥ 1), errors }.
   */
  function parseCodes(text) {
    var values = [], lengths = [], errors = [];
    var tokens = String(text).split(/[\s,;]+/).filter(function (t) { return t.length > 0; });
    tokens.forEach(function (tok) {
      if (!/^[01]+$/.test(tok)) {
        errors.push('"' + (tok.length > 20 ? tok.slice(0, 20) + '…' : tok) + '" is not a binary code: use only 0 and 1.');
        return;
      }
      values.push(codeToValue(tok));
      lengths.push(tok.length);
    });
    var width = lengths.reduce(function (a, n) { return Math.max(a, n); }, 1);
    return { values: values, lengths: lengths, width: width, errors: errors };
  }

  /** Binary code (leftmost digit = end 1) → BigInt with that digit as bit 0. */
  function codeToValue(code) {
    return BigInt('0b' + (code.split('').reverse().join('') || '0'));
  }

  /** BigInt → binary code of exactly `width` digits, leftmost digit = bit 0. */
  function valueToCode(v, width) {
    var bits = v.toString(2).split('').reverse().join('');
    if (bits.length >= width) return bits.slice(0, width);
    return bits + '0'.repeat(width - bits.length);
  }

  /** Number of binary digits of a non-negative BigInt (0 → 0). */
  function bitLength(n) {
    return n === 0n ? 0 : n.toString(2).length;
  }

  /** Width needed to show every value without truncation (at least 1). */
  function inferWidth(values) {
    var w = 1;
    values.forEach(function (v) { w = Math.max(w, bitLength(v)); });
    return w;
  }

  // --------------------------------------------------------------- encoding

  /** Bit index (into the pick number) displayed at column c. */
  function bitIndexForColumn(c, width, lsbLeft) {
    return lsbLeft ? c : width - 1 - c;
  }

  /**
   * Build the unit matrix from pick values.
   * opts: { width, lsbLeft (default true), oneIsWarpUp (default true) }
   * Values wider than `width` bits are truncated to their low `width` bits.
   * Returns { matrix: number[][], truncated: number[] (0-based pick indices) }.
   */
  function buildMatrix(values, opts) {
    var W = opts.width;
    var lsbLeft = opts.lsbLeft !== false;
    var oneUp = opts.oneIsWarpUp !== false;
    var truncated = [];
    var matrix = values.map(function (v, r) {
      if (bitLength(v) > W) truncated.push(r);
      var row = new Array(W);
      for (var c = 0; c < W; c++) {
        var k = bitIndexForColumn(c, W, lsbLeft);
        var bit = Number((v >> BigInt(k)) & 1n);
        row[c] = oneUp ? bit : 1 - bit;
      }
      return row;
    });
    return { matrix: matrix, truncated: truncated };
  }

  /** Inverse of buildMatrix for one row. Returns a BigInt. */
  function rowToValue(row, opts) {
    var W = row.length;
    var lsbLeft = opts.lsbLeft !== false;
    var oneUp = opts.oneIsWarpUp !== false;
    var v = 0n;
    for (var c = 0; c < W; c++) {
      var bit = oneUp ? row[c] : 1 - row[c];
      if (bit) v |= 1n << BigInt(bitIndexForColumn(c, W, lsbLeft));
    }
    return v;
  }

  /** Low `width` bits of v. */
  function truncateValue(v, width) {
    return v & ((1n << BigInt(width)) - 1n);
  }

  // ----------------------------------------------------------- periodicity

  function divisors(n) {
    var d = [];
    for (var i = 1; i <= n; i++) if (n % i === 0) d.push(i);
    return d;
  }

  /**
   * Smallest horizontal period px | W and vertical period py | H of the
   * matrix viewed as a torus (it is tiled, so only divisors make sense).
   */
  function minimalPeriods(m) {
    var H = m.length, W = H ? m[0].length : 0;
    if (!H || !W) return { px: W, py: H };
    var px = W, py = H;
    var dx = divisors(W);
    for (var i = 0; i < dx.length; i++) {
      var p = dx[i], ok = true;
      for (var r = 0; r < H && ok; r++)
        for (var c = 0; c < W && ok; c++)
          if (m[r][c] !== m[r][(c + p) % W]) ok = false;
      if (ok) { px = p; break; }
    }
    var dy = divisors(H);
    for (i = 0; i < dy.length; i++) {
      p = dy[i]; ok = true;
      for (r = 0; r < H && ok; r++)
        for (c = 0; c < W && ok; c++)
          if (m[r][c] !== m[(r + p) % H][c]) ok = false;
      if (ok) { py = p; break; }
    }
    return { px: px, py: py };
  }

  function crop(m, w, h) {
    return m.slice(0, h).map(function (row) { return row.slice(0, w); });
  }

  // ----------------------------------------------------------------- floats

  /** Longest cyclic run of equal values in arr; Infinity if constant. */
  function longestCyclicRun(arr) {
    var n = arr.length;
    if (!n) return 0;
    var allSame = arr.every(function (x) { return x === arr[0]; });
    if (allSame) return Infinity;
    // Start just after a change so the cyclic run is not split.
    var start = 0;
    while (arr[start] === arr[(start + n - 1) % n]) start++;
    var best = 0, run = 0, prev = null;
    for (var i = 0; i < n; i++) {
      var x = arr[(start + i) % n];
      run = (x === prev) ? run + 1 : 1;
      prev = x;
      if (run > best) best = run;
    }
    return best;
  }

  /**
   * Float analysis on the tiled cloth.
   * weft float = horizontal run (along a row) of equal cells;
   * warp float = vertical run (down a column) of equal cells.
   * A run of 0s is on the face for the weft / on the back for the warp, etc.;
   * we report the longest run regardless of side.
   */
  function floats(m) {
    var H = m.length, W = H ? m[0].length : 0;
    var maxWeft = 0, maxWarp = 0, deadPicks = [], deadEnds = [];
    for (var r = 0; r < H; r++) {
      var f = longestCyclicRun(m[r]);
      if (f === Infinity) deadPicks.push(r);
      maxWeft = Math.max(maxWeft, f);
    }
    for (var c = 0; c < W; c++) {
      var col = m.map(function (row) { return row[c]; });
      f = longestCyclicRun(col);
      if (f === Infinity) deadEnds.push(c);
      maxWarp = Math.max(maxWarp, f);
    }
    return { maxWeftFloat: maxWeft, maxWarpFloat: maxWarp, deadPicks: deadPicks, deadEnds: deadEnds };
  }

  // ---------------------------------------------------------- classification

  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = a % b; a = b; b = t; } return a; }

  /** Row rotated right by s: out[c] = row[(c - s) mod n]. */
  function rotateRow(row, s) {
    var n = row.length;
    return row.map(function (_, c) { return row[(((c - s) % n) + n) % n]; });
  }

  function rowsEqual(a, b) {
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  /**
   * If every row is the previous row rotated right by the same s (cyclically,
   * including last → first), return that s in (-n/2, n/2], preferring the
   * smallest |s|; else null. Only meaningful for square matrices.
   */
  function constantShift(m) {
    var n = m.length;
    if (!n || m[0].length !== n) return null;
    var candidates = [];
    for (var s = 1; s < n; s++) candidates.push(s);
    candidates.sort(function (a, b) {
      return Math.min(a, n - a) - Math.min(b, n - b) || a - b;
    });
    for (var i = 0; i < candidates.length; i++) {
      s = candidates[i];
      var ok = true;
      for (var r = 0; r < n && ok; r++)
        if (!rowsEqual(rotateRow(m[r], s), m[(r + 1) % n])) ok = false;
      if (ok) return s > n / 2 ? s - n : s;
    }
    return null;
  }

  /** Cyclic up/down run notation of a row, e.g. [1,1,0,0] → "2/2", starting with a run of 1s. */
  function runNotation(row) {
    var n = row.length;
    if (row.every(function (x) { return x === row[0]; })) return row[0] ? n + '/0' : '0/' + n;
    var start = 0;
    while (!(row[start] === 1 && row[(start + n - 1) % n] === 0)) start++;
    var runs = [], run = 0, prev = 1;
    for (var i = 0; i < n; i++) {
      var x = row[(start + i) % n];
      if (x === prev) run++;
      else { runs.push(run); run = 1; prev = x; }
    }
    runs.push(run);
    return runs.join('/');
  }

  function faceOf(m) {
    var ones = 0, total = 0;
    m.forEach(function (row) { row.forEach(function (x) { ones += x; total++; }); });
    if (ones * 2 === total) return 'balanced';
    return ones * 2 > total ? 'warp-faced' : 'weft-faced';
  }

  /**
   * Is m a checkerboard of bx-wide, by-tall blocks? Returns {bx, by} or null.
   * (Plain weave and its extensions: basket/hopsack, warp rib, weft rib.)
   */
  function blockCheckerboard(m) {
    var H = m.length, W = m[0].length;
    if (H % 2 || W % 2) return null;
    var bx = W / 2, by = H / 2, base = m[0][0];
    for (var r = 0; r < H; r++)
      for (var c = 0; c < W; c++)
        if (m[r][c] !== (base ^ ((Math.floor(r / by) + Math.floor(c / bx)) & 1))) return null;
    return { bx: bx, by: by };
  }

  /**
   * Identify a known weave structure from a matrix (any size; it is first
   * reduced to its minimal repeat). Returns
   *   { id, name, detail, face, repeat: {px, py} }
   * id ∈ 'empty','solid','plain','basket','warp-rib','weft-rib',
   *      'extended-plain','twill','satin','shifted','unknown'.
   */
  function classify(m) {
    if (!m.length || !m[0].length) return { id: 'empty', name: 'Empty', detail: '', face: '', repeat: { px: 0, py: 0 } };
    var per = minimalPeriods(m);
    var R = crop(m, per.px, per.py);
    var px = per.px, py = per.py;
    var res = { repeat: per, face: faceOf(R) };

    if (px === 1 && py === 1) {
      res.id = 'solid';
      res.name = 'No interlacing';
      res.detail = R[0][0] ? 'warp on top everywhere — threads do not interlace, the cloth falls apart'
                           : 'weft on top everywhere — threads do not interlace, the cloth falls apart';
      return res;
    }

    var bc = blockCheckerboard(R);
    if (bc) {
      if (bc.bx === 1 && bc.by === 1) { res.id = 'plain'; res.name = 'Plain weave (tabby)'; res.detail = '1/1 interlacing'; }
      else if (bc.bx === bc.by) { res.id = 'basket'; res.name = bc.bx + '×' + bc.by + ' basket weave (hopsack)'; res.detail = 'plain weave with ' + bc.bx + ' ends and ' + bc.by + ' picks working together'; }
      else if (bc.bx === 1) { res.id = 'warp-rib'; res.name = bc.by + '/' + bc.by + ' warp rib'; res.detail = bc.by + ' consecutive picks act as one; ribs run weft-way'; }
      else if (bc.by === 1) { res.id = 'weft-rib'; res.name = bc.bx + '/' + bc.bx + ' weft rib'; res.detail = bc.bx + ' adjacent ends act as one; ribs run warp-way'; }
      else { res.id = 'extended-plain'; res.name = 'Extended plain weave (' + bc.bx + ' ends × ' + bc.by + ' picks)'; res.detail = 'irregular basket'; }
      return res;
    }

    if (px === py) {
      var n = px;
      var s = constantShift(R);
      if (s !== null) {
        var ones = R[0].reduce(function (a, b) { return a + b; }, 0);
        if (Math.abs(s) === 1) {
          res.id = 'twill';
          var notation = runNotation(R[0]);
          // Row 0 is drawn at the top. s = +1: each lower row moves right,
          // so the diagonal runs top-left → bottom-right ("\"), an S-twill.
          var dir = s === 1 ? 'S-twill (\\ diagonal)' : 'Z-twill (/ diagonal)';
          res.name = notation + ' twill';
          res.detail = n + '-end ' + dir;
          return res;
        }
        if (n >= 5 && gcd(s, n) === 1 && (ones === 1 || ones === n - 1)) {
          var move = ((s % n) + n) % n;
          res.id = 'satin';
          res.name = n + '-end ' + (ones === 1 ? 'sateen (weft-faced satin)' : 'satin (warp-faced)');
          res.detail = 'move number (counter) ' + move;
          return res;
        }
        res.id = 'shifted';
        res.name = 'Regular shifted weave';
        res.detail = n + '×' + n + ', each pick shifted by ' + s + ' from the previous (' + runNotation(R[0]) + ')';
        return res;
      }
    }

    res.id = 'unknown';
    res.name = 'Figured / jacquard design (no single standard structure)';
    res.detail = '';
    return res;
  }

  // ---------------------------------------------------------- float control

  /** Cells of a line (row r, or column c) as an array. */
  function line(m, dir, i) {
    return dir === 'weft' ? m[i] : m.map(function (row) { return row[i]; });
  }

  /**
   * Cyclic runs of equal cells in one line, as { start, length, value }.
   * A constant line is one run of length n starting at 0.
   */
  function cyclicRuns(arr) {
    var n = arr.length, runs = [];
    if (!n) return runs;
    var start = 0;
    while (start < n && arr[start] === arr[(start + n - 1) % n]) start++;
    if (start === n) return [{ start: 0, length: n, value: arr[0] }];
    var i = 0;
    while (i < n) {
      var s = (start + i) % n, v = arr[s], len = 0;
      while (i < n && arr[(start + i) % n] === v) { len++; i++; }
      runs.push({ start: s, length: len, value: v });
    }
    return runs;
  }

  /**
   * Length of the float seen on the face at each cell (tiled cloth, cyclic): a warp-up
   * cell belongs to a warp float (its run down the column), a weft-up cell to a weft
   * float (its run along the row). A thread that never interlaces gives Infinity.
   * Returns H rows of W numbers.
   */
  function faceFloatLengths(m) {
    var H = m.length, W = H ? m[0].length : 0;
    var out = m.map(function () { return new Array(W).fill(0); });
    for (var r = 0; r < H; r++) {
      cyclicRuns(m[r]).forEach(function (run) {
        if (run.value !== 0) return;
        var len = run.length >= W ? Infinity : run.length;
        for (var k = 0; k < run.length; k++) out[r][(run.start + k) % W] = len;
      });
    }
    for (var c = 0; c < W; c++) {
      cyclicRuns(line(m, 'warp', c)).forEach(function (run) {
        if (run.value !== 1) return;
        var len = run.length >= H ? Infinity : run.length;
        for (var k = 0; k < run.length; k++) out[(run.start + k) % H][c] = len;
      });
    }
    return out;
  }

  /**
   * Every float longer than `limit` in the tiled cloth (cyclic in both directions).
   * Weft floats run along a row (dir 'weft', index = row); warp floats down a
   * column (dir 'warp', index = column). value 1 = warp on top, 0 = weft on top.
   * A line that is constant across the whole unit never interlaces: in the tiled
   * cloth its float is endless, so it is always reported, with length Infinity.
   * Returns [{ dir, index, start, length, value }], longest first.
   */
  function findLongFloats(m, limit) {
    var H = m.length, W = H ? m[0].length : 0, out = [];
    [['weft', H], ['warp', W]].forEach(function (d) {
      for (var i = 0; i < d[1]; i++) {
        cyclicRuns(line(m, d[0], i)).forEach(function (run) {
          var n = d[0] === 'weft' ? W : H;
          var len = run.length >= n ? Infinity : run.length;
          if (len > limit) out.push({ dir: d[0], index: i, start: run.start, length: len, value: run.value });
        });
      }
    });
    return out.sort(function (a, b) { return b.length - a.length; });
  }

  /** Length of the cyclic run through position p of arr (n if the line is constant). */
  function runThrough(arr, p) {
    var n = arr.length, v = arr[p], len = 1;
    for (var k = 1; k < n && arr[(p + k) % n] === v; k++) len++;
    for (k = 1; k < n - len + 1 && arr[(p - k + n) % n] === v; k++) len++;
    return Math.min(len, n);
  }

  /**
   * Add binding points until no float is longer than `limit` (clamped to ≥ 3:
   * at 2 the greedy search often oscillates, and 2 is close to forcing plain weave).
   * Each step takes the longest remaining float and flips one cell in it. The
   * cell is chosen to create as few new over-limit runs as possible: the two
   * pieces of the float, the flipped cell's own run (an end cell joins the
   * neighbouring run) and its run in the crossing line; then the shortest such
   * run; then the cell nearest the middle (or `limit` cells in, for a float
   * too long to finish with one flip). Greedy, so not guaranteed minimal.
   * Returns { matrix (a copy), changes: [{ r, c }], remaining: long floats left }.
   */
  function bindFloats(m, limit) {
    limit = Math.max(3, limit | 0);
    var H = m.length, W = H ? m[0].length : 0;
    var out = m.map(function (row) { return row.slice(); });
    var changes = [], guard = 4 * W * H + 10;
    while (guard-- > 0) {
      var longs = findLongFloats(out, limit);
      if (!longs.length) break;
      var f = longs[0], n = f.dir === 'weft' ? W : H;
      var L = Math.min(f.length, n), whole = L >= n, lo, hi, target;
      if (whole || L <= 2 * limit + 1) {   // one flip can finish it: try every cell
        lo = 0; hi = L - 1; target = (L - 1) / 2;
      } else {                             // cut off a piece ≤ limit, finish the rest later
        lo = 1; hi = limit; target = limit;
      }
      var best = null;
      for (var k = lo; k <= hi; k++) {
        var p = (f.start + k) % n;
        var r = f.dir === 'weft' ? f.index : p, c = f.dir === 'weft' ? p : f.index;
        out[r][c] = 1 - out[r][c];
        var along = f.dir === 'weft' ? out[r] : line(out, 'warp', c);
        var cross = f.dir === 'weft' ? line(out, 'warp', c) : out[r];
        // Run lengths the flip produces: the flipped cell's own run in both directions
        // (it may join a neighbouring run) and the two pieces left of the float.
        var own = runThrough(along, p), x = runThrough(cross, f.dir === 'weft' ? r : c);
        var before = whole ? 0 : k, after = whole ? 0 : L - 1 - k;
        out[r][c] = 1 - out[r][c];
        var bad = (own > limit) + (x > limit) + (before > limit) +
          (after > limit && L <= 2 * limit + 1 ? 1 : 0);
        var cost = [bad, Math.max(own, x), Math.abs(k - target)];
        if (!best || cost[0] < best.cost[0] || (cost[0] === best.cost[0] &&
            (cost[1] < best.cost[1] || (cost[1] === best.cost[1] && cost[2] < best.cost[2])))) {
          best = { r: r, c: c, cost: cost };
        }
      }
      out[best.r][best.c] = 1 - out[best.r][best.c];
      changes.push({ r: best.r, c: best.c });
    }
    return { matrix: out, changes: changes, remaining: findLongFloats(out, limit) };
  }

  function lcm(a, b) { return a && b ? Math.abs(a * b) / gcd(a, b) : 0; }

  // ------------------------------------------------------- colour order

  var MAX_ORDER = 1024;

  /**
   * Parse a weft colour order. Letters name colours (A = first, B = second…);
   * an optional count before a letter repeats it: "2A B 2A C" = A A B A A C.
   * Spaces and commas are ignored. Empty text means "A".
   * Returns { seq: number[] (0-based colour indices, one per pick, cyclic), errors }.
   */
  function parseColorOrder(text, nColors) {
    var t = String(text || '').replace(/[\s,;]+/g, '');
    var errors = [], seq = [];
    if (!t) return { seq: [0], errors: errors };
    if (!/^(\d*[A-Za-z])+$/.test(t)) {
      return { seq: [0], errors: ['Colour order: use letters A–' + String.fromCharCode(64 + nColors) + ', optionally with counts, e.g. "2A B 2A C".'] };
    }
    var re = /(\d*)([A-Za-z])/g, m, tooLong = false;
    while ((m = re.exec(t))) {
      var count = m[1] === '' ? 1 : parseInt(m[1], 10);
      var idx = m[2].toUpperCase().charCodeAt(0) - 65;
      if (idx >= nColors) { errors.push('Colour order: there is no colour ' + m[2].toUpperCase() + '.'); continue; }
      if (count < 1) { errors.push('Colour order: count must be at least 1.'); continue; }
      for (var i = 0; i < count; i++) {
        if (seq.length >= MAX_ORDER) { tooLong = true; break; }
        seq.push(idx);
      }
    }
    if (tooLong) errors.push('Colour order is limited to ' + MAX_ORDER + ' picks.');
    if (!seq.length) seq = [0];
    return { seq: seq, errors: errors };
  }

  // ------------------------------------------------------- colour gradients

  var MAX_GRADIENT = 1024;

  /**
   * Positions along a gradient, one per thread, each in [0, 1]. `length` threads
   * run from the first stop (0) to the last (1). With `mirror` the gradient then
   * runs back again without repeating either end, so 2·length − 2 threads tile
   * with no seam.
   */
  function gradientPositions(length, mirror) {
    var L = Math.max(2, Math.min(MAX_GRADIENT, length | 0)), out = [];
    for (var i = 0; i < L; i++) out.push(i / (L - 1));
    if (mirror) for (var j = L - 2; j >= 1; j--) out.push(out[j]);
    return out;
  }

  /** Position t in [0, 1] → { s: segment (stop s to stop s+1), u: 0..1 within it }. */
  function gradientSegment(t, nStops) {
    var x = Math.max(0, Math.min(1, t)) * (nStops - 1), s = Math.min(nStops - 2, Math.floor(x));
    return { s: s, u: x - s };
  }

  /**
   * Thread-mix gradient (dégradé): every thread is one of the solid stop colours,
   * and the share of the next colour grows along the gradient. 1-D error diffusion
   * spreads the threads of each colour as evenly as possible. Returns stop indices,
   * one per thread (cyclic); the mirrored half is the exact reverse of the first.
   */
  function gradientMix(nStops, length, mirror) {
    var n = Math.max(2, nStops | 0);
    var L = Math.max(2, Math.min(MAX_GRADIENT, length | 0)), seq = [], err = 0;
    for (var i = 0; i < L; i++) {
      var g = gradientSegment(i / (L - 1), n);
      err += g.u;
      var up = err >= 0.5;
      if (up) err -= 1;
      seq.push(g.s + (up ? 1 : 0));
    }
    if (mirror) for (var j = L - 2; j >= 1; j--) seq.push(seq[j]);
    return seq;
  }

  /** Full analysis bundle used by the UI. */
  function analyze(m) {
    var H = m.length, W = H ? m[0].length : 0;
    var cls = classify(m);
    var fl = H && W ? floats(m) : { maxWeftFloat: 0, maxWarpFloat: 0, deadPicks: [], deadEnds: [] };
    return { width: W, height: H, structure: cls, floats: fl };
  }

  var api = {
    parseInput: parseInput,
    parseCodes: parseCodes,
    codeToValue: codeToValue,
    valueToCode: valueToCode,
    bitLength: bitLength,
    inferWidth: inferWidth,
    buildMatrix: buildMatrix,
    rowToValue: rowToValue,
    truncateValue: truncateValue,
    minimalPeriods: minimalPeriods,
    longestCyclicRun: longestCyclicRun,
    floats: floats,
    constantShift: constantShift,
    runNotation: runNotation,
    classify: classify,
    analyze: analyze,
    gcd: gcd,
    lcm: lcm,
    cyclicRuns: cyclicRuns,
    findLongFloats: findLongFloats,
    faceFloatLengths: faceFloatLengths,
    bindFloats: bindFloats,
    parseColorOrder: parseColorOrder,
    gradientPositions: gradientPositions,
    gradientSegment: gradientSegment,
    gradientMix: gradientMix,
    MAX_GRADIENT: MAX_GRADIENT
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeaveCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
