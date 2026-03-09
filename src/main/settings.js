const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const SETTINGS_FILE = 'installer-settings.json';

const DEFAULTS = Object.freeze({
  downloadUrl: '',
  version: '',
  packageName: 'openclaw',
  installerUpdateUrl: '',
  pluginRegistryUrl: '',
  startCommand: '',
  gatewayHost: '127.0.0.1',
  gatewayPort: 18789,
  allowUnconfiguredGateway: false,
  skipDepInstall: false,
  forceDepInstall: false,
  showRawErrors: false,
  // 网络代理
  httpProxy: '',
  httpsProxy: '',
  // 系统集成
  autoStart: false,
  minimizeToTray: true
});

function getSettingsPath() {
  return path.join(app.getPath('userData'), SETTINGS_FILE);
}

function normalizeString(value) {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizeSettings(input) {
  const base = input && typeof input === 'object' ? input : {};
  const downloadUrl = normalizeString(base.downloadUrl);
  const version = normalizeString(base.version);
  const packageName = normalizeString(base.packageName) || DEFAULTS.packageName;
  const installerUpdateUrl = normalizeString(base.installerUpdateUrl);
  const pluginRegistryUrl = normalizeString(base.pluginRegistryUrl);
  const startCommand = normalizeString(base.startCommand);
  const gatewayHost = normalizeString(base.gatewayHost) || DEFAULTS.gatewayHost;
  const portValue = typeof base.gatewayPort === 'string' ? base.gatewayPort.trim() : base.gatewayPort;
  const portNumber = Number(portValue);
  const gatewayPort = Number.isFinite(portNumber) && portNumber > 0
    ? portNumber
    : DEFAULTS.gatewayPort;
  const allowUnconfiguredGateway = Boolean(base.allowUnconfiguredGateway);

  return {
    downloadUrl,
    version,
    packageName,
    installerUpdateUrl,
    pluginRegistryUrl,
    startCommand,
    gatewayHost,
    gatewayPort,
    allowUnconfiguredGateway,
    skipDepInstall: Boolean(base.skipDepInstall),
    forceDepInstall: Boolean(base.forceDepInstall),
    showRawErrors: Boolean(base.showRawErrors),
    httpProxy: normalizeString(base.httpProxy),
    httpsProxy: normalizeString(base.httpsProxy),
    autoStart: Boolean(base.autoStart),
    minimizeToTray: base.minimizeToTray !== false
  };
}

function loadSettings() {
  const settingsPath = getSettingsPath();
  try {
    const raw = fs.readFileSync(settingsPath, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...DEFAULTS, ...normalizeSettings(parsed) };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(next) {
  const settingsPath = getSettingsPath();
  const normalized = { ...DEFAULTS, ...normalizeSettings(next) };
  fs.writeFileSync(settingsPath, JSON.stringify(normalized, null, 2));
  return normalized;
}

module.exports = {
  loadSettings,
  saveSettings
};
