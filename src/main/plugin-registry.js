const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const tar = require('tar');
const { app } = require('electron');
const { validateManifest } = require('./plugin-validator');
const { getResourcesRoot } = require('./openclaw');
const { semverLt } = require('./installer-update');
const { getRequestOptions } = require('./network-proxy');

const REQUEST_TIMEOUT_MS = 20000;
const MAX_REDIRECTS = 5;

function normalizeString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function getRequestModule(url) {
  return String(url).startsWith('http://') ? http : https;
}

function toAbsoluteUrl(baseUrl, location) {
  try {
    return new URL(location, baseUrl).toString();
  } catch {
    return location;
  }
}

function normalizeIntegrity(integrity) {
  if (!integrity) return null;

  if (typeof integrity === 'object') {
    const algo = normalizeString(integrity.algo).toLowerCase();
    const encoding = normalizeString(integrity.encoding).toLowerCase();
    const value = normalizeString(integrity.value);
    if (!algo || !encoding || !value) return null;
    return { algo, encoding, value };
  }

  const text = normalizeString(integrity);
  if (!text) return null;

  // Keep backward compatibility for legacy sha256 hex input.
  if (/^[a-f0-9]{64}$/i.test(text)) {
    return { algo: 'sha256', encoding: 'hex', value: text.toLowerCase() };
  }

  // npm "dist.integrity" format, e.g. "sha512-<base64>"
  const first = text.split(/\s+/)[0];
  const match = /^([a-z0-9]+)-([A-Za-z0-9+/=]+)$/i.exec(first);
  if (!match) return null;
  return { algo: match[1].toLowerCase(), encoding: 'base64', value: match[2] };
}

function normalizeShasum(shasum) {
  const text = normalizeString(shasum).toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(text)) return null;
  return { algo: 'sha1', encoding: 'hex', value: text };
}

function requestJson(url, settings, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const client = getRequestModule(url);
    const req = client.get(url, getRequestOptions(url, settings), (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        if (redirectCount >= MAX_REDIRECTS) {
          return reject(new Error('Too many redirects'));
        }
        const nextUrl = toAbsoluteUrl(url, res.headers.location);
        res.resume();
        return resolve(requestJson(nextUrl, settings, redirectCount + 1));
      }

      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }

      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(err);
        }
      });
    });

    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      req.destroy(new Error('Request timeout'));
    });
    req.on('error', reject);
  });
}

function getPluginRegistryConfig(settings) {
  const settingUrl = normalizeString(settings && settings.pluginRegistryUrl);
  const envUrl = normalizeString(process.env.PLUGIN_REGISTRY_URL);
  const localPath = path.join(getResourcesRoot(), 'plugin-registry.json');

  return {
    registryUrl: settingUrl || envUrl,
    localRegistryPath: localPath
  };
}

function readLocalRegistry(localRegistryPath) {
  try {
    if (!fs.existsSync(localRegistryPath)) return null;
    return JSON.parse(fs.readFileSync(localRegistryPath, 'utf8'));
  } catch {
    return null;
  }
}

async function loadPluginRegistry(settings) {
  const cfg = getPluginRegistryConfig(settings);
  if (cfg.registryUrl) {
    const remote = await requestJson(cfg.registryUrl, settings);
    return {
      source: cfg.registryUrl,
      registry: remote
    };
  }

  const local = readLocalRegistry(cfg.localRegistryPath);
  if (local) {
    return {
      source: cfg.localRegistryPath,
      registry: local
    };
  }

  return {
    source: '',
    registry: { plugins: [] }
  };
}

async function loadRemotePluginCatalog(settings, localPlugins = []) {
  const { source, registry } = await loadPluginRegistry(settings);
  const registryPlugins = Array.isArray(registry && registry.plugins) ? registry.plugins : [];
  const installedById = new Map((Array.isArray(localPlugins) ? localPlugins : []).map((plugin) => [plugin.id, plugin]));
  const remotePlugins = [];

  for (const item of registryPlugins) {
    if (!item || typeof item !== 'object') continue;
    const manifestUrl = normalizeString(item.manifestUrl);
    if (!manifestUrl) continue;

    try {
      const rawManifest = await requestJson(manifestUrl, settings);
      const manifest = validateManifest(rawManifest);
      const local = installedById.get(manifest.id) || null;
      const bundled = local && local.source === 'bundled';
      const hasUpdate = local
        ? semverLt(local.version, manifest.version)
        : false;

      remotePlugins.push({
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        manifestUrl,
        packageUrl: manifest.update.packageUrl || normalizeString(item.packageUrl),
        sha256: manifest.update.sha256 || normalizeString(item.sha256).toLowerCase(),
        installed: Boolean(local),
        installedVersion: local ? local.version : '',
        bundled,
        hasUpdate: bundled ? false : hasUpdate,
        installable: !bundled && Boolean(manifest.update.packageUrl || normalizeString(item.packageUrl)),
        source
      });
    } catch (err) {
      remotePlugins.push({
        id: normalizeString(item.id) || 'unknown',
        name: normalizeString(item.name) || normalizeString(item.id) || 'unknown',
        version: '',
        manifestUrl,
        packageUrl: '',
        sha256: '',
        installed: false,
        installedVersion: '',
        bundled: false,
        hasUpdate: false,
        installable: false,
        source,
        error: err.message
      });
    }
  }

  return {
    source,
    plugins: remotePlugins
  };
}

function downloadFile(url, dest, integrity = '', settings, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const client = getRequestModule(url);
    const tmpPath = `${dest}.part`;
    const normalizedIntegrity = normalizeIntegrity(integrity);
    const hash = normalizedIntegrity ? crypto.createHash(normalizedIntegrity.algo) : null;
    const file = fs.createWriteStream(tmpPath);
    let finished = false;

    const cleanup = (err) => {
      if (finished) return;
      finished = true;
      file.destroy();
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch {}
      reject(err);
    };

    const req = client.get(url, getRequestOptions(url, settings), (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        if (redirectCount >= MAX_REDIRECTS) {
          res.resume();
          cleanup(new Error('Too many redirects'));
          return;
        }
        const nextUrl = toAbsoluteUrl(url, res.headers.location);
        res.resume();
        file.close(() => {
          try {
            fs.rmSync(tmpPath, { force: true });
          } catch {}
          downloadFile(nextUrl, dest, normalizedIntegrity || integrity, settings, redirectCount + 1).then(resolve).catch(reject);
        });
        return;
      }

      if (res.statusCode !== 200) {
        res.resume();
        cleanup(new Error(`HTTP ${res.statusCode}`));
        return;
      }

      res.on('data', (chunk) => {
        if (hash) hash.update(chunk);
      });
      res.on('error', cleanup);
      file.on('error', cleanup);
      file.on('finish', () => {
        file.close(() => {
          if (finished) return;
          finished = true;
          try {
            if (hash) {
              const digest = hash.digest(normalizedIntegrity.encoding);
              const expected = normalizedIntegrity.encoding === 'hex'
                ? normalizedIntegrity.value.toLowerCase()
                : normalizedIntegrity.value;
              if (digest !== expected) {
                throw new Error('Plugin package checksum mismatch');
              }
            }
            fs.renameSync(tmpPath, dest);
            resolve(dest);
          } catch (err) {
            try {
              fs.rmSync(tmpPath, { force: true });
            } catch {}
            reject(err);
          }
        });
      });

      res.pipe(file);
    });

    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      req.destroy(new Error('Request timeout'));
    });
    req.on('error', cleanup);
  });
}

async function installRemotePlugin(pluginId, settings, localPlugins = [], installedPluginsDir = '') {
  const catalog = await loadRemotePluginCatalog(settings, localPlugins);
  const target = catalog.plugins.find((plugin) => plugin.id === pluginId);
  if (!target) {
    throw new Error('未找到目标插件。');
  }
  if (target.bundled) {
    throw new Error('内置插件不能通过远程注册表覆盖。');
  }
  if (!target.installable || !target.packageUrl) {
    throw new Error(target.error || '插件没有可用安装包。');
  }

  const pluginsDir = installedPluginsDir || path.join(app.getPath('userData'), 'plugins');
  fs.mkdirSync(pluginsDir, { recursive: true });
  const pluginDir = path.join(pluginsDir, pluginId);
  const tmpDir = path.join(pluginsDir, `${pluginId}.tmp`);
  const cacheDir = path.join(app.getPath('userData'), 'plugin-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const archivePath = path.join(cacheDir, `${pluginId}-${target.version || 'latest'}.tgz`);

  await downloadFile(target.packageUrl, archivePath, target.sha256, settings);
  await fs.promises.rm(tmpDir, { recursive: true, force: true });
  await fs.promises.mkdir(tmpDir, { recursive: true });
  await tar.x({ file: archivePath, cwd: tmpDir, strip: 1 });

  const manifestPath = path.join(tmpDir, 'plugin.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('插件包缺少 plugin.json。');
  }
  validateManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));

  await fs.promises.rm(pluginDir, { recursive: true, force: true });
  await fs.promises.rename(tmpDir, pluginDir);

  return {
    ok: true,
    pluginId,
    version: target.version
  };
}

// ── 社区插件（npm 注册表）安装 ────────────────────────────────────────────
async function installCommunityPlugin(npmPackage, pluginsDir, settings) {
  const encoded = encodeURIComponent(npmPackage);
  const registries = [
    `https://registry.npmmirror.com/${encoded}/latest`,
    `https://registry.npmjs.org/${encoded}/latest`,
  ];
  let meta = null;
  for (const metaUrl of registries) {
    try {
      meta = await requestJson(metaUrl, settings);
      if (meta && meta.dist && meta.dist.tarball) break;
    } catch (err) {
      if (err && err.message && err.message.includes('HTTP 404')) continue;
      throw err;
    }
  }

  if (!meta || !meta.dist || !meta.dist.tarball) {
    throw new Error(`npm 注册表中找不到包 "${npmPackage}"。`);
  }

  const version = meta.version || 'latest';
  const tarballUrl = meta.dist.tarball;
  const integrity = normalizeIntegrity(meta.dist.integrity) || normalizeShasum(meta.dist.shasum);
  const pluginId = npmPackage.startsWith('@') ? npmPackage.slice(1).replace('/', '__') : npmPackage;

  fs.mkdirSync(pluginsDir, { recursive: true });
  const cacheDir = path.join(app.getPath('userData'), 'plugin-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const archivePath = path.join(cacheDir, `${pluginId}-${version}.tgz`);
  const tmpDir = path.join(pluginsDir, `${pluginId}.tmp`);
  const destDir = path.join(pluginsDir, pluginId);

  if (!integrity) {
    throw new Error(`npm 包 "${npmPackage}" 缺少 integrity/shasum，拒绝安装。`);
  }
  await downloadFile(tarballUrl, archivePath, integrity, settings);
  await fs.promises.rm(tmpDir, { recursive: true, force: true });
  await fs.promises.mkdir(tmpDir, { recursive: true });
  await tar.x({ file: archivePath, cwd: tmpDir, strip: 1 });

  // Accept both plugin.json (freeOpen) and openclaw.plugin.json (openclaw)
  const hasManifest =
    fs.existsSync(path.join(tmpDir, 'plugin.json')) ||
    fs.existsSync(path.join(tmpDir, 'openclaw.plugin.json'));
  if (!hasManifest) {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
    throw new Error('插件包中未找到 plugin.json 或 openclaw.plugin.json。');
  }

  await fs.promises.rm(destDir, { recursive: true, force: true });
  await fs.promises.rename(tmpDir, destDir);
  return { ok: true, pluginId, version };
}

module.exports = {
  getPluginRegistryConfig,
  loadPluginRegistry,
  loadRemotePluginCatalog,
  installRemotePlugin,
  installCommunityPlugin,
  requestJson
};
