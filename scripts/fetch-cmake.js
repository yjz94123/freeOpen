#!/usr/bin/env node
/**
 * 下载 cmake 二进制及其模块目录，供打包时内嵌到 app resources。
 * cmake 运行时需要 bin/cmake + share/cmake-X.Y/Modules，缺一不可。
 *
 * macOS: cmake Universal（arm64 + x64）
 * Windows: cmake x64
 * 用法：node scripts/fetch-cmake.js [--version 3.31.7]
 */
const https = require('https');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const DEFAULT_VERSION = '3.31.7';

function parseVersion() {
  const idx = process.argv.indexOf('--version');
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  if (process.env.CMAKE_VERSION) return process.env.CMAKE_VERSION;
  return DEFAULT_VERSION;
}

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    function request(u) {
      https.get(u, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return request(res.headers.location);
        }
        if (res.statusCode !== 200) {
          return reject(new Error(`下载失败：${u}（状态码 ${res.statusCode}）`));
        }
        let downloaded = 0;
        res.on('data', (chunk) => {
          downloaded += chunk.length;
          process.stdout.write(`\r  已下载 ${(downloaded / 1024 / 1024).toFixed(1)} MB`);
        });
        res.pipe(file);
        file.on('finish', () => {
          process.stdout.write('\n');
          file.close(resolve);
        });
      }).on('error', (err) => {
        fs.unlink(dest, () => {});
        reject(err);
      });
    }
    request(url);
  });
}

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (result.status !== 0) {
    throw new Error(`执行失败：${cmd} ${args.join(' ')}`);
  }
}

function copyDir(src, dest) {
  fs.cpSync(src, dest, { recursive: true });
}

/** macOS: 从 .tar.gz 提取 cmake Universal */
async function fetchMac(version, tmp, resources) {
  const tarName = `cmake-${version}-macos-universal.tar.gz`;
  const url = `https://github.com/Kitware/CMake/releases/download/v${version}/${tarName}`;
  const extractedRoot = path.join(tmp, `cmake-${version}-macos-universal`);
  const contentsDir = path.join(extractedRoot, 'CMake.app', 'Contents');
  const outDir = path.join(resources, 'cmake', 'darwin');

  ensureDir(outDir);
  const archivePath = path.join(tmp, tarName);

  console.log(`\n[macOS] 下载 cmake ${version} Universal:`);
  console.log(`  ${url}`);
  await download(url, archivePath);

  console.log('  解压…');
  fs.rmSync(extractedRoot, { recursive: true, force: true });
  run('tar', ['-xzf', archivePath, '-C', tmp]);

  // 只复制 cmake 二进制（跳过 cmake-gui 等可能是损坏符号链接的文件）
  const binDest = path.join(outDir, 'bin');
  ensureDir(binDest);
  fs.copyFileSync(path.join(contentsDir, 'bin', 'cmake'), path.join(binDest, 'cmake'));
  fs.chmodSync(path.join(binDest, 'cmake'), 0o755);

  // 复制 share/ 目录（含 cmake Modules，cmake 运行时必须有）
  const shareSrc = path.join(contentsDir, 'share');
  const shareDest = path.join(outDir, 'share');
  fs.rmSync(shareDest, { recursive: true, force: true });
  copyDir(shareSrc, shareDest);

  fs.rmSync(archivePath, { force: true });
  fs.rmSync(extractedRoot, { recursive: true, force: true });

  const binSize = dirSize(binDest) / 1024 / 1024;
  const shareSize = dirSize(shareDest) / 1024 / 1024;
  console.log(`  bin/：${binSize.toFixed(1)} MB，share/：${shareSize.toFixed(1)} MB`);
  console.log(`  写入：${outDir}`);
}

/** Windows: 从 .zip 提取 cmake x64 */
async function fetchWin(version, tmp, resources) {
  const zipName = `cmake-${version}-windows-x86_64.zip`;
  const url = `https://github.com/Kitware/CMake/releases/download/v${version}/${zipName}`;
  const extractedRoot = path.join(tmp, `cmake-${version}-windows-x86_64`);
  const outDir = path.join(resources, 'cmake', 'win32-x64');

  ensureDir(outDir);
  const archivePath = path.join(tmp, zipName);

  console.log(`\n[Windows] 下载 cmake ${version} x64:`);
  console.log(`  ${url}`);
  await download(url, archivePath);

  console.log('  解压…');
  fs.rmSync(extractedRoot, { recursive: true, force: true });
  run('unzip', ['-q', archivePath, '-d', tmp]);

  // 只复制 cmake.exe
  const binDest = path.join(outDir, 'bin');
  ensureDir(binDest);
  fs.copyFileSync(path.join(extractedRoot, 'bin', 'cmake.exe'), path.join(binDest, 'cmake.exe'));

  // 复制 share/
  const shareSrc = path.join(extractedRoot, 'share');
  const shareDest = path.join(outDir, 'share');
  fs.rmSync(shareDest, { recursive: true, force: true });
  copyDir(shareSrc, shareDest);

  fs.rmSync(archivePath, { force: true });
  fs.rmSync(extractedRoot, { recursive: true, force: true });

  const binSize = dirSize(binDest) / 1024 / 1024;
  const shareSize = dirSize(shareDest) / 1024 / 1024;
  console.log(`  bin/：${binSize.toFixed(1)} MB，share/：${shareSize.toFixed(1)} MB`);
  console.log(`  写入：${outDir}`);
}

function dirSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(full);
    else total += fs.statSync(full).size;
  }
  return total;
}

async function main() {
  const version = parseVersion();
  const root = path.resolve(__dirname, '..');
  const resources = path.join(root, 'resources');
  const tmp = path.join(resources, '.tmp');
  ensureDir(tmp);

  await fetchMac(version, tmp, resources);
  await fetchWin(version, tmp, resources);

  console.log('\n完成：cmake 已就绪（macOS + Windows）。');
}

main().catch((err) => {
  console.error(`失败：${err.message}`);
  process.exit(1);
});
