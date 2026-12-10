'use strict';

var test = require('node:test');
var assert = require('node:assert');
var createHarness = require('./harness').createHarness;

function seedStatusSequence(h, sequence) {
  var statusPolls = 0;
  h.hooks.onMkdir = function (dir) {
    h.setFile(h.path.join(dir, 'stdout'), 'out');
    h.setFile(h.path.join(dir, 'stderr'), '');
  };
  h.hooks.onStat = function (p) {
    if (p.slice(-6) !== 'status') return undefined;
    statusPolls += 1;
    var content = sequence[Math.min(statusPolls - 1, sequence.length - 1)];
    if (content === null) return undefined;
    h.setFile(p, content);
    return undefined;
  };
}

test('a partially written multi-digit status is not treated as complete', async function () {
  var h = createHarness();
  try {
    seedStatusSequence(h, ['10\r', '100\r\n']);
    h.load();
    var result = await h.run('echo hello', { options: { name: 'test' } });
    assert.equal(result.uncaught, undefined);
    assert.ok(result.error instanceof Error);
    assert.equal(result.error.code, 100, 'must wait for the full status line');
  } finally {
    h.restore();
  }
});

test('a two-byte prefix of a status is not treated as complete', async function () {
  var h = createHarness();
  try {
    seedStatusSequence(h, ['1\r', '13\r\n']);
    h.load();
    var result = await h.run('echo hello', { options: { name: 'test' } });
    assert.equal(result.uncaught, undefined);
    assert.ok(result.error instanceof Error);
    assert.equal(result.error.code, 13);
  } finally {
    h.restore();
  }
});

test('a non-numeric status is reported as EINVALIDSTATUS, not NaN', async function () {
  var h = createHarness();
  try {
    seedStatusSequence(h, ['abc\r\n']);
    h.load();
    var result = await h.run('echo hello', { options: { name: 'test' } });
    assert.equal(result.uncaught, undefined);
    assert.ok(result.error instanceof Error);
    assert.equal(result.error.code, 'EINVALIDSTATUS');
    assert.match(result.error.message, /Invalid status/);
  } finally {
    h.restore();
  }
});
