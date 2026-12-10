'use strict';

var test = require('node:test');
var assert = require('node:assert');
var createHarness = require('./harness').createHarness;

function seedOutput(h) {
  h.hooks.onMkdir = function (dir) {
    h.setFile(h.path.join(dir, 'stdout'), 'out');
    h.setFile(h.path.join(dir, 'stderr'), '');
  };
}

// The unfixed code polls forever. Stop it with a different real error after a
// bounded number of polls so the failing test cannot keep the runner alive.
function stopAfter(h, limit, onPoll) {
  var polls = 0;
  h.hooks.onStat = function (p, n) {
    if (p.slice(-6) === 'status') {
      polls += 1;
      if (polls > limit) {
        var error = new Error('EACCES: stopping the unbounded poll in a test');
        error.code = 'EACCES';
        return error;
      }
      if (onPoll) onPoll(p, polls);
    }
    return undefined;
  };
}

test('a missing status times out with ETIMEDOUT and cleans up', async function () {
  var h = createHarness();
  try {
    seedOutput(h);
    stopAfter(h, 50);
    h.load();
    var result = await h.run('echo hello', {
      guard: 1500,
      options: { name: 'test', timeout: 30 }
    });
    assert.equal(result.uncaught, undefined);
    assert.equal(result.timeout, undefined, 'must not wait for the harness guard');
    assert.ok(result.error instanceof Error);
    assert.equal(result.error.code, 'ETIMEDOUT');
    assert.ok(h.calls.exec.some(function (command) {
      return /^rmdir \/s \/q "/.test(command);
    }), 'the temp directory must still be cleaned up');
  } finally {
    h.restore();
  }
});

test('a status that never completes also times out', async function () {
  var h = createHarness();
  try {
    seedOutput(h);
    stopAfter(h, 50, function (p) {
      h.setFile(p, '1\r');
    });
    h.load();
    var result = await h.run('echo hello', {
      guard: 1500,
      options: { name: 'test', timeout: 40 }
    });
    assert.equal(result.timeout, undefined);
    assert.ok(result.error instanceof Error);
    assert.equal(result.error.code, 'ETIMEDOUT');
  } finally {
    h.restore();
  }
});

test('a command finishing before the timeout still succeeds', async function () {
  var h = createHarness();
  try {
    seedOutput(h);
    h.hooks.onStat = function (p) {
      if (p.slice(-6) === 'status') h.setFile(p, '0\r\n');
      return undefined;
    };
    h.load();
    var result = await h.run('echo hello', {
      guard: 1500,
      options: { name: 'test', timeout: 5000 }
    });
    assert.equal(result.error, undefined);
    assert.equal(result.stdout, 'out');
  } finally {
    h.restore();
  }
});

test('an invalid timeout is rejected before starting a process', async function () {
  var h = createHarness();
  try {
    h.load();
    var result = await h.run('echo hello', {
      options: { name: 'test', timeout: 0 }
    });
    assert.ok(result.error instanceof Error);
    assert.match(result.error.message, /options\.timeout/);
    assert.equal(h.calls.exec.length, 0);
  } finally {
    h.restore();
  }
});
