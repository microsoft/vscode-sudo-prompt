'use strict';

var test = require('node:test');
var assert = require('node:assert');
var createHarness = require('./harness').createHarness;

function seedSuccess(h) {
  h.hooks.onMkdir = function (dir) {
    h.setFile(h.path.join(dir, 'stdout'), 'ok');
    h.setFile(h.path.join(dir, 'stderr'), '');
    h.setFile(h.path.join(dir, 'status'), '0\r\n');
  };
}

['ProgramFiles(x86)', 'CommonProgramFiles(x86)'].forEach(function (key) {
  test('accepts the Windows environment variable ' + key, async function () {
    var h = createHarness();
    try {
      seedSuccess(h);
      h.load();
      var env = {};
      env[key] = 'C:\\Program Files (x86)';
      var result = await h.run('echo hello', {
        options: { name: 'test', env: env }
      });
      assert.equal(result.error, undefined);
      assert.equal(result.stdout, 'ok');
    } finally {
      h.restore();
    }
  });
});

['A(B)', 'A;B', 'A B', 'A)B'].forEach(function (key) {
  test('still rejects the invalid environment variable ' + key, async function () {
    var h = createHarness();
    try {
      h.load();
      var env = {};
      env[key] = 'value';
      var result = await h.run('echo hello', {
        options: { name: 'test', env: env }
      });
      assert.ok(result.error instanceof Error);
      assert.match(result.error.message, /invalid environment variable name/);
      assert.equal(h.calls.exec.length, 0, 'no process may be started');
    } finally {
      h.restore();
    }
  });
});
