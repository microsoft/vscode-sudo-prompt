'use strict';

var test = require('node:test');
var assert = require('node:assert');
var path = require('path');
var createHarness = require('./harness').createHarness;

function contentOf(captured, suffix) {
  var written = Object.keys(captured).filter(function (p) {
    return p.slice(-suffix.length) === suffix;
  });
  assert.equal(written.length, 1, 'expected one write of ' + suffix);
  return captured[written[0]];
}

test('batch literals escape %, cmd metacharacters and double quotes', async function () {
  var tmpdir = process.platform === 'win32'
    ? 'C:\\Temp\\100%done'
    : path.join('/tmp', '100%done');
  var originalCwd = process.cwd;
  var captured = {};
  var h = createHarness({ tmpdir: tmpdir });
  try {
    process.cwd = function () {
      return tmpdir;
    };
    h.hooks.onWriteFile = function (p, data) {
      captured[p] = String(data);
    };
    h.hooks.onMkdir = function (dir) {
      h.setFile(h.path.join(dir, 'stdout'), 'hello\n');
      h.setFile(h.path.join(dir, 'stderr'), '');
      h.setFile(h.path.join(dir, 'status'), '0\r\n');
    };
    h.load();
    var result = await h.run('echo hello', {
      options: {
        name: 'test',
        env: {
          PERCENT: '100%done',
          AMP: 'a&b',
          PIPE: 'a|b',
          QUOTE: 'a"b',
          CARET: 'a^b',
          ANGLE: 'a<b>c'
        }
      }
    });
    assert.equal(result.uncaught, undefined);
    assert.equal(result.error, undefined);

    var command = contentOf(captured, 'command.bat');
    var cdLine = command.split('\r\n').filter(function (line) {
      return line.indexOf('cd /d "') === 0;
    })[0];
    assert.ok(cdLine, 'command.bat must change to the cwd');
    assert.ok(cdLine.indexOf('100%%done') !== -1,
      'cwd must have % doubled, got: ' + cdLine);
    assert.ok(command.indexOf('set "PERCENT=100%%done"') !== -1,
      'env value % must be doubled, got: ' + command);
    assert.ok(command.indexOf('set "AMP=a^&b"') !== -1,
      '& must be escaped, got: ' + command);
    assert.ok(command.indexOf('set "PIPE=a^|b"') !== -1,
      '| must be escaped, got: ' + command);
    assert.ok(command.indexOf('set "QUOTE=a^"b"') !== -1,
      'double quotes must be escaped, got: ' + command);
    assert.ok(command.indexOf('set "CARET=a^^b"') !== -1,
      '^ must be escaped, got: ' + command);
    assert.ok(command.indexOf('set "ANGLE=a^<b^>c"') !== -1,
      '< and > must be escaped, got: ' + command);

    var execute = contentOf(captured, 'execute.bat');
    assert.ok(execute.indexOf('100%%done') !== -1,
      'paths in execute.bat must have % doubled, got: ' + execute);
    assert.ok(execute.indexOf('(echo %ERRORLEVEL%)') !== -1,
      'the intended ERRORLEVEL expansion must not be escaped, got: ' + execute);
  } finally {
    process.cwd = originalCwd;
    h.restore();
  }
});
