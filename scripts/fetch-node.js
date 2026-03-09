const https = require('https');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function parseVersion() {
  const idx = process.argv.indexOf('--version');
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  if (process.env.NODE_VERSION) return process.env.NODE_VERSION;
  return null;
}

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function copyTree(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true });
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
        res.pipe(file);
        file.on('finish', () => file.close(resolve));
      }).on('error', (err) => reject(err));
    }
    request(url);
  });
}

function run(cmd, args, cwd) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', cwd });
  if (result.status !== 0) {
    throw new Error(`执行失败：${cmd} ${args.join(' ')}`);
  }
}

async function main() {
  const version = parseVersion();
  if (!version) {
    console.error('请指定 Node 版本，例如：NODE_VERSION=22.22.0 npm run fetch:node');
    process.exit(1);
  }

  const root = path.resolve(__dirname, '..');
  const resources = path.join(root, 'resources');
  const tmp = path.join(resources, '.tmp');
  ensureDir(tmp);

  const base = `https://nodejs.org/dist/v${version}`;

  const targets = [
    {
      name: 'darwin-arm64',
      file: `node-v${version}-darwin-arm64.tar.xz`,
      extract: 'tar',
      binPath: `node-v${version}-darwin-arm64/bin/node`,
      npmPath: `node-v${version}-darwin-arm64/lib/node_modules/npm`,
      outDir: path.join(resources, 'node', 'darwin-arm64'),
      outFile: 'node'
    },
    {
      name: 'darwin-x64',
      file: `node-v${version}-darwin-x64.tar.xz`,
      extract: 'tar',
      binPath: `node-v${version}-darwin-x64/bin/node`,
      npmPath: `node-v${version}-darwin-x64/lib/node_modules/npm`,
      outDir: path.join(resources, 'node', 'darwin-x64'),
      outFile: 'node'
    },
    {
      name: 'win32-x64',
      file: `node-v${version}-win-x64.zip`,
      extract: 'zip',
      binPath: `node-v${version}-win-x64/node.exe`,
      npmPath: `node-v${version}-win-x64/node_modules/npm`,
      outDir: path.join(resources, 'node', 'win32-x64'),
      outFile: 'node.exe'
    }
  ];

  for (const t of targets) {
    const url = `${base}/${t.file}`;
    const archivePath = path.join(tmp, t.file);

    console.log(`下载 ${t.name}: ${url}`);
    await download(url, archivePath);

    console.log(`解压 ${t.name}`);
    if (t.extract === 'tar') {
      run('tar', ['-xJf', archivePath, '-C', tmp]);
    } else {
      run('unzip', ['-q', archivePath, '-d', tmp]);
    }

    const extractedBin = path.join(tmp, t.binPath);
    if (!fs.existsSync(extractedBin)) {
      throw new Error(`未找到二进制: ${extractedBin}`);
    }

    ensureDir(t.outDir);
    const outPath = path.join(t.outDir, t.outFile);
    fs.copyFileSync(extractedBin, outPath);

    const extractedNpmDir = path.join(tmp, t.npmPath);
    if (!fs.existsSync(extractedNpmDir)) {
      throw new Error(`未找到 npm 运行时: ${extractedNpmDir}`);
    }
    copyTree(extractedNpmDir, path.join(t.outDir, 'npm'));

    if (t.outFile === 'node') {
      fs.chmodSync(outPath, 0o755);
    }

    console.log(`写入 ${t.name}: ${outPath} + npm runtime`);
  }

  console.log('完成：已下载并填充所有平台的 Node 二进制。');
}

main().catch((err) => {
  console.error(`失败：${err.message}`);
  process.exit(1);
});
