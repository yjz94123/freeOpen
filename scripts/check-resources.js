const fs = require('fs');
const path = require('path');

function existsAndExecutable(p) {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function existsAndReadable(p) {
  try {
    fs.accessSync(p, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function checkPath(label, p, mode = 'exec') {
  const ok = mode === 'read' ? existsAndReadable(p) : existsAndExecutable(p);
  if (!ok) {
    console.error(`缺失或不可用: ${label} -> ${p}`);
    return false;
  }
  console.log(`OK: ${label} -> ${p}`);
  return true;
}

const root = path.resolve(__dirname, '..');
const resourcesRoot = path.join(root, 'resources');
const nodeRoot = path.join(resourcesRoot, 'node');
const installerUpdateConfig = path.join(resourcesRoot, 'installer-update.json');

const paths = {
  'darwin-arm64': {
    node: path.join(nodeRoot, 'darwin-arm64', 'node'),
    npmCli: path.join(nodeRoot, 'darwin-arm64', 'npm', 'bin', 'npm-cli.js'),
    nodeMode: 'exec'
  },
  'darwin-x64': {
    node: path.join(nodeRoot, 'darwin-x64', 'node'),
    npmCli: path.join(nodeRoot, 'darwin-x64', 'npm', 'bin', 'npm-cli.js'),
    nodeMode: 'exec'
  },
  'win32-x64': {
    node: path.join(nodeRoot, 'win32-x64', 'node.exe'),
    npmCli: path.join(nodeRoot, 'win32-x64', 'npm', 'bin', 'npm-cli.js'),
    // On non-Windows hosts, .exe does not need executable bit.
    nodeMode: 'read'
  }
};

const checkAll = process.env.CHECK_ALL === '1';

let ok = true;
function checkRuntime(label, runtime) {
  let passed = true;
  passed = checkPath(`${label} node`, runtime.node, runtime.nodeMode || 'exec') && passed;
  passed = checkPath(`${label} npm`, runtime.npmCli, 'read') && passed;
  return passed;
}

if (checkAll) {
  ok = checkRuntime('darwin-arm64', paths['darwin-arm64']) && ok;
  ok = checkRuntime('darwin-x64', paths['darwin-x64']) && ok;
  ok = checkRuntime('win32-x64', paths['win32-x64']) && ok;
} else {
  const platform = process.platform;
  const arch = process.arch;

  let key = `${platform}-${arch}`;
  if (key === 'darwin-arm64') {
    ok = checkRuntime(key, paths['darwin-arm64']);
  } else if (key === 'darwin-x64') {
    ok = checkRuntime(key, paths['darwin-x64']);
  } else if (key === 'win32-x64') {
    ok = checkRuntime(key, paths['win32-x64']);
  } else {
    console.error(`未配置的平台: ${key}`);
    ok = false;
  }
}

ok = checkPath('installer-update config', installerUpdateConfig, 'read') && ok;

if (!ok) {
  console.error('资源检查失败：请补齐 resources/node 中的内置 Node 和 npm 运行时。');
  process.exit(1);
}
