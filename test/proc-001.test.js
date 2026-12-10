'use strict';

var test = require('node:test');
var assert = require('node:assert');
var createHarness = require('./harness').createHarness;

var ERROR_CODES = ['EACCES', 'EPERM', 'EBUSY'];

ERROR_CODES.forEach(function (code) {
  test('fs.stat ' + code + ' is delivered to the callback, not thrown', async function () {
    var h = createHarness();
    try {
      h.hooks.onStat = function (p) {
        if (p.slice(-6) !== 'status') return undefined;
        var error = new Error(code + ': stat failed');
        error.code = code;
        return error;
      };
      h.load();
      var result = await h.run('echo hello', { options: { name: 'test' } });
      assert.equal(result.uncaught, undefined, 'the process must not crash');
      assert.equal(result.timeout, undefined, 'the callback must be called');
      assert.ok(result.error instanceof Error, 'an error must be returned');
      assert.equal(result.error.code, code);
    } finally {
      h.restore();
    }
  });
});
