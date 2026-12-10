'use strict';

var test = require('node:test');
var assert = require('node:assert');
var path = require('path');
var createHarness = require('./harness').createHarness;

test('a single quote in the temp path is doubled for PowerShell', async function () {
  var tmpdir = process.platform === 'win32'
    ? 'C:\\Temp\\o\'brien'
    : path.join('/tmp', "o'brien");
  var h = createHarness({ tmpdir: tmpdir });
  try {
    h.hooks.onMkdir = function (dir) {
      h.setFile(h.path.join(dir, 'stdout'), 'hello\n');
      h.setFile(h.path.join(dir, 'stderr'), '');
      h.setFile(h.path.join(dir, 'status'), '0\r\n');
    };
    h.load();
    var result = await h.run('echo hello', { options: { name: 'test' } });
    assert.equal(result.uncaught, undefined);
    assert.equal(result.error, undefined);

    var command = h.calls.exec[0];
    assert.match(command, /^powershell\.exe Start-Process /);
    assert.ok(command.indexOf("o''brien") !== -1,
      'the path must contain a doubled single quote, got: ' + command);
    assert.ok(command.indexOf("o`'brien") === -1,
      'backtick escaping must not be used, got: ' + command);
  } finally {
    h.restore();
  }
});
