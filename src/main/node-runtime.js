const { app } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

function getResourcesRoot() {
  // Packaged apps read from process.resourcesPath; dev reads from repo resources/
  return app.isPackaged
    ? process.resourcesPath
    : path.join(__dirname, '../../resources');
}

function getBundledNodeDir() {
  const platform = process.platform;
  const arch = process.arch;
  const base = path.join(getResourcesRoot(), 'node');

  if (platform === 'darwin') {
    if (arch === 'arm64') return path.join(base, 'darwin-arm64');
    if (arch === 'x64') return path.join(base, 'darwin-x64');
  }

  if (platform === 'win32') {
    if (arch === 'x64') return path.join(base, 'win32-x64');
  }

  const err = new Error(`不支持的平台: ${platform}-${arch}`);
  err.code = 'UNSUPPORTED_PLATFORM';
  throw err;
}

function getBundledNodePath() {
  const base = getBundledNodeDir();
  return process.platform === 'win32'
    ? path.join(base, 'node.exe')
    : path.join(base, 'node');
}

function getBundledNpmCliPath() {
  return path.join(getBundledNodeDir(), 'npm', 'bin', 'npm-cli.js');
}

function getBundledCmakeDir() {
  // Returns the bin/ directory so cmake can locate ../share/cmake-X.Y/ (CMAKE_ROOT)
  const base = path.join(getResourcesRoot(), 'cmake');
  if (process.platform === 'darwin') return path.join(base, 'darwin', 'bin');
  if (process.platform === 'win32') return path.join(base, 'win32-x64', 'bin');
  return null;
}

function getBundledCmakePath() {
  const dir = getBundledCmakeDir();
  if (!dir) return null;
  return path.join(dir, process.platform === 'win32' ? 'cmake.exe' : 'cmake');
}

function spawnBundledNode(args, options = {}) {
  const nodePath = getBundledNodePath();
  fs.accessSync(nodePath, fs.constants.X_OK);
  return spawn(nodePath, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options
  });
}

module.exports = {
  getBundledNodeDir,
  getBundledNodePath,
  getBundledNpmCliPath,
  getBundledCmakeDir,
  getBundledCmakePath,
  spawnBundledNode
};
