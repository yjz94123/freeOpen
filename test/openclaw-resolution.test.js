/**
 * Tests for openclaw.js (resolveOpenclawEntry / resolveSystemOpenclawEntry)
 * and the spawnOpenclaw logic conditions introduced in main.js.
 *
 * Coverage:
 *   [A] resolveOpenclawEntry  – package.json bin variants + fallback
 *   [B] resolveSystemOpenclawEntry – macOS symlink, brew shell script,
 *       Windows .cmd (known limitation)
 *   [C] spawnOpenclaw conditions – shell flag, path-normalize isManaged check
 */

const test   = require('node:test');
const assert = require('node:assert/strict');
const path   = require('path');
const os     = require('os');
const fs     = require('fs');
const cp     = require('child_process');

// ── Electron mock (must run before any require of openclaw.js) ───────────────
const MOCK_USER_DATA = path.join(os.tmpdir(), `freeopentest-${process.pid}`);

(function setupElectronMock() {
  let electronPath;
  try { electronPath = require.resolve('electron'); } catch { return; }
  require.cache[electronPath] = {
    id: electronPath, filename: electronPath, loaded: true,
    exports: {
      app: {
        isPackaged: false,
        getPath: (name) => name === 'userData'
          ? MOCK_USER_DATA
          : path.join(os.tmpdir(), name),
      },
    },
  };
})();

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Load a fresh instance of openclaw.js.
 * If execSyncMock is provided it is installed into child_process BEFORE the
 * module loads, so the module's destructured `execSync` captures the mock.
 */
function freshOpenclaw(execSyncMock) {
  const orig = cp.execSync;
  if (execSyncMock) cp.execSync = execSyncMock;
  delete require.cache[require.resolve('../src/main/openclaw')];
  const mod = require('../src/main/openclaw');
  cp.execSync = orig; // restore global; module already captured mock by value
  return mod;
}

function makeTemp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'oc-test-'));
}

/** Create a file (including parent dirs) and return its absolute path. */
function writeEntry(dir, relPath) {
  const full = path.join(dir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, '#!/usr/bin/env node\n');
  return full;
}

function writePkg(dir, bin) {
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'openclaw', version: '1.0.0', bin }),
  );
}

// ════════════════════════════════════════════════════════════════════════════
// [A] resolveOpenclawEntry
// ════════════════════════════════════════════════════════════════════════════

test('[A1] resolveOpenclawEntry: empty directory → null', () => {
  const { resolveOpenclawEntry } = freshOpenclaw();
  const tmp = makeTemp();
  try {
    assert.equal(resolveOpenclawEntry(tmp), null);
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});

test('[A2] resolveOpenclawEntry: bin is string → uses that path', () => {
  const { resolveOpenclawEntry } = freshOpenclaw();
  const tmp = makeTemp();
  try {
    const entry = writeEntry(tmp, 'bin/openclaw.js');
    writePkg(tmp, 'bin/openclaw.js');
    assert.equal(resolveOpenclawEntry(tmp), entry);
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});

test('[A3] resolveOpenclawEntry: bin object with "openclaw" key → picks that key', () => {
  const { resolveOpenclawEntry } = freshOpenclaw();
  const tmp = makeTemp();
  try {
    writeEntry(tmp, 'bin/other.js');
    const entry = writeEntry(tmp, 'bin/openclaw.js');
    writePkg(tmp, { other: 'bin/other.js', openclaw: 'bin/openclaw.js' });
    assert.equal(resolveOpenclawEntry(tmp), entry);
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});

test('[A4] resolveOpenclawEntry: bin object without "openclaw" key → first value', () => {
  const { resolveOpenclawEntry } = freshOpenclaw();
  const tmp = makeTemp();
  try {
    const entry = writeEntry(tmp, 'bin/cli.js');
    writePkg(tmp, { cli: 'bin/cli.js' });
    assert.equal(resolveOpenclawEntry(tmp), entry);
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});

test('[A5] resolveOpenclawEntry: no bin in package.json → falls back to bin/openclaw.js', () => {
  const { resolveOpenclawEntry } = freshOpenclaw();
  const tmp = makeTemp();
  try {
    const fallback = writeEntry(tmp, 'bin/openclaw.js');
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'openclaw' }));
    assert.equal(resolveOpenclawEntry(tmp), fallback);
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});

test('[A6] resolveOpenclawEntry: bin points to non-existent file → null', () => {
  const { resolveOpenclawEntry } = freshOpenclaw();
  const tmp = makeTemp();
  try {
    writePkg(tmp, 'bin/missing.js');
    assert.equal(resolveOpenclawEntry(tmp), null);
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});

// ════════════════════════════════════════════════════════════════════════════
// [B] resolveSystemOpenclawEntry  (execSync is mocked)
// ════════════════════════════════════════════════════════════════════════════

test('[B1] which/where throws → entry=null, bin=null', () => {
  const { resolveSystemOpenclawEntry, getSystemOpenclawBin } = freshOpenclaw(
    () => { throw new Error('not found'); },
  );
  assert.equal(resolveSystemOpenclawEntry(), null);
  assert.equal(getSystemOpenclawBin(), null);
});

test('[B2] which/where returns empty string → entry=null, bin=null', () => {
  const { resolveSystemOpenclawEntry, getSystemOpenclawBin } = freshOpenclaw(
    () => '   \n   ',
  );
  assert.equal(resolveSystemOpenclawEntry(), null);
  assert.equal(getSystemOpenclawBin(), null);
});

test('[B3] macOS npm: symlink → .js entry → returned directly', () => {
  // Layout: tmp/bin/openclaw (symlink) → tmp/lib/node_modules/openclaw/bin/openclaw.js
  const tmp = makeTemp();
  try {
    const pkgDir  = path.join(tmp, 'lib', 'node_modules', 'openclaw');
    const entry   = writeEntry(pkgDir, 'bin/openclaw.js');
    writePkg(pkgDir, { openclaw: 'bin/openclaw.js' });

    const binDir  = path.join(tmp, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const symlink = path.join(binDir, 'openclaw');
    fs.symlinkSync(entry, symlink);

    const { resolveSystemOpenclawEntry, getSystemOpenclawBin } = freshOpenclaw(
      () => symlink + '\n',
    );
    // Use realpathSync on expected too: on macOS /var → /private/var is also a symlink
    assert.equal(resolveSystemOpenclawEntry(), fs.realpathSync(entry), 'entry is the .js file');
    assert.equal(getSystemOpenclawBin(),       symlink, 'bin cached as symlink path');
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});

test('[B4] macOS brew: shell-script bin → entry found via prefix lookup', () => {
  // Layout: tmp/bin/openclaw (shell script)
  //         tmp/lib/node_modules/openclaw/bin/openclaw.js
  // prefix = dirname(dirname(script)) = tmp  →  tmp/lib/node_modules/openclaw  ✓
  const tmp = makeTemp();
  try {
    const pkgDir = path.join(tmp, 'lib', 'node_modules', 'openclaw');
    const entry  = writeEntry(pkgDir, 'bin/openclaw.js');
    writePkg(pkgDir, { openclaw: 'bin/openclaw.js' });

    const binDir = path.join(tmp, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const script = path.join(binDir, 'openclaw');
    fs.writeFileSync(script, '#!/bin/sh\nexec node "$@"\n');

    const { resolveSystemOpenclawEntry, getSystemOpenclawBin } = freshOpenclaw(
      () => script + '\n',
    );
    assert.equal(resolveSystemOpenclawEntry(), entry,  'entry resolved via prefix');
    assert.equal(getSystemOpenclawBin(),       script, 'bin cached as script path');
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});

test('[B5] which output with multiple lines → only first line used', () => {
  const tmp = makeTemp();
  try {
    const pkgDir  = path.join(tmp, 'lib', 'node_modules', 'openclaw');
    const entry   = writeEntry(pkgDir, 'bin/openclaw.js');
    writePkg(pkgDir, { openclaw: 'bin/openclaw.js' });

    const binDir  = path.join(tmp, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const symlink = path.join(binDir, 'openclaw');
    fs.symlinkSync(entry, symlink);

    // Simulate `which -a openclaw` with multiple results
    const { resolveSystemOpenclawEntry } = freshOpenclaw(
      () => symlink + '\n/usr/bin/openclaw\n',
    );
    assert.equal(resolveSystemOpenclawEntry(), fs.realpathSync(entry));
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});

test('[B6] Windows npm: finds entry in same-dir node_modules (alongside .cmd)', () => {
  // Windows npm global install layout:
  //   binary:  <npm-prefix>\openclaw.cmd          (what "where" returns)
  //   package: <npm-prefix>\node_modules\openclaw
  //
  // Fix: check dirname(binPath)/node_modules/openclaw first, which matches this layout.
  const tmp = makeTemp();
  try {
    // tmp/ simulates %APPDATA%\npm
    const pkgDir = path.join(tmp, 'node_modules', 'openclaw');
    const entry  = writeEntry(pkgDir, 'bin/openclaw.js');
    writePkg(pkgDir, { openclaw: 'bin/openclaw.js' });

    const cmdFile = path.join(tmp, 'openclaw.cmd');
    fs.writeFileSync(cmdFile, '@echo off\r\nnode "%~dp0\\node_modules\\openclaw\\bin\\openclaw.js" %*\r\n');

    const { resolveSystemOpenclawEntry, getSystemOpenclawBin } = freshOpenclaw(
      () => cmdFile + '\r\n',
    );
    assert.equal(resolveSystemOpenclawEntry(), entry, 'entry resolved via same-dir node_modules');
    assert.equal(getSystemOpenclawBin(), cmdFile, 'bin cached as .cmd path');
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});

// ════════════════════════════════════════════════════════════════════════════
// [C] spawnOpenclaw conditions (pure logic – no actual child processes)
// ════════════════════════════════════════════════════════════════════════════

test('[C1] useShell flag: true only on win32 with .cmd binary', () => {
  const cases = [
    { platform: 'win32',  bin: 'C:\\npm\\openclaw.cmd',  expected: true  },
    { platform: 'win32',  bin: 'C:\\npm\\OPENCLAW.CMD',  expected: true  }, // case-insensitive
    { platform: 'win32',  bin: 'C:\\npm\\openclaw.exe',  expected: false },
    { platform: 'darwin', bin: '/usr/local/bin/openclaw', expected: false },
    { platform: 'linux',  bin: '/usr/local/bin/openclaw', expected: false },
    { platform: 'darwin', bin: '/brew/bin/openclaw.cmd',  expected: false }, // .cmd on non-win
  ];
  for (const { platform, bin, expected } of cases) {
    const useShell = platform === 'win32' && bin.toLowerCase().endsWith('.cmd');
    assert.equal(useShell, expected, `platform=${platform}  bin=${bin}`);
  }
});

test('[C2] isManaged check: path.normalize handles trailing sep and mixed sep', () => {
  const managedRoot = path.join(MOCK_USER_DATA, 'openclaw', 'cli');

  const managed = [
    path.join(managedRoot, 'bin', 'openclaw.js'),
    path.join(managedRoot, 'node_modules', 'foo', 'index.js'),
  ];
  const system = [
    '/usr/local/lib/node_modules/openclaw/bin/openclaw.js',
    '/opt/homebrew/lib/node_modules/openclaw/bin/openclaw.js',
    'C:\\Program Files\\openclaw\\bin\\openclaw.js',
  ];

  for (const entry of managed) {
    const isManaged = path.normalize(entry).startsWith(path.normalize(managedRoot));
    assert.equal(isManaged, true, `expected managed: ${entry}`);
  }
  for (const entry of system) {
    const isManaged = path.normalize(entry).startsWith(path.normalize(managedRoot));
    assert.equal(isManaged, false, `expected system: ${entry}`);
  }
});

test('[C3] getSystemOpenclawBin: returns null before any resolution attempt', () => {
  // Fresh module → _systemOpenclawBin is undefined → getSystemOpenclawBin() returns null
  const { getSystemOpenclawBin } = freshOpenclaw(() => { throw new Error(); });
  assert.equal(getSystemOpenclawBin(), null);
});

test('[C4] getSystemOpenclawBin: reflects bin path after successful resolution', () => {
  const tmp = makeTemp();
  try {
    const pkgDir  = path.join(tmp, 'lib', 'node_modules', 'openclaw');
    const entry   = writeEntry(pkgDir, 'bin/openclaw.js');
    writePkg(pkgDir, { openclaw: 'bin/openclaw.js' });

    const binDir  = path.join(tmp, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const symlink = path.join(binDir, 'openclaw');
    fs.symlinkSync(entry, symlink);

    const { resolveSystemOpenclawEntry, getSystemOpenclawBin } = freshOpenclaw(
      () => symlink + '\n',
    );
    resolveSystemOpenclawEntry();
    assert.equal(getSystemOpenclawBin(), symlink);
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});
