const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const tar = require('tar');
const { spawn } = require('child_process');
const { app } = require('electron');
const { getUserOpenclawRoot, resolveOpenclawEntry, getResourcesRoot } = require('./openclaw');
const { getBundledNodeDir, getBundledNodePath, getBundledNpmCliPath, getBundledCmakeDir } = require('./node-runtime');
const { getRequestOptions } = require('./network-proxy');

const REQUEST_TIMEOUT_MS = 20000;
const MAX_REDIRECTS = 5;
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 500;
function getDepOptions(settings) {
  const skipEnv = process.env.OPENCLAW_SKIP_DEP_INSTALL === '1';
  const forceEnv = process.env.OPENCLAW_FORCE_DEP_INSTALL === '1';
  const skipSetting = settings && typeof settings.skipDepInstall === 'boolean'
    ? settings.skipDepInstall
    : null;
  const forceSetting = settings && typeof settings.forceDepInstall === 'boolean'
    ? settings.forceDepInstall
    : null;

  return {
    skip: skipSetting != null ? skipSetting : skipEnv,
    force: forceSetting != null ? forceSetting : forceEnv
  };
}

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function readJsonSafe(p) {
  try {
    const raw = fs.readFileSync(p, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(code) {
  return code === 429 || (code >= 500 && code < 600);
}

function isRetryableError(err) {
  const retryCodes = new Set([
    'ECONNRESET',
    'ETIMEDOUT',
    'EAI_AGAIN',
    'ENOTFOUND',
    'ECONNREFUSED'
  ]);
  return retryCodes.has(err.code);
}

async function withRetries(fn) {
  let lastErr;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!err.retryable || attempt === MAX_RETRIES) break;
      const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt);
      await sleep(delay);
    }
  }
  throw lastErr;
}

function toAbsoluteUrl(baseUrl, location) {
  try {
    return new URL(location, baseUrl).toString();
  } catch {
    return location;
  }
}

function fetchJsonOnce(url, settings, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, getRequestOptions(url, settings), (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        if (redirectCount >= MAX_REDIRECTS) {
          const err = new Error('Too many redirects');
          err.code = 'OPENCLAW_DOWNLOAD_FAILED';
          return reject(err);
        }
        const nextUrl = toAbsoluteUrl(url, res.headers.location);
        res.resume();
        return resolve(fetchJsonOnce(nextUrl, settings, redirectCount + 1));
      }
      if (res.statusCode !== 200) {
        const err = new Error(`HTTP ${res.statusCode}`);
        err.code = 'OPENCLAW_DOWNLOAD_FAILED';
        err.retryable = isRetryableStatus(res.statusCode);
        res.resume();
        return reject(err);
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          const err = new Error('JSON parse failed');
          err.code = 'OPENCLAW_DOWNLOAD_FAILED';
          reject(err);
        }
      });
    });

    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      const err = new Error('Request timeout');
      err.code = 'ETIMEDOUT';
      req.destroy(err);
    });

    req.on('error', (err) => {
      err.code = err.code || 'OPENCLAW_DOWNLOAD_FAILED';
      err.retryable = isRetryableError(err);
      reject(err);
    });
  });
}

function fetchJson(url, settings) {
  return withRetries(() => fetchJsonOnce(url, settings));
}

function parseIntegrity(integrity) {
  if (!integrity || typeof integrity !== 'string') return null;
  const first = integrity.trim().split(/\s+/)[0];
  const parts = first.split('-', 2);
  if (parts.length !== 2) return null;
  const [algo, value] = parts;
  if (!algo || !value) return null;
  return { algo, value, encoding: 'base64' };
}

function normalizeShasum(shasum) {
  if (!shasum || typeof shasum !== 'string') return null;
  const hex = shasum.trim().toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(hex)) return null;
  return { algo: 'sha1', value: hex, encoding: 'hex' };
}

function verifyIntegrity(hash, integrity) {
  if (!integrity) return;
  const digest = hash.digest(integrity.encoding);
  if (digest !== integrity.value) {
    const err = new Error('Integrity mismatch');
    err.code = 'OPENCLAW_INTEGRITY_MISMATCH';
    throw err;
  }
}

async function hasNodeModules(root) {
  try {
    const nm = path.join(root, 'node_modules');
    const stat = await fs.promises.stat(nm);
    if (!stat.isDirectory()) return false;
    const entries = await fs.promises.readdir(nm);
    return entries.length > 0;
  } catch {
    return false;
  }
}

function getDepsMarker(root) {
  return path.join(root, '.openclaw-deps-installed');
}

function resolvePackageManager() {
  if (process.platform === 'win32') return 'npm.cmd';
  return 'npm';
}

function summarizeInstallOutput(text) {
  const LOG_PATH_RE = /^A complete log of this run can be found in:/i;
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^npm notice\b/i.test(line))
    .filter((line) => !LOG_PATH_RE.test(line));
  if (lines.length === 0) return '';

  const normalized = lines
    .slice(-8)
    // Support both legacy "npm ERR!" and modern "npm error" prefixes
    .map((line) => line.replace(/^npm (ERR!|error)\s*/i, ''))
    .filter(Boolean)
    .filter((line) => !LOG_PATH_RE.test(line));

  return normalized[normalized.length - 1] || lines[lines.length - 1] || '';
}

function buildNativeBuildPath() {
  const extra = [];
  // Bundled cmake takes highest priority — works on macOS and Windows
  const bundledCmakeDir = getBundledCmakeDir();
  if (bundledCmakeDir) extra.push(bundledCmakeDir);
  if (process.platform === 'darwin') {
    // Fallback: Homebrew (Apple Silicon / Intel) and CMake.app
    extra.push(
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/Applications/CMake.app/Contents/bin'
    );
  }
  const base = process.env.PATH || '';
  if (extra.length === 0) return base;
  const existing = new Set(base.split(path.delimiter).filter(Boolean));
  const toAdd = extra.filter((p) => !existing.has(p));
  return toAdd.length > 0 ? `${toAdd.join(path.delimiter)}${path.delimiter}${base}` : base;
}

function resolvePackageManagerCommand() {
  try {
    const nodePath = getBundledNodePath();
    const nodeDir = getBundledNodeDir();
    const npmCliPath = getBundledNpmCliPath();
    fs.accessSync(nodePath, fs.constants.X_OK);
    fs.accessSync(npmCliPath, fs.constants.R_OK);
    const nativePath = buildNativeBuildPath();
    return {
      cmd: nodePath,
      args: [npmCliPath],
      env: {
        ...process.env,
        PATH: `${nodeDir}${path.delimiter}${nativePath}`,
        Path: `${nodeDir}${path.delimiter}${nativePath}`
      },
      bundled: true
    };
  } catch (err) {
    if (app.isPackaged) {
      const wrapped = new Error('Bundled npm runtime missing');
      wrapped.code = 'OPENCLAW_PM_NOT_FOUND';
      wrapped.bundled = true;
      wrapped.cause = err;
      throw wrapped;
    }
  }

  return {
    cmd: resolvePackageManager(),
    args: [],
    env: { ...process.env },
    bundled: false
  };
}

function getNpmCacheDir() {
  return path.join(app.getPath('userData'), 'openclaw', '.npm-cache');
}

function isPermissionDeniedError(err) {
  const text = `${err && (err.detail || '')} ${err && (err.stderr || '')} ${err && (err.stdout || '')} ${err && (err.message || '')}`;
  return /EACCES|EPERM|permission denied|access is denied|operation not permitted/i.test(text);
}

async function clearDirQuiet(dir) {
  try {
    await fs.promises.rm(dir, { recursive: true, force: true });
  } catch {
    // ignore cleanup failures
  }
}

function installDependencies(cliRoot, settings) {
  return new Promise((resolve, reject) => {
    const runtime = resolvePackageManagerCommand();
    const cmd = runtime.cmd;
    const npmCacheDir = getNpmCacheDir();
    const registry =
      (settings && settings.npmRegistry) ||
      process.env.OPENCLAW_NPM_REGISTRY ||
      'https://registry.npmmirror.com';
    ensureDir(npmCacheDir);
    const args = [
      ...runtime.args,
      'install',
      '--omit=dev',
      '--no-fund',
      '--no-audit',
      `--registry=${registry}`,
      `--cache=${npmCacheDir}`
    ];
    let stderr = '';
    let stdout = '';
    const child = spawn(cmd, args, {
      cwd: cliRoot,
      windowsHide: true,
      env: {
        ...runtime.env,
        npm_config_cache: npmCacheDir,
        NPM_CONFIG_CACHE: npmCacheDir
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    child.stdout.on('data', (buf) => {
      if (stdout.length >= 8192) return;
      stdout += buf.toString();
    });

    child.stderr.on('data', (buf) => {
      if (stderr.length >= 8192) return;
      stderr += buf.toString();
    });

    child.on('error', (err) => {
      if (err.code === 'ENOENT') {
        err.code = 'OPENCLAW_PM_NOT_FOUND';
        err.bundled = runtime.bundled;
      } else {
        err.code = err.code || 'OPENCLAW_DEP_INSTALL_FAILED';
      }
      err.command = [cmd, ...args].join(' ');
      err.npmCacheDir = npmCacheDir;
      reject(err);
    });

    child.on('close', (code, signal) => {
      if (code === 0) return resolve();
      const detail = summarizeInstallOutput(stderr) || summarizeInstallOutput(stdout);
      const exitLabel = code == null ? `signal ${signal || 'unknown'}` : `exit code ${code}`;
      const err = new Error(`dependency install failed with ${exitLabel}`);
      err.code = 'OPENCLAW_DEP_INSTALL_FAILED';
      err.exitCode = code;
      err.signal = signal || null;
      err.stderr = stderr;
      err.stdout = stdout;
      err.detail = detail;
      err.command = [cmd, ...args].join(' ');
      err.npmCacheDir = npmCacheDir;
      reject(err);
    });
  });
}

function isCmakeMissingError(err) {
  const text = `${err.stderr || ''} ${err.stdout || ''}`;
  return /cmake does not seem to be available/i.test(text);
}

function isWindowsBuildToolsError(err) {
  const text = `${err.stderr || ''} ${err.stdout || ''}`;
  return /gyp ERR! find VS|gyp ERR! find Python|spawn cl\.exe ENOENT|MSBuild.*not found|MSBUILD.*not found/i.test(text);
}

function findWinget() {
  try {
    const { execFileSync } = require('child_process');
    execFileSync('winget', ['--version'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

function wingetInstall(packageId, extraArgs, onLog) {
  return new Promise((resolve, reject) => {
    const args = [
      'install', packageId,
      '--accept-source-agreements',
      '--accept-package-agreements',
      ...extraArgs
    ];
    if (onLog) onLog(`winget install ${packageId} 正在运行…`);
    const child = spawn('winget', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: false,
      env: { ...process.env }
    });
    child.stdout.on('data', (chunk) => {
      const line = chunk.toString().trimEnd();
      if (line && onLog) onLog(line);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      // 0 = 成功；0x8A150008 (-1978335189) = 已安装，同样视为成功
      if (code === 0 || code === -1978335189) return resolve();
      reject(new Error(`winget install ${packageId} 失败（exit ${code}）`));
    });
  });
}

async function wingetInstallWindowsBuildTools(onLog) {
  if (onLog) onLog('正在安装 Windows 构建工具，这可能需要 10～30 分钟，请耐心等待…');

  // Step 1: Python 3（node-gyp 需要）
  if (onLog) onLog('[1/2] 正在安装 Python 3…');
  await wingetInstall('Python.Python.3', ['--silent'], onLog);
  if (onLog) onLog('Python 3 安装完成。');

  // Step 2: Visual Studio Build Tools with C++ workload
  if (onLog) onLog('[2/2] 正在安装 Visual Studio Build Tools（含 C++ 工具集）…');
  await wingetInstall(
    'Microsoft.VisualStudio.2022.BuildTools',
    ['--override', '--wait --quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended'],
    onLog
  );
  if (onLog) onLog('Visual Studio Build Tools 安装完成。');
}

function isNetworkError(err) {
  const text = `${err && (err.detail || '')} ${err && (err.stderr || '')} ${err && (err.stdout || '')} ${err && (err.message || '')}`;
  return /EAI_AGAIN|ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|FETCH_ERROR|network request to .* failed/i.test(text);
}


function findBrew() {
  const candidates = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'];
  for (const p of candidates) {
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch {}
  }
  return null;
}

function brewInstallCmake(brewPath, onLog) {
  return new Promise((resolve, reject) => {
    if (onLog) onLog('正在通过 Homebrew 安装 cmake，请稍候…');
    const child = spawn(brewPath, ['install', 'cmake'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env }
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`brew install cmake 失败，退出码 ${code}`));
    });
  });
}

async function ensureDependencies(cliRoot, onLog, options = {}) {
  if (options.skip) {
    if (options.onStep) options.onStep('deps', 'skipped');
    return;
  }
  const marker = getDepsMarker(cliRoot);
  if (!options.force && fs.existsSync(marker)) {
    if (options.onStep) options.onStep('deps', 'skipped');
    return;
  }
  if (!options.force && await hasNodeModules(cliRoot)) {
    fs.writeFileSync(marker, '1');
    if (options.onStep) options.onStep('deps', 'done');
    return;
  }
  if (options.onStep) options.onStep('deps', 'running');
  if (onLog) onLog('正在安装 openclaw 依赖（可能需要几分钟）…');
  try {
    await installDependencies(cliRoot, options.settings);
  } catch (err) {
    if (process.platform === 'darwin' && isCmakeMissingError(err)) {
      const brew = findBrew();
      if (brew) {
        await brewInstallCmake(brew, onLog);
        if (onLog) onLog('cmake 安装完成，正在重试依赖安装…');
        await installDependencies(cliRoot, options.settings);
      } else {
        const wrapped = new Error('缺少构建工具 cmake，请先运行：brew install cmake');
        wrapped.code = 'OPENCLAW_CMAKE_MISSING';
        wrapped.cause = err;
        throw wrapped;
      }
    } else if (process.platform === 'win32' && isWindowsBuildToolsError(err)) {
      if (findWinget()) {
        await wingetInstallWindowsBuildTools(onLog);
        if (onLog) onLog('构建工具安装完成，正在重试依赖安装…');
        await installDependencies(cliRoot, options.settings);
        if (onLog) onLog('依赖安装重试成功。');
      } else {
        const wrapped = new Error('缺少 Windows 构建工具（Visual Studio Build Tools + Python 3），且未找到 winget，请手动安装后重试。');
        wrapped.code = 'OPENCLAW_WIN_BUILD_TOOLS_MISSING';
        wrapped.cause = err;
        throw wrapped;
      }
    } else if (process.platform === 'win32' && isPermissionDeniedError(err)) {
      const npmCacheDir = err.npmCacheDir || getNpmCacheDir();
      if (onLog) onLog('检测到 Windows 权限/缓存冲突，正在清理本地 npm 缓存并重试一次…');
      await clearDirQuiet(npmCacheDir);
      ensureDir(npmCacheDir);
      // Remove partial installs to avoid retrying against read-only/locked leftovers.
      await clearDirQuiet(path.join(cliRoot, 'node_modules'));
      await sleep(300);
      await installDependencies(cliRoot, options.settings);
      if (onLog) onLog('依赖安装重试成功。');
    } else if (isNetworkError(err)) {
      const npmCacheDir = err.npmCacheDir || getNpmCacheDir();
      if (onLog) onLog('依赖下载遇到网络问题，清理缓存后自动重试一次…');
      // Clear corrupted partial downloads from cache before retrying.
      await clearDirQuiet(npmCacheDir);
      ensureDir(npmCacheDir);
      await sleep(1000);
      await installDependencies(cliRoot, options.settings);
      if (onLog) onLog('依赖安装重试成功。');
    } else {
      throw err;
    }
  }
  fs.writeFileSync(marker, '1');
  if (onLog) onLog('openclaw 依赖安装完成。');
  if (options.onStep) options.onStep('deps', 'done');
}

function downloadFileOnce(url, dest, onLog, integrity, onProgress, redirectCount = 0, settings) {
  return new Promise((resolve, reject) => {
    const tmpPath = `${dest}.part`;
    let lastPercent = -1;
    let lastProgressPercent = -1;
    let file = null;
    let finished = false;

    const cleanup = () => {
      if (file) {
        file.destroy();
        file = null;
      }
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch {
        // ignore cleanup failures
      }
    };

    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // ignore cleanup failures
    }

    const req = https.get(url, getRequestOptions(url, settings), (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        if (redirectCount >= MAX_REDIRECTS) {
          const err = new Error('Too many redirects');
          err.code = 'OPENCLAW_DOWNLOAD_FAILED';
          return reject(err);
        }
        const nextUrl = toAbsoluteUrl(url, res.headers.location);
        res.resume();
        return resolve(downloadFileOnce(
          nextUrl,
          dest,
          onLog,
          integrity,
          onProgress,
          redirectCount + 1,
          settings
        ));
      }
      if (res.statusCode !== 200) {
        const err = new Error(`HTTP ${res.statusCode}`);
        err.code = 'OPENCLAW_DOWNLOAD_FAILED';
        err.retryable = isRetryableStatus(res.statusCode);
        res.resume();
        return reject(err);
      }

      const total = Number(res.headers['content-length'] || 0);
      let downloaded = 0;
      const hash = integrity ? crypto.createHash(integrity.algo) : null;

      file = fs.createWriteStream(tmpPath);

      file.on('error', (err) => {
        if (finished) return;
        finished = true;
        cleanup();
        err.code = err.code || 'OPENCLAW_DOWNLOAD_FAILED';
        reject(err);
      });

      res.on('data', (chunk) => {
        downloaded += chunk.length;
        if (hash) hash.update(chunk);
        if (total > 0 && onLog) {
          const percent = Math.floor((downloaded / total) * 100);
          if (percent !== lastPercent && percent % 5 === 0) {
            lastPercent = percent;
            onLog(`下载中… ${percent}%`);
          }
          if (onProgress && percent !== lastProgressPercent) {
            lastProgressPercent = percent;
            onProgress(percent);
          }
        }
      });

      res.on('error', (err) => {
        if (finished) return;
        finished = true;
        cleanup();
        err.code = err.code || 'OPENCLAW_DOWNLOAD_FAILED';
        err.retryable = isRetryableError(err);
        reject(err);
      });

      res.pipe(file);
      file.on('finish', () => {
        file.close(() => {
          if (finished) return;
          finished = true;
          try {
            if (hash) verifyIntegrity(hash, integrity);
            fs.renameSync(tmpPath, dest);
            resolve();
          } catch (err) {
            cleanup();
            err.code = err.code || 'OPENCLAW_DOWNLOAD_FAILED';
            reject(err);
          }
        });
      });
    });

    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      const err = new Error('Request timeout');
      err.code = 'ETIMEDOUT';
      req.destroy(err);
    });

    req.on('error', (err) => {
      if (finished) return;
      finished = true;
      cleanup();
      err.code = err.code || 'OPENCLAW_DOWNLOAD_FAILED';
      err.retryable = isRetryableError(err);
      reject(err);
    });
  });
}

function downloadFile(url, dest, onLog, integrity, onProgress, settings) {
  return withRetries(() => downloadFileOnce(url, dest, onLog, integrity, onProgress, 0, settings));
}

function getDownloadConfig(settings) {
  const envUrl = process.env.OPENCLAW_TARBALL_URL || process.env.OPENCLAW_DOWNLOAD_URL || null;
  const envVersion = process.env.OPENCLAW_VERSION || null;
  const envPackage = process.env.OPENCLAW_PACKAGE_NAME || 'openclaw';
  const settingUrl = settings && settings.downloadUrl ? settings.downloadUrl : null;
  const settingVersion = settings && settings.version ? settings.version : null;
  const settingPackage = settings && settings.packageName ? settings.packageName : null;

  const configPath = path.join(getResourcesRoot(), 'openclaw-download.json');
  let fileCfg = null;
  if (fs.existsSync(configPath)) {
    fileCfg = readJsonSafe(configPath) || {};
  }

  return {
    tarballUrl: settingUrl || envUrl || (fileCfg && fileCfg.tarballUrl) || null,
    version: settingVersion || envVersion || (fileCfg && fileCfg.version) || null,
    packageName: settingPackage || (fileCfg && fileCfg.packageName) || envPackage
  };
}

async function resolveTarball(settings) {
  const cfg = getDownloadConfig(settings);
  if (cfg.tarballUrl) {
    return { url: cfg.tarballUrl, version: cfg.version || null, integrity: null };
  }

  const encodedName = encodeURIComponent(cfg.packageName).replace(/^%40/, '@');
  const meta = await fetchJson(`https://registry.npmmirror.com/${encodedName}`, settings);
  const version = cfg.version || (meta['dist-tags'] && meta['dist-tags'].latest);
  const dist = meta.versions && meta.versions[version] && meta.versions[version].dist;
  const url = dist && dist.tarball;
  const integrity = parseIntegrity(dist && dist.integrity) || normalizeShasum(dist && dist.shasum);

  if (!url) {
    const err = new Error('未找到 tarball');
    err.code = 'OPENCLAW_DOWNLOAD_NOT_FOUND';
    throw err;
  }

  return { url, version, integrity };
}

async function ensureOpenclawInstalled(onLog, options = {}) {
  const settings = options.settings || null;
  const depOptions = getDepOptions(settings);
  const onStep = typeof options.onStep === 'function' ? options.onStep : null;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const forceDownload = Boolean(options.forceDownload);
  const cliRoot = getUserOpenclawRoot();
  const versionFile = path.join(cliRoot, '.openclaw-version');
  const existingEntry = resolveOpenclawEntry(cliRoot);
  const installedVersion = fs.existsSync(versionFile)
    ? String(fs.readFileSync(versionFile, 'utf8')).trim()
    : null;

  let target;
  try {
    target = await resolveTarball(settings);
  } catch (err) {
    err.code = err.code || 'OPENCLAW_DOWNLOAD_FAILED';
    throw err;
  }

  if (!forceDownload && existingEntry && (!target.version || installedVersion === target.version)) {
    if (onStep) {
      onStep('download', 'skipped');
      onStep('extract', 'skipped');
    }
    await ensureDependencies(cliRoot, onLog, { ...depOptions, onStep, settings });
    if (onLog) onLog('已检测到本地 openclaw，跳过下载。');
    return cliRoot;
  }

  if (onStep) onStep('download', 'running');
  if (onLog) onLog('正在下载 openclaw…');

  const baseDir = path.join(app.getPath('userData'), 'openclaw');
  const cacheDir = path.join(baseDir, '.cache');
  ensureDir(cacheDir);

  const archivePath = path.join(cacheDir, 'openclaw.tgz');
  await downloadFile(target.url, archivePath, onLog, target.integrity, onProgress, settings);
  if (onStep) onStep('download', 'done');

  if (onStep) onStep('extract', 'running');
  if (onLog) onLog('正在解压 openclaw…');
  await fs.promises.rm(cliRoot, { recursive: true, force: true });
  ensureDir(cliRoot);

  try {
    await tar.x({ file: archivePath, cwd: cliRoot, strip: 1 });
  } catch (err) {
    err.code = 'OPENCLAW_EXTRACT_FAILED';
    throw err;
  }
  if (onStep) onStep('extract', 'done');

  await ensureDependencies(cliRoot, onLog, { ...depOptions, onStep });

  const entry = resolveOpenclawEntry(cliRoot);
  if (!entry) {
    const err = new Error('openclaw 包结构异常');
    err.code = 'OPENCLAW_INVALID_PACKAGE';
    throw err;
  }

  if (target.version) {
    fs.writeFileSync(versionFile, target.version, 'utf8');
  }

  if (onLog) onLog('openclaw 下载完成。');
  return cliRoot;
}

module.exports = {
  ensureOpenclawInstalled,
  getDownloadConfig
};
