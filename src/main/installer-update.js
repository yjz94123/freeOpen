const fs = require('fs');
const path = require('path');
const { app, dialog } = require('electron');
const { getResourcesRoot } = require('./openclaw');

const STATUS_CACHE_MS = 60_000;

let updaterInstance = null;
let updaterInitialized = false;
let activeFeedUrl = '';
let checkPromise = null;
let downloadPromise = null;
let cachedStatus = null;
let cachedStatusAt = 0;
let latestUpdateInfo = null;
let updateDownloaded = false;
let lastProgressPercent = 0;
let isActiveDownload = false;
let logFn = null;
let getWindowFn = null;
let progressFn = null;
let prepareQuitForUpdateFn = null;

function log(text) {
  if (typeof logFn === 'function') logFn(text);
}

function emitProgress(payload) {
  if (typeof progressFn === 'function') progressFn(payload || {});
}

function normalizeString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeUpdateSourceInput(value) {
  const text = normalizeString(value);
  if (!text) return '';
  if (/^[a-z]+:\/\//i.test(text)) return text;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(text)) return `https://${text}`;
  return text;
}

function toProviderBaseUrl(value) {
  const normalized = normalizeUpdateSourceInput(value);
  if (!normalized) return '';

  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    return '';
  }

  if (!/^https?:$/i.test(parsed.protocol)) return '';

  if (/\.json$/i.test(parsed.pathname)) {
    const dir = path.posix.dirname(parsed.pathname);
    parsed.pathname = dir === '.' ? '/' : dir;
  }
  if (!parsed.pathname.endsWith('/')) parsed.pathname = `${parsed.pathname}/`;
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

function parseVersion(version) {
  return String(version || '')
    .replace(/^v/i, '')
    .split('.')
    .map((part) => Number.parseInt(part, 10));
}

function semverLt(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  const maxLen = Math.max(left.length, right.length, 3);

  for (let i = 0; i < maxLen; i++) {
    const l = Number.isFinite(left[i]) ? left[i] : 0;
    const r = Number.isFinite(right[i]) ? right[i] : 0;
    if (l !== r) return l < r;
  }

  return false;
}

function getInstallerUpdateConfig(settings) {
  const envUrl = normalizeString(process.env.INSTALLER_UPDATE_URL);
  const settingUrl = normalizeString(settings && settings.installerUpdateUrl);
  const configPath = path.join(getResourcesRoot(), 'installer-update.json');

  let fileUrl = '';
  try {
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      fileUrl = normalizeString(
        (parsed && (parsed.providerUrl || parsed.manifestUrl)) || ''
      );
    }
  } catch {
    fileUrl = '';
  }

  const source = normalizeUpdateSourceInput(settingUrl || envUrl || fileUrl);
  return {
    source,
    feedUrl: toProviderBaseUrl(source)
  };
}

function getAutoUpdater() {
  if (!updaterInstance) {
    // Lazy require to keep node:test imports working in non-electron runtime.
    const { autoUpdater } = require('electron-updater');
    updaterInstance = autoUpdater;
  }
  return updaterInstance;
}

function attachUpdaterListeners() {
  if (updaterInitialized) return;
  const updater = getAutoUpdater();
  updaterInitialized = true;

  updater.on('checking-for-update', () => {
    log('安装器更新：检查中…');
  });

  updater.on('update-available', (info) => {
    const ver = normalizeString(info && info.version);
    const previousVersion = normalizeString(latestUpdateInfo && latestUpdateInfo.version);
    const keepDownloadedState = Boolean(
      updateDownloaded && (
        !ver ||
        (previousVersion && previousVersion === ver)
      )
    );
    latestUpdateInfo = info || latestUpdateInfo || null;
    if (keepDownloadedState) {
      lastProgressPercent = 100;
      emitProgress({
        downloading: false,
        downloaded: true,
        percent: 100
      });
    } else {
      updateDownloaded = false;
      lastProgressPercent = 0;
      emitProgress({
        downloading: false,
        downloaded: false,
        percent: 0
      });
    }
    log(ver ? `安装器更新：发现新版本 v${ver}` : '安装器更新：发现新版本');
  });

  updater.on('update-not-available', () => {
    if (!updateDownloaded) latestUpdateInfo = null;
    log('安装器更新：当前已是最新版本');
  });

  updater.on('download-progress', (progress) => {
    const pct = Math.max(0, Math.min(100, Math.floor(Number(progress && progress.percent) || 0)));
    emitProgress({
      downloading: true,
      downloaded: false,
      percent: pct,
      bytesPerSecond: Number(progress && progress.bytesPerSecond) || 0,
      transferred: Number(progress && progress.transferred) || 0,
      total: Number(progress && progress.total) || 0
    });
    if (pct >= lastProgressPercent + 10 || pct === 100) {
      lastProgressPercent = pct;
      log(`安装器更新下载中… ${pct}%`);
    }
  });

  updater.on('update-downloaded', (info) => {
    latestUpdateInfo = info || latestUpdateInfo;
    updateDownloaded = true;
    lastProgressPercent = 100;
    emitProgress({
      downloading: false,
      downloaded: true,
      percent: 100
    });
    const ver = normalizeString(info && info.version);
    log(ver ? `安装器更新下载完成：v${ver}` : '安装器更新下载完成');
  });

  updater.on('error', (err) => {
    if (isActiveDownload) {
      emitProgress({
        downloading: false,
        downloaded: updateDownloaded,
        percent: updateDownloaded ? 100 : lastProgressPercent,
        error: err.message
      });
    }
    log(`安装器更新错误：${err.message}`);
    isActiveDownload = false;
  });
}

function resetStatusCache() {
  cachedStatus = null;
  cachedStatusAt = 0;
}

function baseDisabledStatus(currentVersion, message) {
  return {
    enabled: false,
    currentVersion,
    latestVersion: null,
    hasUpdate: false,
    manifestUrl: '',
    downloadUrl: '',
    releaseNotes: '',
    message
  };
}

function toStatusFromUpdateInfo(currentVersion, cfg, info) {
  const latestVersion = normalizeString(info && info.version);
  const hasUpdate = Boolean(latestVersion && semverLt(currentVersion, latestVersion));

  return {
    enabled: true,
    currentVersion,
    latestVersion,
    hasUpdate,
    manifestUrl: cfg.source,
    downloadUrl: cfg.feedUrl,
    releaseNotes: normalizeString(info && info.releaseNotes),
    message: hasUpdate ? '' : '当前已是最新版本。'
  };
}

function ensureRuntimeReady(currentVersion) {
  if (!app || typeof app.getVersion !== 'function') {
    return baseDisabledStatus(currentVersion, '当前运行环境不支持安装器更新。');
  }
  if (!app.isPackaged) {
    return baseDisabledStatus(currentVersion, '仅打包版本支持安装器自更新。');
  }
  return null;
}

function configureFeedUrl(feedUrl) {
  const updater = getAutoUpdater();
  if (activeFeedUrl === feedUrl) return;
  updater.setFeedURL({ provider: 'generic', url: feedUrl });
  activeFeedUrl = feedUrl;
  latestUpdateInfo = null;
  updateDownloaded = false;
  lastProgressPercent = 0;
  resetStatusCache();
}

async function doCheckForUpdates(settings, currentVersion) {
  const disabled = ensureRuntimeReady(currentVersion);
  if (disabled) return disabled;

  const cfg = getInstallerUpdateConfig(settings);
  if (!cfg.feedUrl) {
    return baseDisabledStatus(currentVersion, '未配置安装器更新地址。');
  }

  attachUpdaterListeners();
  const updater = getAutoUpdater();
  updater.autoDownload = false;
  updater.allowPrerelease = process.env.NODE_ENV === 'development';

  configureFeedUrl(cfg.feedUrl);

  try {
    const result = await updater.checkForUpdates();
    const info = (result && result.updateInfo) || latestUpdateInfo || null;
    const status = toStatusFromUpdateInfo(currentVersion, cfg, info);
    cachedStatus = status;
    cachedStatusAt = Date.now();
    return status;
  } catch (err) {
    return {
      enabled: true,
      currentVersion,
      latestVersion: null,
      hasUpdate: false,
      manifestUrl: cfg.source,
      downloadUrl: cfg.feedUrl,
      releaseNotes: '',
      message: `检查安装器更新失败：${err.message}`
    };
  }
}

async function checkForUpdates(settings, currentVersion, force = false) {
  if (!force && cachedStatus && Date.now() - cachedStatusAt < STATUS_CACHE_MS) {
    return cachedStatus;
  }

  if (!checkPromise) {
    checkPromise = doCheckForUpdates(settings, currentVersion)
      .finally(() => {
        checkPromise = null;
      });
  }
  return checkPromise;
}

async function getInstallerUpdateStatus(settings, currentVersion) {
  return checkForUpdates(settings, currentVersion, false);
}

async function promptInstallIfNeeded() {
  if (!updateDownloaded) return { restartNow: false };

  const mainWindow = typeof getWindowFn === 'function' ? getWindowFn() : null;
  const result = await dialog.showMessageBox(mainWindow || null, {
    type: 'info',
    title: '安装更新',
    message: '安装器更新已下载完成',
    detail: '现在重启以完成安装，或稍后手动重启。',
    buttons: ['立即重启', '稍后重启'],
    defaultId: 0,
    cancelId: 1
  });

  if (result.response === 0) {
    if (typeof prepareQuitForUpdateFn === 'function') {
      try {
        prepareQuitForUpdateFn();
      } catch {}
    }
    // Use silent install so update restart does not re-enter interactive installer flow.
    getAutoUpdater().quitAndInstall(true, true);
    // On Mac, MacUpdater.quitAndInstall() delegates to Squirrel.Mac which may not quit the app.
    // Wait 15s for Squirrel to finish replacing the bundle, then force quit as fallback.
    if (process.platform === 'darwin') {
      setTimeout(() => {
        log('安装器重启超时，正在强制退出…');
        if (typeof prepareQuitForUpdateFn === 'function') {
          try {
            prepareQuitForUpdateFn();
          } catch {}
        }
        app.quit();
      }, 15000);
    }
    return { restartNow: true };
  }

  return { restartNow: false };
}

async function downloadAndOpenInstallerUpdate(settings) {
  const currentVersion = app.getVersion();
  let status = null;
  if (!updateDownloaded) {
    status = await checkForUpdates(settings, currentVersion, true);
    if (!status.enabled) {
      return { ok: false, message: status.message || '安装器更新不可用。' };
    }
    if (!status.hasUpdate) {
      return { ok: false, message: status.message || '当前没有可用的安装器更新。' };
    }
  } else {
    const disabled = ensureRuntimeReady(currentVersion);
    if (disabled) {
      return { ok: false, message: disabled.message || '安装器更新不可用。' };
    }
  }

  const updater = getAutoUpdater();
  const targetVersion = normalizeString(
    (latestUpdateInfo && latestUpdateInfo.version) || (status && status.latestVersion)
  );

  try {
    if (!updateDownloaded) {
      emitProgress({
        downloading: true,
        downloaded: false,
        percent: 0
      });
      if (!downloadPromise) {
        isActiveDownload = true;
        downloadPromise = updater.downloadUpdate().finally(() => {
          isActiveDownload = false;
          downloadPromise = null;
        });
      }
      await downloadPromise;
    }

    const installState = await promptInstallIfNeeded();
    return {
      ok: true,
      latestVersion: targetVersion,
      downloaded: updateDownloaded,
      restartNow: installState.restartNow
    };
  } catch (err) {
    return { ok: false, message: `安装器更新失败：${err.message}` };
  }
}

function initializeInstallerUpdater(options = {}) {
  logFn = typeof options.log === 'function' ? options.log : logFn;
  getWindowFn = typeof options.getWindow === 'function' ? options.getWindow : getWindowFn;
  progressFn = typeof options.onProgress === 'function' ? options.onProgress : progressFn;
  prepareQuitForUpdateFn = typeof options.onBeforeQuitForInstall === 'function'
    ? options.onBeforeQuitForInstall
    : prepareQuitForUpdateFn;
  try {
    attachUpdaterListeners();
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

module.exports = {
  normalizeUpdateSourceInput,
  toProviderBaseUrl,
  getInstallerUpdateConfig,
  getInstallerUpdateStatus,
  downloadAndOpenInstallerUpdate,
  initializeInstallerUpdater,
  semverLt
};
