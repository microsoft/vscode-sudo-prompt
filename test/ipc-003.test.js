'use strict';

var test = require('node:test');
var assert = require('node:assert');
var createHarness = require('./harness').createHarness;

var TTL = 24 * 60 * 60 * 1000;

test('startup removes only stale directories that look like ours', async function () {
  var h = createHarness();
  try {
    var stale = h.path.join(h.root, 'a'.repeat(32));
    var fresh = h.path.join(h.root, 'b'.repeat(32));
    var unrelated = h.path.join(h.root, 'not-a-uuid-directory');
    var staleLink = h.path.join(h.root, 'c'.repeat(32));
    var staleFile = h.path.join(h.root, 'd'.repeat(32));

    h.setDir(stale, Date.now() - TTL - 60000);
    h.setDir(fresh, Date.now() - 60000);
    h.setDir(unrelated, Date.now() - TTL - 60000);
    h.setDir(staleLink, Date.now() - TTL - 60000, { symlink: true });
    h.setFile(staleFile, 'old', Date.now() - TTL - 60000);

    h.hooks.onMkdir = function (dir) {
      h.setFile(h.path.join(dir, 'stdout'), 'hello\n');
      h.setFile(h.path.join(dir, 'stderr'), '');
      h.setFile(h.path.join(dir, 'status'), '0\r\n');
    };
    h.load();
    var result = await h.run('echo hello', { options: { name: 'test' } });
    assert.equal(result.error, undefined);

    var removes = h.calls.exec.filter(function (command) {
      return /^rmdir \/s \/q "/.test(command);
    });
    assert.ok(removes.some(function (command) {
      return command.indexOf(stale) !== -1;
    }), 'the stale directory must be removed');
    [fresh, unrelated, staleLink, staleFile].forEach(function (p) {
      assert.ok(!removes.some(function (command) {
        return command.indexOf(p) !== -1;
      }), 'must not remove ' + p);
    });
  } finally {
    h.restore();
  }
});
