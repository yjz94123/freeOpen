const { app } = require('electron');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function getResourcesRoot() {
  return app.isPackaged
    ? process.resourcesPath
    : path.join(__dirname, '../../resources');
}

function getResourceOpenclawRoot() {
  return path.join(getResourcesRoot(), 'openclaw');
}

function getUserOpenclawRoot() {
  return path.join(app.getPath('userData'), 'openclaw', 'cli');
}

function readJson(p) {
  const raw = fs.readFileSync(p, 'utf8');
  return JSON.parse(raw);
}

function resolveFromPackageJson(pkgDir) {
  const pkgPath = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(pkgPath)) return null;

  const pkg = readJson(pkgPath);
  if (!pkg.bin) return null;

  if (typeof pkg.bin === 'string') {
    return path.join(pkgDir, pkg.bin);
  }

  if (typeof pkg.bin === 'object') {
    if (pkg.bin.openclaw) return path.join(pkgDir, pkg.bin.openclaw);
    const first = Object.values(pkg.bin)[0];
    if (first) return path.join(pkgDir, first);
  }

  return null;
}

function resolveOpenclawEntry(root) {
  const fromPkg = resolveFromPackageJson(root);
  if (fromPkg && fs.existsSync(fromPkg)) return fromPkg;

  const fallback = path.join(root, 'bin', 'openclaw.js');
  if (fs.existsSync(fallback)) return fallback;

  return null;
}

function getOpenclawEntry(root) {
  const entry = resolveOpenclawEntry(root);
  if (entry) return entry;

  const err = new Error('未找到 openclaw 入口文件');
  err.code = 'OPENCLAW_NOT_FOUND';
  throw err;
}

let _systemOpenclawBin = undefined; // undefined=未检测, null=未找到, string=找到的 binary 路径

function getSystemOpenclawBin() {
  return _systemOpenclawBin || null;
}

function resolveSystemOpenclawEntry() {
  let binPath;
  try {
    const cmd = process.platform === 'win32' ? 'where openclaw' : 'which openclaw';
    const out = execSync(cmd, { encoding: 'utf8', timeout: 3000 });
    binPath = out.trim().split(/\r?\n/)[0].trim();
  } catch {
    _systemOpenclawBin = null;
    return null;
  }
  if (!binPath) {
    _systemOpenclawBin = null;
    return null;
  }
  _systemOpenclawBin = binPath; // 缓存 binary 路径，供 spawnOpenclaw 使用

  // npm global 安装时 bin 通常是指向 .js 入口的符号链接
  let realPath = binPath;
  try { realPath = fs.realpathSync(binPath); } catch {}

  if (realPath.endsWith('.js') && fs.existsSync(realPath)) {
    return realPath;
  }

  // 从 realPath 向上找 package.json 所在目录
  try {
    let dir = path.dirname(realPath);
    for (let i = 0; i < 5; i++) {
      if (fs.existsSync(path.join(dir, 'package.json'))) {
        const entry = resolveOpenclawEntry(dir);
        if (entry) return entry;
        break;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {}

  // 从 bin 路径推断 npm prefix：
  //   Unix:    /prefix/bin/openclaw  -> /prefix/lib/node_modules/openclaw
  //   Windows: %APPDATA%\npm\openclaw.cmd -> %APPDATA%\npm\node_modules\openclaw
  try {
    const binDir = path.dirname(binPath);
    const prefix = path.dirname(binDir);
    for (const pkgDir of [
      path.join(binDir, 'node_modules', 'openclaw'),      // Windows npm: same dir as .cmd
      path.join(prefix, 'lib', 'node_modules', 'openclaw'), // Unix npm: /prefix/lib/node_modules
      path.join(prefix, 'node_modules', 'openclaw'),        // fallback
    ]) {
      const entry = resolveOpenclawEntry(pkgDir);
      if (entry) return entry;
    }
  } catch {}

  return null;
}

module.exports = {
  getResourcesRoot,
  getResourceOpenclawRoot,
  getUserOpenclawRoot,
  resolveOpenclawEntry,
  getOpenclawEntry,
  getSystemOpenclawBin,
  resolveSystemOpenclawEntry
};
