# Unit tests

These tests drive the real `index.js` Windows code path on Linux, macOS and
Windows without UAC. They do not need a Windows machine, PowerShell or admin
rights.

`test/harness.js` replaces `fs`, `os` and `child_process` with small in-memory
stubs (via `Module._load`) and forces `process.platform` to `win32` while
`index.js` runs. The stubs model only what the Windows backend uses:

- `os.tmpdir()` returns a per-test fake directory.
- `fs.mkdir` / `fs.writeFile` / `fs.readFile` / `fs.stat` / `fs.readdir` operate
  on an in-memory tree.
- `child_process.exec` records commands, simulates `powershell.exe
  Start-Process` elevation and `rmdir /s /q` cleanup.
- Tests can inject failures through `harness.hooks` (`onStat`, `onExec`,
  `onWriteFile`, `removeError`, ...).

## Run

```sh
npm test
```

This is the same command GitHub Actions runs on Ubuntu and Windows with the
Node versions in `.github/workflows/test.yml`.

## Scope

The tests cover the JavaScript logic of the Windows backend: quoting, batch
file generation, status parsing, error propagation, timeouts and cleanup. They
do **not** cover UAC, PowerShell argument parsing, cmd.exe parsing or real
Windows ACL behaviour; those still need the manual checklist in
`test-results` of the audit or a Windows machine. A passing test run is
therefore not evidence that elevation works end-to-end on Windows.

## Manual smoke scripts

`test.js` and `test-concurrent.js` are the original manual smoke scripts. They
invoke real elevation and are intentionally not part of `npm test`.
