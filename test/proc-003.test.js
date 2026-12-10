'use strict';

var test = require('node:test');
var assert = require('node:assert');
var createHarness = require('./harness').createHarness;

function cleanupError() {
  var error = new Error('The process cannot access the file');
  error.code = 32;
  return error;
}

test('a cleanup failure does not turn success into failure', async function () {
  var h = createHarness();
  var warnings = [];
  var originalWarn = console.warn;
  try {
    console.warn = function (message) {
      warnings.push(message);
    };
    h.hooks.onMkdir = function (dir) {
      h.setFile(h.path.join(dir, 'stdout'), 'hello\n');
      h.setFile(h.path.join(dir, 'stderr'), '');
      h.setFile(h.path.join(dir, 'status'), '0\r\n');
    };
    h.hooks.removeError = cleanupError();
    h.load();
    var result = await h.run('echo hello', { options: { name: 'test' } });
    assert.equal(result.uncaught, undefined);
    assert.equal(result.error, undefined, 'the command succeeded');
    assert.equal(result.stdout, 'hello\n', 'stdout must be preserved');
    assert.equal(result.stderr, '');
    assert.equal(warnings.length, 1, 'the cleanup failure must be observable');
    assert.match(warnings[0], /could not remove|failed to remove/i);
  } finally {
    console.warn = originalWarn;
    h.restore();
  }
});

test('a cleanup failure does not replace the command error', async function () {
  var h = createHarness();
  try {
    h.hooks.onMkdir = function (dir) {
      h.setFile(h.path.join(dir, 'stdout'), 'out');
      h.setFile(h.path.join(dir, 'stderr'), 'err');
      h.setFile(h.path.join(dir, 'status'), '1\r\n');
    };
    h.hooks.removeError = cleanupError();
    h.load();
    var result = await h.run('echo hello', { options: { name: 'test' } });
    assert.equal(result.uncaught, undefined);
    assert.ok(result.error instanceof Error);
    assert.equal(result.error.code, 1, 'the command exit code must win');
    assert.match(result.error.message, /Command failed/);
    assert.ok(result.error.cleanupError, 'the cleanup failure must be attached');
    assert.equal(result.error.cleanupError.code, 32);
    assert.equal(result.stdout, 'out');
    assert.equal(result.stderr, 'err');
  } finally {
    h.restore();
  }
});
