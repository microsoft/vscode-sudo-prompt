'use strict';

var test = require('node:test');
var assert = require('node:assert');
var createHarness = require('./harness').createHarness;

function runElevationFailure(error, stderr) {
  var h = createHarness();
  h.hooks.onExec = function (command, cb) {
    if (/^powershell\.exe Start-Process /i.test(command)) {
      cb(error, '', stderr || '');
      return true;
    }
    return false;
  };
  h.load();
  return { h: h, result: h.run('echo hello', { options: { name: 'test' } }) };
}

test('a missing PowerShell is reported as ELEVATION_UNAVAILABLE', async function () {
  var error = new Error('spawn powershell.exe ENOENT');
  error.code = 'ENOENT';
  var run = runElevationFailure(error);
  try {
    var result = await run.result;
    assert.equal(result.uncaught, undefined);
    assert.ok(result.error instanceof Error);
    assert.equal(result.error.code, 'ELEVATION_UNAVAILABLE');
    assert.match(result.error.message, /PowerShell/);
    assert.equal(result.error.cause, error);
  } finally {
    run.h.restore();
  }
});

test('a canceled prompt is reported as ELEVATION_CANCELLED', async function () {
  var error = new Error('Command failed: powershell.exe Start-Process ...');
  error.code = 1;
  var run = runElevationFailure(error, 'The operation was canceled by the user.');
  try {
    var result = await run.result;
    assert.equal(result.uncaught, undefined);
    assert.ok(result.error instanceof Error);
    assert.equal(result.error.code, 'ELEVATION_CANCELLED');
    assert.equal(result.error.message, 'User did not grant permission.');
  } finally {
    run.h.restore();
  }
});

test('other elevation failures are not reported as user denial', async function () {
  var error = new Error('Command failed: powershell.exe Start-Process ...');
  error.code = 1;
  var run = runElevationFailure(error, 'Group policy does not allow this operation.');
  try {
    var result = await run.result;
    assert.equal(result.uncaught, undefined);
    assert.ok(result.error instanceof Error);
    assert.equal(result.error.code, 'ELEVATION_FAILED');
    assert.match(result.error.message, /Group policy/);
    assert.notEqual(result.error.message, 'User did not grant permission.');
    assert.equal(result.error.cause, error);
  } finally {
    run.h.restore();
  }
});
