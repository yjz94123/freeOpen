const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync, execFileSync } = require('child_process');
const { getBundledNodePath } = require('./node-runtime');

// macOS/Linux: ~/.local/bin/openclaw
// Windows:     %USERPROFILE%\AppData\Local\Programs\openclaw\openclaw.cmd
//              并将该目录加入用户 PATH

function getShimDir() {
  if (process.platform === 'win32') {
    return path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'openclaw');
  }
  return path.join(os.homedir(), '.local', 'bin');
}

function getShimPath() {
  const dir = getShimDir();
  if (process.platform === 'win32') {
    return path.join(dir, 'openclaw.cmd');
  }
  return path.join(dir, 'openclaw');
}

function writeShimMac(shimPath, nodePath, entryPath) {
  const content = `#!/bin/sh\nexec ${JSON.stringify(nodePath)} ${JSON.stringify(entryPath)} "$@"\n`;
  fs.mkdirSync(path.dirname(shimPath), { recursive: true });
  fs.writeFileSync(shimPath, content, { mode: 0o755 });
}

function writeShimWin(shimPath, nodePath, entryPath) {
  // .cmd 文件，路径用双引号包裹处理空格
  const content = `@echo off\r\n"${nodePath}" "${entryPath}" %*\r\n`;
  fs.mkdirSync(path.dirname(shimPath), { recursive: true });
  fs.writeFileSync(shimPath, content);
}

// 将目录加入 Windows 用户 PATH（注册表，不需要管理员权限）
function addToWinUserPath(dir) {
  try {
    const current = execFileSync('reg', [
      'query', 'HKCU\\Environment', '/v', 'PATH'
    ], { encoding: 'utf8', windowsHide: true });

    const match = current.match(/PATH\s+REG(?:_EXPAND)?_SZ\s+(.+)/i);
    const existing = match ? match[1].trim() : '';

    const dirs = existing.split(';').map(s => s.trim()).filter(Boolean);
    if (dirs.some(d => d.toLowerCase() === dir.toLowerCase())) return; // 已存在

    const newPath = [...dirs, dir].join(';');
    execFileSync('reg', [
      'add', 'HKCU\\Environment', '/v', 'PATH',
      '/t', 'REG_EXPAND_SZ', '/d', newPath, '/f'
    ], { windowsHide: true });
  } catch {
    // 忽略，不影响主流程
  }
}

/**
 * 在安装完成后创建系统 shim，使用户可在终端直接使用 openclaw 命令。
 * @param {string} entryPath - openclaw 入口 JS 文件路径
 * @returns {{ shimPath: string, needsPathReload: boolean } | null}
 */
function installShim(entryPath) {
  try {
    const nodePath = getBundledNodePath();
    const shimPath = getShimPath();

    if (process.platform === 'win32') {
      writeShimWin(shimPath, nodePath, entryPath);
      const shimDir = getShimDir();
      addToWinUserPath(shimDir);
      return { shimPath, needsPathReload: true };
    } else {
      writeShimMac(shimPath, nodePath, entryPath);
      return { shimPath, needsPathReload: false };
    }
  } catch {
    return null;
  }
}

/**
 * 检测 ~/.local/bin 是否在 shell 配置文件中（macOS）
 * 不在则追加 export PATH 到 ~/.zshrc 或 ~/.bash_profile
 */
function ensureMacPathConfig() {
  if (process.platform !== 'darwin') return;
  const localBin = path.join(os.homedir(), '.local', 'bin');

  // 检查 PATH 环境变量（当前进程继承的）
  const pathDirs = (process.env.PATH || '').split(':');
  if (pathDirs.some(d => d === localBin)) return; // 已在 PATH 中

  const line = `\nexport PATH="$HOME/.local/bin:$PATH"`;
  const candidates = [
    path.join(os.homedir(), '.zshrc'),
    path.join(os.homedir(), '.bash_profile'),
  ];
  for (const rc of candidates) {
    try {
      const content = fs.existsSync(rc) ? fs.readFileSync(rc, 'utf8') : '';
      if (content.includes('.local/bin')) return; // 已配置
      fs.appendFileSync(rc, line);
      return;
    } catch {
      // 尝试下一个
    }
  }
}

module.exports = { installShim, ensureMacPathConfig, getShimPath };
