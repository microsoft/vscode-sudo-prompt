'use strict';

var test = require('node:test');
var assert = require('node:assert');
var createHarness = require('./harness').createHarness;

test('Windows branch: success flow returns stdout and cleans up', async function () {
  var h = createHarness();
  try {
    h.hooks.onMkdir = function (dir) {
      h.setFile(h.path.join(dir, 'stdout'), 'hello\n');
      h.setFile(h.path.join(dir, 'stderr'), '');
      h.setFile(h.path.join(dir, 'status'), '0\r\n');
    };
    h.load();
    var result = await h.run('echo hello', { options: { name: 'test' } });
    assert.equal(result.uncaught, undefined, 'must not throw');
    assert.equal(result.timeout, undefined, 'must not hang');
    assert.equal(result.error, undefined);
    assert.equal(result.stdout, 'hello\n');
    assert.equal(result.stderr, '');
    assert.match(h.calls.exec[0], /^powershell\.exe Start-Process /);
    assert.match(h.calls.exec[1], /^rmdir \/s \/q "/);
  } finally {
    h.restore();
  }
});

test('Windows branch: polls again while the status file does not exist', async function () {
  var h = createHarness();
  try {
    var statusPolls = 0;
    h.hooks.onMkdir = function (dir) {
      h.setFile(h.path.join(dir, 'stdout'), 'hello\n');
      h.setFile(h.path.join(dir, 'stderr'), '');
    };
    h.hooks.onStat = function (p) {
      if (p.slice(-6) !== 'status') return undefined;
      statusPolls += 1;
      if (statusPolls === 2) h.setFile(p, '0\r\n');
      return undefined;
    };
    h.load();
    var result = await h.run('echo hello', { options: { name: 'test' } });
    assert.equal(result.uncaught, undefined);
    assert.equal(result.error, undefined);
    assert.equal(result.stdout, 'hello\n');
    assert.ok(statusPolls >= 2, 'status file was polled until it appeared');
  } finally {
    h.restore();
  }
});

test('Windows branch: rejects env values containing a newline before running', async function () {
  var h = createHarness();
  try {
    h.load();
    var result = await h.run('echo hello', {
      options: { name: 'test', env: { BAD: 'a\nb' } }
    });
    assert.equal(result.error instanceof Error, true);
    assert.match(result.error.message, /invalid environment variable value/);
    assert.equal(h.calls.exec.length, 0, 'no process may be started');
  } finally {
    h.restore();
  }
});
