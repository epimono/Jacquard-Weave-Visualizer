/*
 * Minimal test harness (no dependencies). Supports sync and async tests.
 * Result: document.title becomes "PASS <n>" or "FAIL <k>/<n>", and
 * window.TEST_RESULTS holds { passed, failed, failures } for automation.
 */
(function (root) {
  'use strict';
  var tests = [];

  function test(name, fn) { tests.push({ name: name, fn: fn }); }

  function fmt(v) {
    return JSON.stringify(v, function (k, x) { return typeof x === 'bigint' ? x.toString() + 'n' : x; });
  }

  var assert = {
    ok: function (cond, msg) { if (!cond) throw new Error(msg || 'expected truthy'); },
    equal: function (a, b, msg) {
      if (a !== b) throw new Error((msg ? msg + ': ' : '') + 'expected ' + fmt(b) + ', got ' + fmt(a));
    },
    deepEqual: function (a, b, msg) {
      if (fmt(a) !== fmt(b)) throw new Error((msg ? msg + ': ' : '') + 'expected ' + fmt(b) + ', got ' + fmt(a));
    }
  };

  function run() {
    var out = document.getElementById('out');
    var passed = 0, failures = [];
    var chain = Promise.resolve();
    tests.forEach(function (t) {
      chain = chain.then(function () {
        return Promise.resolve().then(function () { return t.fn(assert); }).then(function () {
          passed++;
          out.insertAdjacentHTML('beforeend', '<div class="pass">✓ ' + t.name + '</div>');
        }, function (e) {
          failures.push({ name: t.name, error: String(e && e.message || e) });
          var d = document.createElement('div');
          d.className = 'fail';
          d.textContent = '✗ ' + t.name;
          var pre = document.createElement('pre');
          pre.textContent = String(e && e.stack || e);
          out.appendChild(d); out.appendChild(pre);
        });
      });
    });
    return chain.then(function () {
      var n = tests.length;
      document.title = failures.length ? 'FAIL ' + failures.length + '/' + n : 'PASS ' + n;
      document.getElementById('summary').textContent = failures.length
        ? failures.length + ' of ' + n + ' tests failed' : 'All ' + n + ' tests passed';
      document.getElementById('summary').className = failures.length ? 'fail' : 'pass';
      root.TEST_RESULTS = { passed: passed, failed: failures.length, failures: failures };
    });
  }

  root.test = test;
  root.TestHarness = { run: run };
})(window);
