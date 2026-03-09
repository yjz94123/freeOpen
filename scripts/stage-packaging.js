const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const pngToIcoModule = require('png-to-ico');
const pngToIco = pngToIcoModule.default || pngToIcoModule;

const root = path.resolve(__dirname, '..');
const stageRoot = path.join(root, '.packaging');
const stageResourcesRoot = path.join(stageRoot, 'resources');
const stagePluginsRoot = path.join(stageRoot, 'plugins');
const buildResourcesRoot = path.join(stageRoot, 'build-resources');
const rendererBuildIndex = path.join(root, 'build', 'renderer', 'index.html');
const resourcesRoot = path.join(root, 'resources');
const bundledPluginsRoot = path.join(root, 'plugins', 'bundled');
const iconSourceSvg = path.join(root, 'src', 'renderer', 'assets', 'img', 'freeOpen-icon.svg');

function assertFile(label, filePath, mode = fs.constants.R_OK) {
  try {
    fs.accessSync(filePath, mode);
  } catch {
    throw new Error(`${label} 不可用: ${filePath}`);
  }
}

function rmAndMkdir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // 目录可能被上次构建的进程锁定，尝试逐项删除子内容
    try {
      for (const entry of fs.readdirSync(dir)) {
        fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
      }
    } catch {
      // ignore
    }
  }
  fs.mkdirSync(dir, { recursive: true });
}

function copyTree(src, dest) {
  fs.cpSync(src, dest, {
    recursive: true,
    dereference: true,
    filter(current) {
      const rel = path.relative(src, current);
      if (!rel) return true;
      if (rel === '.DS_Store') return false;
      if (rel === '.tmp' || rel.startsWith(`.tmp${path.sep}`)) return false;
      if (/\.bak-/.test(path.basename(rel))) return false;
      return true;
    }
  });
}

function hasCommand(command) {
  try {
    execFileSync('bash', ['-lc', `command -v ${command}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function generatePngIcon(targetPath) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  execFileSync('sips', ['-s', 'format', 'png', iconSourceSvg, '--out', targetPath], { stdio: 'ignore' });
}

function generateIcnsIcon(basePngPath, targetPath) {
  const iconsetDir = path.join(buildResourcesRoot, 'icon.iconset');
  rmAndMkdir(iconsetDir);

  const sizes = [
    { size: 16, name: 'icon_16x16.png' },
    { size: 32, name: 'icon_16x16@2x.png' },
    { size: 32, name: 'icon_32x32.png' },
    { size: 64, name: 'icon_32x32@2x.png' },
    { size: 128, name: 'icon_128x128.png' },
    { size: 256, name: 'icon_128x128@2x.png' },
    { size: 256, name: 'icon_256x256.png' },
    { size: 512, name: 'icon_256x256@2x.png' },
    { size: 512, name: 'icon_512x512.png' },
    { size: 1024, name: 'icon_512x512@2x.png' }
  ];

  for (const entry of sizes) {
    execFileSync('sips', ['-z', String(entry.size), String(entry.size), basePngPath, '--out', path.join(iconsetDir, entry.name)], {
      stdio: 'ignore'
    });
  }

  execFileSync('iconutil', ['-c', 'icns', iconsetDir, '-o', targetPath], { stdio: 'ignore' });
}

async function generateIcoIcon(basePngPath, targetPath) {
  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const pngPaths = [];
  for (const size of icoSizes) {
    const outPath = path.join(buildResourcesRoot, `icon-${size}.png`);
    execFileSync('sips', ['-z', String(size), String(size), basePngPath, '--out', outPath], { stdio: 'ignore' });
    pngPaths.push(outPath);
  }
  const buffer = await pngToIco(pngPaths);
  fs.writeFileSync(targetPath, buffer);
}

async function stageIcons() {
  if (!fs.existsSync(iconSourceSvg) || !hasCommand('sips')) {
    return;
  }

  const pngPath = path.join(buildResourcesRoot, 'icon.png');
  generatePngIcon(pngPath);

  if (process.platform === 'darwin' && hasCommand('iconutil')) {
    generateIcnsIcon(pngPath, path.join(buildResourcesRoot, 'icon.icns'));
  }

  try {
    await generateIcoIcon(pngPath, path.join(buildResourcesRoot, 'icon.ico'));
  } catch (err) {
    console.warn(`ico 生成失败: ${err.message}`);
  }
}

async function main() {
  if (!fs.existsSync(rendererBuildIndex)) {
    throw new Error('缺少 build/renderer/index.html，请先运行 npm run build:renderer');
  }

  const winOnly = process.env.WIN_ONLY === '1';
  if (!winOnly) {
    assertFile('darwin-arm64 Node', path.join(resourcesRoot, 'node', 'darwin-arm64', 'node'), fs.constants.X_OK);
    assertFile('darwin-arm64 npm', path.join(resourcesRoot, 'node', 'darwin-arm64', 'npm', 'bin', 'npm-cli.js'));
    assertFile('darwin-x64 Node', path.join(resourcesRoot, 'node', 'darwin-x64', 'node'), fs.constants.X_OK);
    assertFile('darwin-x64 npm', path.join(resourcesRoot, 'node', 'darwin-x64', 'npm', 'bin', 'npm-cli.js'));
  }
  assertFile('win32-x64 Node', path.join(resourcesRoot, 'node', 'win32-x64', 'node.exe'), fs.constants.R_OK);
  assertFile('win32-x64 npm', path.join(resourcesRoot, 'node', 'win32-x64', 'npm', 'bin', 'npm-cli.js'));

  const cmakeBins = [
    path.join(resourcesRoot, 'cmake', 'darwin', 'bin', 'cmake'),
    path.join(resourcesRoot, 'cmake', 'win32-x64', 'bin', 'cmake.exe')
  ];
  const missingCmake = cmakeBins.filter((p) => !fs.existsSync(p));
  if (missingCmake.length === 0) {
    console.log('cmake 二进制已就绪（macOS + Windows），将内嵌到 app。');
  } else {
    console.warn('警告：以下 cmake 二进制缺失，构建工具不可用时用户可能安装失败：');
    for (const p of missingCmake) console.warn(`  缺少：${p}`);
    console.warn('  请运行：node scripts/fetch-cmake.js');
  }
  assertFile('插件市场清单', path.join(resourcesRoot, 'plugin-marketplace.json'));
  assertFile('插件注册表清单', path.join(resourcesRoot, 'plugin-registry.json'));
  assertFile('安装器更新清单', path.join(resourcesRoot, 'installer-update.json'));

  rmAndMkdir(stageRoot);
  fs.mkdirSync(stageResourcesRoot, { recursive: true });
  fs.mkdirSync(stagePluginsRoot, { recursive: true });
  fs.mkdirSync(buildResourcesRoot, { recursive: true });

  copyTree(resourcesRoot, stageResourcesRoot);
  copyTree(bundledPluginsRoot, path.join(stagePluginsRoot, 'bundled'));
  await stageIcons();

  console.log(`Packaged resources staged at ${stageRoot}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
