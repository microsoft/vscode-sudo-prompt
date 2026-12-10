'use strict';

// A tiny dependency-free harness that drives the real index.js Windows code on
// any platform. It replaces fs, os and child_process through Module._load and
// forces process.platform to "win32", so the Windows branch is exercised
// without UAC, PowerShell or a Windows machine.
//
// The stubs are deliberately small: they model only the files and commands that
// index.js uses (status/stdout/stderr files, cmd.exe batch files, rmdir and the
// PowerShell Start-Process elevation call). Hooks let a test inject failures at
// specific points.

var Module = require('module');
var path = require('path');

var INDEX_PATH = require.resolve('../index.js');

var runCounter = 0;

function enoent(p, operation) {
  var error = new Error(
    'ENOENT: no such file or directory, ' + (operation || 'stat') + " '" + p + "'"
  );
  error.code = 'ENOENT';
  error.errno = -4058;
  error.path = p;
  return error;
}

function createHarness(options) {
  options = options || {};
  var base = options.tmpdir || (process.platform === 'win32'
    ? path.join(process.env.TEMP || 'C:\\Temp', 'sudo-prompt-tests')
    : path.join('/tmp', 'sudo-prompt-tests'));
  var root = path.join(base, 'run-' + (++runCounter));
  var files = new Map();
  var dirs = new Map();
  var calls = {
    exec: [],
    writeFile: [],
    mkdir: [],
    stat: [],
    readFile: [],
    readdir: []
  };
  var hooks = {
    onMkdir: null,
    onStat: null,
    onExec: null,
    onWriteFile: null,
    removeError: null
  };
  var sudo = null;
  var platformDescriptor = null;

  function key(p) {
    return path.normalize(p);
  }

  function ensureDir(p) {
    var current = key(p);
    if (dirs.has(current)) return;
    var parent = path.dirname(current);
    if (parent !== current) ensureDir(parent);
    dirs.set(current, { mtimeMs: Date.now() });
  }

  ensureDir(root);

  function setFile(p, content, mtimeMs) {
    var target = key(p);
    ensureDir(path.dirname(target));
    files.set(target, {
      content: content,
      mtimeMs: typeof mtimeMs === 'number' ? mtimeMs : Date.now()
    });
  }

  function setDir(p, mtimeMs, dirOptions) {
    var target = key(p);
    ensureDir(path.dirname(target));
    dirs.set(target, {
      mtimeMs: typeof mtimeMs === 'number' ? mtimeMs : Date.now(),
      symlink: !!(dirOptions && dirOptions.symlink)
    });
  }

  function removeTree(target) {
    var prefix = key(target) + path.sep;
    Array.from(files.keys()).forEach(function (p) {
      if (p === key(target) || p.indexOf(prefix) === 0) files.delete(p);
    });
    Array.from(dirs.keys()).forEach(function (p) {
      if (p === key(target) || p.indexOf(prefix) === 0) dirs.delete(p);
    });
  }

  function stat(p, cb) {
    var target = key(p);
    calls.stat.push(target);
    setImmediate(function () {
      if (hooks.onStat) {
        var injected = hooks.onStat(target, calls.stat.length);
        if (injected) return cb(injected);
      }
      if (files.has(target)) {
        var file = files.get(target);
        var size = Buffer.isBuffer(file.content)
          ? file.content.length
          : Buffer.byteLength(file.content);
        return cb(null, {
          size: size,
          mtimeMs: file.mtimeMs,
          isFile: function () { return true; },
          isDirectory: function () { return false; },
          isSymbolicLink: function () { return false; }
        });
      }
      if (dirs.has(target)) {
        var dir = dirs.get(target);
        return cb(null, {
          size: 0,
          mtimeMs: dir.mtimeMs,
          isFile: function () { return false; },
          isDirectory: function () { return !dir.symlink; },
          isSymbolicLink: function () { return !!dir.symlink; }
        });
      }
      cb(enoent(target));
    });
  }

  function writeFile(p, data, encoding, cb) {
    if (typeof encoding === 'function') {
      cb = encoding;
      encoding = 'utf8';
    }
    var target = key(p);
    calls.writeFile.push(target);
    setImmediate(function () {
      if (hooks.onWriteFile) {
        var injected = hooks.onWriteFile(target, data);
        if (injected) return cb(injected);
      }
      setFile(target, data);
      cb(null);
    });
  }

  function mkdir(p, cb) {
    var target = key(p);
    calls.mkdir.push(target);
    setImmediate(function () {
      setDir(target);
      if (hooks.onMkdir) hooks.onMkdir(target);
      cb(null);
    });
  }

  function readFile(p, encoding, cb) {
    if (typeof encoding === 'function') {
      cb = encoding;
      encoding = 'utf8';
    }
    var target = key(p);
    calls.readFile.push(target);
    setImmediate(function () {
      if (files.has(target)) {
        var content = files.get(target).content;
        if (typeof content === 'string' && encoding) return cb(null, content);
        return cb(null, content);
      }
      if (dirs.has(target)) {
        var error = new Error('EISDIR: illegal operation on a directory, read');
        error.code = 'EISDIR';
        return cb(error);
      }
      cb(enoent(target, 'open'));
    });
  }

  function readdir(p, cb) {
    var target = key(p);
    calls.readdir.push(target);
    setImmediate(function () {
      if (!dirs.has(target)) return cb(enoent(target, 'scandir'));
      var names = new Set();
      var prefix = target + path.sep;
      Array.from(dirs.keys()).concat(Array.from(files.keys())).forEach(function (p) {
        if (p.indexOf(prefix) !== 0) return;
        var rest = p.slice(prefix.length);
        names.add(rest.split(path.sep)[0]);
      });
      cb(null, Array.from(names));
    });
  }

  var fakeFs = {
    stat: stat,
    lstat: stat,
    mkdir: mkdir,
    writeFile: writeFile,
    readFile: readFile,
    readdir: readdir
  };

  var fakeOs = {
    tmpdir: function () {
      return root;
    }
  };

  function exec(command, execOptions, cb) {
    if (typeof execOptions === 'function') {
      cb = execOptions;
      execOptions = {};
    }
    calls.exec.push(command);
    var child = {
      stdin: { end: function () {} },
      kill: function () {}
    };
    setImmediate(function () {
      if (hooks.onExec && hooks.onExec(command, cb)) return;
      if (/^powershell\.exe Start-Process /i.test(command)) {
        return cb(null, '', '');
      }
      if (/^rmdir \/s \/q "/i.test(command)) {
        if (hooks.removeError) return cb(hooks.removeError);
        var target = command.slice('rmdir /s /q "'.length, -1);
        removeTree(target);
        return cb(null, '', '');
      }
      cb(null, '', '');
    });
    return child;
  }

  var fakeChild = { exec: exec };

  function load() {
    platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', {
      value: 'win32',
      configurable: true
    });
    var originalLoad = Module._load;
    Module._load = function (request) {
      if (request === 'fs') return fakeFs;
      if (request === 'os') return fakeOs;
      if (request === 'child_process') return fakeChild;
      return originalLoad.apply(this, arguments);
    };
    delete require.cache[INDEX_PATH];
    try {
      sudo = require(INDEX_PATH);
    } finally {
      Module._load = originalLoad;
    }
    return sudo;
  }

  function restore() {
    if (platformDescriptor) {
      Object.defineProperty(process, 'platform', platformDescriptor);
      platformDescriptor = null;
    }
  }

  function run(command, runOptions) {
    if (!sudo) throw new Error('Call harness.load() before harness.run().');
    runOptions = runOptions || {};
    return new Promise(function (resolve) {
      var realSetTimeout = setTimeout;
      var realClearTimeout = clearTimeout;
      var previousSetTimeout = global.setTimeout;
      var guardMs = runOptions.guard || 5000;
      var settled = false;
      var guard = null;

      function fastSetTimeout(fn, ms) {
        var args = Array.prototype.slice.call(arguments, 2);
        var capped = Math.min(typeof ms === 'number' ? ms : 0, 10);
        return previousSetTimeout.apply(null, [fn, capped].concat(args));
      }

      function onUncaught(error) {
        finish({ uncaught: error });
      }

      function finish(value) {
        if (settled) return;
        settled = true;
        realClearTimeout(guard);
        global.setTimeout = previousSetTimeout;
        if (process.setUncaughtExceptionCaptureCallback) {
          process.setUncaughtExceptionCaptureCallback(null);
        } else {
          process.removeListener('uncaughtException', onUncaught);
        }
        resolve(value);
      }

      global.setTimeout = fastSetTimeout;
      if (process.setUncaughtExceptionCaptureCallback) {
        process.setUncaughtExceptionCaptureCallback(onUncaught);
      } else {
        process.on('uncaughtException', onUncaught);
      }
      guard = realSetTimeout(function () {
        finish({ timeout: true });
      }, guardMs);

      sudo.exec(command, runOptions.options || {}, function (error, stdout, stderr) {
        finish({ error: error, stdout: stdout, stderr: stderr });
      });
    });
  }

  return {
    root: root,
    calls: calls,
    hooks: hooks,
    files: files,
    dirs: dirs,
    load: load,
    restore: restore,
    run: run,
    setFile: setFile,
    setDir: setDir,
    path: path,
    get sudo() {
      return sudo;
    }
  };
}

module.exports = { createHarness: createHarness };
