const { app, BrowserWindow, ipcMain, dialog, shell, Tray, nativeImage, Menu, clipboard } = require('electron');
const net = require('net');
const http = require('http');
const https = require('https');
const path = require('path');
const fs = require('fs');
const tar = require('tar');
const { spawn } = require('child_process');
const { spawnBundledNode, getBundledNodePath } = require('./node-runtime');
const { getOpenclawEntry, resolveOpenclawEntry, getUserOpenclawRoot, getResourceOpenclawRoot, resolveSystemOpenclawEntry, getSystemOpenclawBin } = require('./openclaw');
const { ensureOpenclawInstalled, getDownloadConfig } = require('./openclaw-download');
const {
  getInstallerUpdateStatus,
  downloadAndOpenInstallerUpdate,
  initializeInstallerUpdater,
  semverLt
} = require('./installer-update');
const { PluginManager } = require('./plugin-manager');
const { loadRemotePluginCatalog, installRemotePlugin, installCommunityPlugin } = require('./plugin-registry');
const { extractCommands, buildRepairCommand } = require('./command-resolution');
const {
  parseCommandLine,
  parseConfigGetValue,
  toCommandText,
  detectCliSource,
  formatCliSource,
  resolveStartPlan,
  statusMissingConfig,
  statusSuggestsRepair
} = require('./control-inspect-utils');
const { toHumanError, isXcodeError } = require('./error-map');
const { isSensitiveKey, maskValue } = require('./redaction');
const { getRequestOptions, getProxyUrl } = require('./network-proxy');
const { loadSettings, saveSettings } = require('./settings');
const { installShim, ensureMacPathConfig } = require('./shim');
const {
  resolveSkillDirName,
  parseGithubSkillUrl,
  listCatalogSkills,
  isSkillInstalled: _isSkillInstalled,
  enrichSkillMarket: _enrichSkillMarket,
} = require('./skill-utils');

let mainWindow;
let tray = null;
let running = false;
let activeInputChild = null;
let activeInputAction = null;
let logFilePath = null;
let pluginManager = null;
// Gateway 生命周期跟踪
let gatewayChild = null;
let gatewayUrl = null;
let minimizeToTray = true;
let quittingForInstallerUpdate = false;
let controlInspectInFlight = null;

// ── Gateway PID 文件（独立模式：安装器退出后 gateway 继续运行） ─────────────
function getGatewayPidPath() {
  return path.join(app.getPath('userData'), 'gateway.pid');
}
function writeGatewayPid(pid) {
  try { fs.writeFileSync(getGatewayPidPath(), String(pid), 'utf8'); } catch {}
}
function readGatewayPid() {
  try { return parseInt(fs.readFileSync(getGatewayPidPath(), 'utf8').trim(), 10) || null; } catch { return null; }
}
function clearGatewayPid() {
  try { fs.unlinkSync(getGatewayPidPath()); } catch {}
}
function isGatewayPidAlive() {
  const pid = readGatewayPid();
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function canManageAutostart() {
  // macOS dev binaries launched from node_modules/electron are often rejected by Login Items.
  return app.isPackaged;
}

function markQuitForInstallerUpdate() {
  quittingForInstallerUpdate = true;
  app.isQuitting = true;
}

const ACTION_LABELS = {
  install: '安装',
  update: '更新',
  start: '启动',
  uninstall: '卸载',
  repair: '修复',
  reinstall: '重新安装'
};

const DEFAULT_GATEWAY_HOST = '127.0.0.1';
const DEFAULT_GATEWAY_PORT = 18789;
const AI_PROVIDER_LABELS = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google Gemini',
  deepseek: 'DeepSeek',
  groq: 'Groq',
  mistral: 'Mistral',
  xai: 'xAI',
  together: 'Together',
  openrouter: 'OpenRouter',
  nvidia: 'NVIDIA',
  huggingface: 'Hugging Face',
  cerebras: 'Cerebras',
  azure: 'Azure OpenAI',
  moonshot: 'Moonshot',
  minimax: 'MiniMax',
  qwen: 'Qwen',
  volcengine: 'Volcengine',
  qianfan: 'Qianfan',
  ollama: 'Ollama',
  vllm: 'vLLM',
  litellm: 'LiteLLM'
};
const AI_PROVIDER_IDS = Object.keys(AI_PROVIDER_LABELS);
const AI_NO_KEY_PROVIDER_IDS = new Set(['ollama', 'vllm', 'litellm']);
const CONTROL_INSPECT_TIMEOUT_MS = {
  version: 1500,
  help: 2200,
  subHelp: 1800,
  gatewayStatus: 1800,
  configJson: 1800,
  configValue: 1200
};

const ACTION_STEPS = {
  install: [
    { id: 'download', label: '下载 openclaw', weight: 45 },
    { id: 'extract', label: '解压 openclaw', weight: 10 },
    { id: 'deps', label: '安装 openclaw 依赖', weight: 15 },
    { id: 'install', label: '执行 openclaw 安装', weight: 30 }
  ],
  update: [
    { id: 'download', label: '下载 openclaw', weight: 45 },
    { id: 'extract', label: '解压 openclaw', weight: 10 },
    { id: 'deps', label: '安装 openclaw 依赖', weight: 15 },
    { id: 'install', label: '执行 openclaw 更新', weight: 30 }
  ],
  start: [
    { id: 'check', label: '检查安装', weight: 20 },
    { id: 'setup', label: '初始化配置', weight: 30 },
    { id: 'start', label: '启动 OpenClaw', weight: 50 }
  ],
  repair: [
    { id: 'download', label: '下载 openclaw', weight: 40 },
    { id: 'extract', label: '解压 openclaw', weight: 10 },
    { id: 'deps', label: '安装 openclaw 依赖', weight: 20 },
    { id: 'repair', label: '执行 openclaw 修复', weight: 30 }
  ],
  reinstall: [
    { id: 'cleanup', label: '清理旧版本', weight: 5 },
    { id: 'download', label: '下载 openclaw', weight: 40 },
    { id: 'extract', label: '解压 openclaw', weight: 10 },
    { id: 'deps', label: '安装 openclaw 依赖', weight: 15 },
    { id: 'install', label: '执行重新安装', weight: 30 }
  ],
  uninstall: [
    { id: 'uninstall', label: '执行卸载', weight: 70 },
    { id: 'cleanup', label: '清理本地缓存', weight: 30 }
  ]
};

// ── 系统托盘图标（16×16 BGRA 白色六边形） ──────────────────────────────────
function createTrayIcon() {
  try {
    const size = 16;
    const buf = Buffer.alloc(size * size * 4, 0);
    const cx = 8;
    const cy = 8;
    const r = 6.5;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        // anti-aliased circle
        const alpha = dist < r - 0.5 ? 255 : dist < r + 0.5 ? Math.round((r + 0.5 - dist) * 255) : 0;
        if (alpha > 0) {
          const i = (y * size + x) * 4;
          buf[i]     = 255; // B
          buf[i + 1] = 255; // G
          buf[i + 2] = 255; // R
          buf[i + 3] = alpha; // A
        }
      }
    }
    const img = nativeImage.createFromBitmap(buf, { width: size, height: size, scaleFactor: 1 });
    img.setTemplateImage(true); // macOS: adapts to dark/light menu bar
    return img;
  } catch {
    return nativeImage.createEmpty();
  }
}

function createTray() {
  try {
    const icon = createTrayIcon();
    tray = new Tray(icon);
    tray.setToolTip('OpenClaw Installer');
    rebuildTrayMenu();
    tray.on('click', () => {
      if (mainWindow) {
        mainWindow.isVisible() ? mainWindow.focus() : mainWindow.show();
      }
    });
  } catch (err) {
    console.error('Tray creation failed:', err.message);
  }
}

function rebuildTrayMenu(isGatewayRunning = false) {
  if (!tray) return;
  const template = [
    {
      label: '显示主窗口',
      click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } }
    },
    { type: 'separator' },
    {
      label: isGatewayRunning ? '● Gateway 运行中' : '○ Gateway 未运行',
      enabled: false
    }
  ];
  if (isGatewayRunning && gatewayUrl) {
    template.push({
      label: '在浏览器中打开 Gateway',
      click: () => shell.openExternal(gatewayUrl)
    });
    template.push({
      label: '停止 Gateway',
      click: () => stopGateway()
    });
  }
  template.push({ type: 'separator' });
  template.push({ label: '退出', click: () => { tray = null; app.quit(); } });
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  try {
    const logsDir = app.getPath('logs');
    fs.mkdirSync(logsDir, { recursive: true });
    logFilePath = path.join(logsDir, 'installer.log');
    fs.appendFileSync(logFilePath, `\n=== 会话开始 ${new Date().toLocaleString()} ===\n`);
  } catch {}

  const settings = loadSettings();
  minimizeToTray = settings.minimizeToTray !== false;

  mainWindow = new BrowserWindow({
    width: 860,
    height: 700,
    minWidth: 700,
    minHeight: 560,
    resizable: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.removeMenu();
  const rendererDevUrl = process.env.ELECTRON_RENDERER_URL;
  if (rendererDevUrl) {
    mainWindow.loadURL(rendererDevUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../build/renderer/index.html'));
  }

  // 关闭窗口时最小化到托盘（而非退出）
  mainWindow.on('close', (e) => {
    if (minimizeToTray && tray && !app.isQuitting && !quittingForInstallerUpdate) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function getBundledPluginsDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'plugins', 'bundled')
    : path.join(__dirname, '../../plugins/bundled');
}

function getInstalledPluginsDir() {
  return path.join(app.getPath('userData'), 'plugins');
}

function getPluginStateDir() {
  return path.join(app.getPath('userData'), 'plugin-state');
}

function ensurePluginManager() {
  if (!pluginManager) {
    pluginManager = new PluginManager({
      pluginDirs: [
        { path: getBundledPluginsDir(), source: 'bundled' },
        { path: getInstalledPluginsDir(), source: 'installed' }
      ],
      stateDir: getPluginStateDir()
    });
  }
  pluginManager.refresh();
  return pluginManager;
}

app.whenReady().then(() => {
  ensurePluginManager();
  createWindow();
  createTray();
  initializeInstallerUpdater({
    log: sendLog,
    getWindow: () => mainWindow,
    onProgress: sendInstallerUpdateProgress,
    onBeforeQuitForInstall: markQuitForInstallerUpdate
  });
  // 首次启动上报 App 安装事件
  const authState = readAuthState();
  if (!authState.appInstallReported) {
    authState.appInstallReported = true;
    writeAuthState(authState);
    reportInstallEvent('app');
  }
  // 同步开机自启状态
  try {
    const s = loadSettings();
    if (canManageAutostart()) {
      app.setLoginItemSettings({ openAtLogin: Boolean(s.autoStart) });
    }
  } catch {}
});

function sendLog(msg) {
  if (!mainWindow) return;
  const text = String(msg || '').trim();
  if (!text) return;
  mainWindow.webContents.send('install:log', text);
  if (logFilePath) {
    try { fs.appendFileSync(logFilePath, text + '\n'); } catch {}
  }
}

function setActiveInput(child, action) {
  activeInputChild = child || null;
  activeInputAction = child ? action : null;
}

function logMultiline(prefix, text, maxLines = 6) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return;
  const limited = lines.slice(0, maxLines);
  for (const line of limited) {
    sendLog(`${prefix}${line}`);
  }
  if (lines.length > maxLines) {
    sendLog(`${prefix}…（剩余 ${lines.length - maxLines} 行已省略）`);
  }
}

function sendState(payload) {
  if (!mainWindow) return;
  mainWindow.webContents.send('install:state', payload);
}

function sendStep(payload) {
  if (!mainWindow) return;
  mainWindow.webContents.send('install:step', payload);
}

function sendProgress(payload) {
  if (!mainWindow) return;
  mainWindow.webContents.send('install:progress', payload);
}

function sendInstallerUpdateProgress(payload) {
  if (!mainWindow) return;
  mainWindow.webContents.send('installer:update-progress', payload || {});
}

function sanitizeOutput(text, showRawErrors) {
  const lines = String(text || '').split(/\r?\n/);
  const safeLines = [];
  let injectedError = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^\s*at\s+/.test(line)) continue;
    if (/^(node:|internal\/|node_modules\/)/i.test(trimmed)) continue;
    if (/error|exception|unhandled|ERR_/i.test(trimmed)) {
      if (showRawErrors) {
        safeLines.push(trimmed);
      } else if (!injectedError) {
        safeLines.push('操作失败：发生错误，请重试。');
        injectedError = true;
      }
      continue;
    }
    safeLines.push(trimmed);
  }

  return safeLines;
}

function runAndCapture(entry, args, env, options = {}) {
  return new Promise((resolve) => {
    let output = '';
    let resolved = false;
    const timeoutMs = Number(options && options.timeoutMs) || 0;
    let timeoutTimer = null;

    const finish = (result) => {
      if (resolved) return;
      resolved = true;
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      resolve(result);
    };

    let child;
    try {
      child = spawnOpenclaw(entry, args, { env });
    } catch (err) {
      finish({ code: -1, output: '', error: err });
      return;
    }

    child.stdout.on('data', (buf) => {
      if (output.length >= 8192) return;
      output += buf.toString();
    });

    child.stderr.on('data', (buf) => {
      if (output.length >= 8192) return;
      output += buf.toString();
    });

    if (timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch {}
        finish({
          code: -2,
          output,
          timedOut: true,
          error: new Error(`openclaw 命令超时（>${timeoutMs}ms）`)
        });
      }, timeoutMs);
    }

    child.on('error', (err) => finish({ code: -1, output, error: err }));
    child.on('close', (code) => finish({ code, output }));
  });
}

async function getAvailableCommands(entry, env) {
  const help = await runAndCapture(entry, ['--help'], env);
  return extractCommands(help.output);
}

async function resolveInstallCommand(entry, env, context = {}) {
  const helpText = typeof context.helpText === 'string'
    ? context.helpText
    : String((await runAndCapture(entry, ['--help'], env, { timeoutMs: CONTROL_INSPECT_TIMEOUT_MS.help })).output || '');
  const commands = context.commands && typeof context.commands.has === 'function'
    ? context.commands
    : extractCommands(helpText);
  const hasOnboard = commands.has('onboard') || /\bonboard\b/i.test(helpText);
  const hasInstall = commands.has('install') || /\binstall\b/i.test(helpText);

  if (hasOnboard) {
    const onboardHelpText = typeof context.onboardHelpText === 'string'
      ? context.onboardHelpText
      : String((await runAndCapture(entry, ['onboard', '--help'], env, { timeoutMs: CONTROL_INSPECT_TIMEOUT_MS.subHelp })).output || '');
    const supportsDaemon = /--install-daemon\b/i.test(onboardHelpText);
    return {
      args: supportsDaemon ? ['onboard', '--install-daemon'] : ['onboard'],
      label: supportsDaemon ? 'onboard --install-daemon' : 'onboard'
    };
  }

  if (hasInstall) {
    return { args: ['install'], label: 'install' };
  }

  return { args: ['install'], label: 'install', unknown: true };
}

async function resolveActionCommand(entry, env, action, context = {}) {
  const helpText = typeof context.helpText === 'string'
    ? context.helpText
    : String((await runAndCapture(entry, ['--help'], env, { timeoutMs: CONTROL_INSPECT_TIMEOUT_MS.help })).output || '');
  const commands = context.commands && typeof context.commands.has === 'function'
    ? context.commands
    : extractCommands(helpText);
  const has = (name) => (commands.size > 0 ? commands.has(name) : new RegExp(`\\b${name}\\b`, 'i').test(helpText));

  if (action === 'start') {
    if (has('start')) return { args: ['start'], label: 'start' };
    if (has('run')) return { args: ['run'], label: 'run' };
    if (has('launch')) return { args: ['launch'], label: 'launch' };
    if (has('up')) return { args: ['up'], label: 'up' };
    return { args: [], label: 'start', unknown: true, commands: Array.from(commands) };
  }

  if (action === 'uninstall') {
    if (has('uninstall')) return { args: ['uninstall'], label: 'uninstall' };
    if (has('remove')) return { args: ['remove'], label: 'remove' };
    return { args: [], label: 'uninstall', unknown: true, commands: Array.from(commands) };
  }

  if (action === 'repair') {
    const doctorHelpText = has('doctor')
      ? (
        typeof context.doctorHelpText === 'string'
          ? context.doctorHelpText
          : String((await runAndCapture(entry, ['doctor', '--help'], env, { timeoutMs: CONTROL_INSPECT_TIMEOUT_MS.subHelp })).output || '')
      )
      : '';
    return buildRepairCommand(commands, helpText, doctorHelpText);
  }

  return { args: [], label: action, unknown: true, commands: Array.from(commands) };
}

function createStepTracker(steps) {
  const stepMap = new Map();
  const statusMap = new Map();
  const progressMap = new Map();
  let lastLabel = '';

  for (const step of steps) {
    stepMap.set(step.id, step);
    statusMap.set(step.id, 'pending');
    progressMap.set(step.id, 0);
  }

  const totalWeight = steps.reduce((sum, step) => sum + step.weight, 0) || 100;

  function computeOverall() {
    const weighted = steps.reduce((sum, step) => {
      const pct = progressMap.get(step.id) || 0;
      return sum + (step.weight * pct) / 100;
    }, 0);
    return Math.max(0, Math.min(100, Math.round((weighted / totalWeight) * 100)));
  }

  function emitProgress(label) {
    if (label) lastLabel = label;
    sendProgress({ value: computeOverall(), label: lastLabel });
  }

  function setStatus(id, status) {
    if (!stepMap.has(id)) return;
    statusMap.set(id, status);
    if (status === 'done' || status === 'skipped') {
      progressMap.set(id, 100);
    }
    sendStep({ id, status });
    const step = stepMap.get(id);
    emitProgress(step ? step.label : undefined);
  }

  function setProgress(id, percent) {
    if (!stepMap.has(id)) return;
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    progressMap.set(id, clamped);
    if (statusMap.get(id) === 'pending') {
      statusMap.set(id, 'running');
      sendStep({ id, status: 'running' });
    }
    const step = stepMap.get(id);
    emitProgress(step ? `${step.label} ${clamped}%` : undefined);
  }

  return {
    steps,
    setStatus,
    setProgress
  };
}

function buildEnv(settings) {
  const env = { ...process.env, OPENCLAW_SILENT: '1' };
  if (settings.showRawErrors) env.OPENCLAW_SHOW_RAW_ERRORS = '1';
  if (settings.downloadUrl) env.OPENCLAW_TARBALL_URL = settings.downloadUrl;
  if (settings.version) env.OPENCLAW_VERSION = settings.version;
  if (settings.packageName) env.OPENCLAW_PACKAGE_NAME = settings.packageName;
  if (settings.skipDepInstall) env.OPENCLAW_SKIP_DEP_INSTALL = '1';
  if (settings.forceDepInstall) env.OPENCLAW_FORCE_DEP_INSTALL = '1';
  // 网络代理（P0.3）
  if (settings.httpProxy) { env.HTTP_PROXY = settings.httpProxy; env.http_proxy = settings.httpProxy; }
  if (settings.httpsProxy) { env.HTTPS_PROXY = settings.httpsProxy; env.https_proxy = settings.httpsProxy; }
  return env;
}

// 系统安装时直接运行 binary（保留系统 Node 版本，避免原生模块版本冲突）
// 管理目录安装时使用内置 Node 运行 JS 入口文件
function spawnOpenclaw(entry, args, options = {}) {
  const managedRoot = getUserOpenclawRoot();
  const isManaged = path.normalize(entry).startsWith(path.normalize(managedRoot));
  if (!isManaged) {
    const bin = getSystemOpenclawBin();
    if (bin) {
      // On Windows, .cmd files must be invoked via the shell
      const useShell = process.platform === 'win32' && bin.toLowerCase().endsWith('.cmd');
      return spawn(bin, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: useShell,
        ...options
      });
    }
  }
  return spawnBundledNode([entry, ...args], options);
}

function resolveAnyOpenclawEntry() {
  return resolveOpenclawEntry(getUserOpenclawRoot()) || resolveSystemOpenclawEntry();
}

async function ensureOpenclawEntry(settings) {
  const managed = resolveOpenclawEntry(getUserOpenclawRoot());
  if (managed) return managed;

  const system = resolveSystemOpenclawEntry();
  if (system) {
    sendLog('检测到系统已安装的 openclaw，使用系统版本。');
    return system;
  }

  const bundled = resolveOpenclawEntry(getResourceOpenclawRoot());
  if (bundled) {
    sendLog('使用内置 openclaw。');
    return bundled;
  }

  sendLog('未检测到 openclaw，先进行安装…');
  const cliRoot = await ensureOpenclawInstalled(sendLog, {
    settings,
    onStep: () => {},
    onProgress: () => {}
  });
  return getOpenclawEntry(cliRoot);
}

async function runOpenclawAndCapture(args) {
  const settings = loadSettings();
  const env = buildEnv(settings);
  const entry = await ensureOpenclawEntry(settings);
  const argv = Array.isArray(args) ? args.map((item) => String(item)) : [];
  return runAndCapture(entry, argv, env);
}

function getConfigSetFailureHint(output) {
  const lines = String(output || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  const priorityPatterns = [
    /Config validation failed/i,
    /Config was last written by a newer OpenClaw/i,
    /Run "openclaw doctor --fix"/i,
    /Config path not found/i,
    /Unrecognized key/i,
    /Invalid input/i,
    /Error:/i
  ];
  for (const pattern of priorityPatterns) {
    const found = lines.find((line) => pattern.test(line));
    if (found) return found;
  }
  const last = lines[lines.length - 1];
  return last.length > 200 ? `${last.slice(0, 197)}...` : last;
}

async function applyConfigItems(items) {
  const settings = loadSettings();
  const env = buildEnv(settings);
  const entry = await ensureOpenclawEntry(settings);

  const list = Array.isArray(items) ? items : [];
  for (const item of list) {
    const key = String(item.key || '').trim();
    const type = String(item.type || 'string').trim();
    if (!key) continue;

    let value = String(item.value || '');
    if (type === 'number') {
      const num = Number(value);
      if (!Number.isFinite(num)) {
        return { ok: false, message: `配置 ${key} 的值不是有效数字。` };
      }
      value = String(num);
    } else if (type === 'bool') {
      const normalized = value.toLowerCase();
      if (normalized !== 'true' && normalized !== 'false') {
        return { ok: false, message: `配置 ${key} 的值必须是 true 或 false。` };
      }
      value = normalized;
    } else if (type === 'json') {
      try {
        const parsed = JSON.parse(value);
        value = JSON.stringify(parsed);
      } catch {
        return { ok: false, message: `配置 ${key} 的 JSON 无法解析。` };
      }
    }

    const displayValue = isSensitiveKey(key) ? maskValue(value) : value;
    sendLog(`设置 ${key} = ${displayValue}`);
    const result = await runAndCapture(entry, ['config', 'set', key, value], env);
    if (result.code !== 0) {
      const hint = getConfigSetFailureHint(result.output);
      if (hint) {
        sendLog(`配置写入失败详情：${hint}`);
      } else if (!isSensitiveKey(key)) {
        sendLog(String(result.output || '').trim());
      }
      return { ok: false, message: `配置 ${key} 设置失败。` };
    }
  }

  sendLog('OpenClaw 配置已应用。');
  return { ok: true };
}

function createPluginHost() {
  const manager = ensurePluginManager();
  return {
    log: (message) => sendLog(message),
    applyConfig: async (items) => {
      return applyConfigItems(items);
    },
    runOpenclaw: async (args) => {
      return runOpenclawAndCapture(args);
    },
    getSettings: () => loadSettings(),
    saveSettings: (next) => saveSettings(next),
    readConfig: async (key) => {
      return readOpenclawConfigValue(key);
    },
    getPluginState: (id) => manager.getPluginState(id),
    setPluginState: (id, patch) => manager.updatePluginState(id, patch)
  };
}

async function removeLocalOpenclaw() {
  const baseDir = path.join(app.getPath('userData'), 'openclaw');
  await fs.promises.rm(baseDir, { recursive: true, force: true });
}

function summarizeChildOutput(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  const detail = lines[lines.length - 1];
  return detail.length > 200 ? `${detail.slice(0, 197)}...` : detail;
}

function attachChildProcessError(err, code, stdout, stderr) {
  err.exitCode = code;
  err.stdout = stdout;
  err.stderr = stderr;
  err.detail = summarizeChildOutput(stderr) || summarizeChildOutput(stdout) || err.message;
  return err;
}

function runOpenclawCommand(entry, args, env, showRawErrors, tracker, stepId) {
  return new Promise((resolve, reject) => {
    if (tracker && stepId) tracker.setStatus(stepId, 'running');
    let child;
    let stdout = '';
    let stderr = '';
    try {
      child = spawnOpenclaw(entry, args, { env });
    } catch (err) {
      if (tracker && stepId) tracker.setStatus(stepId, 'error');
      reject(err);
      return;
    }

    child.stdout.on('data', (buf) => {
      if (stdout.length < 8192) stdout += buf.toString();
      const safeLines = sanitizeOutput(buf.toString(), showRawErrors);
      for (const line of safeLines) sendLog(line);
    });

    child.stderr.on('data', (buf) => {
      if (stderr.length < 8192) stderr += buf.toString();
      const safeLines = sanitizeOutput(buf.toString(), showRawErrors);
      for (const line of safeLines) sendLog(line);
    });

    child.on('error', (err) => {
      if (tracker && stepId) tracker.setStatus(stepId, 'error');
      reject(err);
    });

    child.on('close', (code) => {
      if (code === 0) {
        if (tracker && stepId) tracker.setStatus(stepId, 'done');
        resolve();
      } else {
        const err = attachChildProcessError(new Error(`openclaw 退出码 ${code}`), code, stdout, stderr);
        if (tracker && stepId) tracker.setStatus(stepId, 'error');
        reject(err);
      }
    });
  });
}

function runOpenclawInteractive(entry, args, env, showRawErrors, tracker, stepId, action) {
  return new Promise((resolve, reject) => {
    if (tracker && stepId) tracker.setStatus(stepId, 'running');
    let child;
    let stdout = '';
    let stderr = '';
    try {
      child = spawnOpenclaw(entry, args, {
        env,
        stdio: ['pipe', 'pipe', 'pipe']
      });
    } catch (err) {
      if (tracker && stepId) tracker.setStatus(stepId, 'error');
      reject(err);
      return;
    }

    setActiveInput(child, action);

    child.stdout.on('data', (buf) => {
      if (stdout.length < 8192) stdout += buf.toString();
      const safeLines = sanitizeOutput(buf.toString(), showRawErrors);
      for (const line of safeLines) sendLog(line);
    });

    child.stderr.on('data', (buf) => {
      if (stderr.length < 8192) stderr += buf.toString();
      const safeLines = sanitizeOutput(buf.toString(), showRawErrors);
      for (const line of safeLines) sendLog(line);
    });

    child.on('error', (err) => {
      setActiveInput(null, null);
      if (tracker && stepId) tracker.setStatus(stepId, 'error');
      reject(err);
    });

    child.on('close', (code) => {
      setActiveInput(null, null);
      if (code === 0) {
        if (tracker && stepId) tracker.setStatus(stepId, 'done');
        resolve();
      } else {
        const err = attachChildProcessError(new Error(`openclaw 退出码 ${code}`), code, stdout, stderr);
        if (tracker && stepId) tracker.setStatus(stepId, 'error');
        reject(err);
      }
    });
  });
}

function runOpenclawDetached(entry, args, env, showRawErrors, tracker, stepId, readyMs = 2000, onChild = null, detached = false) {
  return new Promise((resolve, reject) => {
    if (tracker && stepId) tracker.setStatus(stepId, 'running');
    let child;
    let settled = false;
    let stdout = '';
    let stderr = '';

    try {
      child = spawnOpenclaw(entry, args, { env, ...(detached ? { detached: true } : {}) });
      if (onChild) onChild(child); // 暴露子进程引用（用于 Stop 功能）
    } catch (err) {
      if (tracker && stepId) tracker.setStatus(stepId, 'error');
      reject(err);
      return;
    }

    const finalize = (err) => {
      if (settled) return;
      settled = true;
      if (err) {
        if (tracker && stepId) tracker.setStatus(stepId, 'error');
        reject(err);
        return;
      }
      if (tracker && stepId) tracker.setStatus(stepId, 'done');
      resolve();
    };

    child.stdout.on('data', (buf) => {
      if (stdout.length < 8192) stdout += buf.toString();
      const safeLines = sanitizeOutput(buf.toString(), showRawErrors);
      for (const line of safeLines) sendLog(line);
    });

    child.stderr.on('data', (buf) => {
      if (stderr.length < 8192) stderr += buf.toString();
      const safeLines = sanitizeOutput(buf.toString(), showRawErrors);
      for (const line of safeLines) sendLog(line);
    });

    child.on('error', (err) => finalize(err));

    const timer = setTimeout(() => {
      try {
        child.unref();
      } catch {
        // ignore unref errors
      }
      finalize();
    }, readyMs);

    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      if (code === 0) {
        finalize();
      } else {
        const err = attachChildProcessError(new Error(`openclaw 退出码 ${code}`), code, stdout, stderr);
        finalize(err);
      }
    });
  });
}

function waitForPort(host, port, timeoutMs = 20000, intervalMs = 500) {
  return new Promise((resolve) => {
    const start = Date.now();

    const attempt = () => {
      const socket = new net.Socket();
      let finished = false;

      const done = (ok) => {
        if (finished) return;
        finished = true;
        socket.destroy();
        if (ok) return resolve(true);
        if (Date.now() - start >= timeoutMs) return resolve(false);
        setTimeout(attempt, intervalMs);
      };

      socket.setTimeout(1500);
      socket.once('connect', () => done(true));
      socket.once('timeout', () => done(false));
      socket.once('error', () => done(false));
      socket.connect(port, host);
    };

    attempt();
  });
}

function normalizeGatewayHost(host) {
  const value = String(host || '').trim().toLowerCase();
  if (!value) return DEFAULT_GATEWAY_HOST;
  if (value === 'localhost' || value === '0.0.0.0' || value === '::') {
    return DEFAULT_GATEWAY_HOST;
  }
  return value;
}

function parseGatewayInfo(output) {
  const text = String(output || '');
  const urlMatch = text.match(/https?:\/\/([^\s/:]+)(?::(\d+))?/i);
  if (urlMatch) {
    const host = urlMatch[1];
    const port = urlMatch[2] ? Number(urlMatch[2]) : null;
    return { host, port };
  }

  const hostPortMatch = text.match(/\b([\w.-]+)\s*:\s*(\d{2,5})\b/);
  if (hostPortMatch) {
    return { host: hostPortMatch[1], port: Number(hostPortMatch[2]) };
  }

  const portMatch = text.match(/\bport\s*:?(\d{2,5})\b/i);
  if (portMatch) {
    return { host: null, port: Number(portMatch[1]) };
  }

  return { host: null, port: null };
}

function isGatewayRunning(output) {
  const text = String(output || '');
  if (!text.trim()) return false;
  if (/not loaded|not running|stopped|inactive|failed|missing/i.test(text)) return false;
  if (/running|listening|ready|active/i.test(text)) return true;
  return false;
}

async function runSetupIfNeeded(entry, env, showRawErrors, tracker, statusOutput) {
  const commands = await getAvailableCommands(entry, env);
  const hasSetup = commands.size === 0 || commands.has('setup');
  if (!hasSetup) {
    tracker.setStatus('setup', 'skipped');
    sendLog('当前 openclaw 不支持 setup 命令，请手动检查 CLI 版本。');
    return false;
  }

  if (!statusMissingConfig(statusOutput)) {
    tracker.setStatus('setup', 'skipped');
    return false;
  }

  sendLog('检测到未完成初始化，开始执行 openclaw setup…');
  sendLog('若提示交互，请在下方输入并发送。');
  tracker.setStatus('setup', 'running');
  await runOpenclawInteractive(entry, ['setup'], env, showRawErrors, tracker, 'setup', 'setup');
  sendLog('初始化完成。');
  return true;
}

function parseFirstValue(output) {
  return parseConfigGetValue(output);
}

async function readOpenclawConfigValueByEntry(entry, env, key, options = {}) {
  if (!entry || !key) return null;
  const timeoutMs = Number(options.timeoutMs) || CONTROL_INSPECT_TIMEOUT_MS.configValue;
  const res = await runAndCapture(entry, ['config', 'get', key], env, { timeoutMs });
  if (res.code !== 0) return null;
  const value = parseConfigGetValue(res.output, key);
  if (!value) return null;
  if (/unset|null|undefined/i.test(value)) return null;
  return value;
}

async function readOpenclawConfigValue(key) {
  const entry = resolveAnyOpenclawEntry();
  if (!entry) return null;
  const env = buildEnv(loadSettings());
  return readOpenclawConfigValueByEntry(entry, env, key);
}

function normalizeConfiguredName(name) {
  const value = String(name || '').trim();
  return value.replace(/\s*配置完整性$/u, '');
}

function parseJsonFromText(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const candidates = [raw];
  const jsonMatch = raw.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
  if (jsonMatch && jsonMatch[1] && jsonMatch[1] !== raw) {
    candidates.push(jsonMatch[1]);
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {}
  }
  return null;
}

async function readOpenclawConfigJsonByEntry(entry, env, key, options = {}) {
  if (!entry || !key) return null;
  const timeoutMs = Number(options.timeoutMs) || CONTROL_INSPECT_TIMEOUT_MS.configJson;
  const res = await runAndCapture(entry, ['config', 'get', key], env, { timeoutMs });
  if (res.code !== 0) return null;
  let parsed = parseJsonFromText(res.output);
  if (!parsed) {
    const valueOnly = parseConfigGetValue(res.output, key);
    parsed = parseJsonFromText(valueOnly);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed;
}

function isTruthyFlag(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value > 0;
  const text = String(value || '').trim().toLowerCase();
  return text === 'true' || text === '1' || text === 'yes' || text === 'on';
}

function hasMeaningfulConfig(value) {
  if (value == null) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return false;
    if (/^(false|0|null|undefined|unset|none)$/i.test(text)) return false;
    return true;
  }
  if (Array.isArray(value)) return value.some((item) => hasMeaningfulConfig(item));
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return false;
    if (Object.prototype.hasOwnProperty.call(value, 'enabled') && isTruthyFlag(value.enabled)) return true;
    return entries.some(([key, nested]) => key !== 'enabled' && hasMeaningfulConfig(nested));
  }
  return false;
}

function providerLooksConfigured(providerId, providerConfig) {
  if (providerConfig == null) return false;
  if (typeof providerConfig !== 'object' || Array.isArray(providerConfig)) {
    return hasMeaningfulConfig(providerConfig);
  }

  if (AI_NO_KEY_PROVIDER_IDS.has(providerId)) {
    return (
      hasMeaningfulConfig(providerConfig.apiKey) ||
      hasMeaningfulConfig(providerConfig.baseUrl) ||
      hasMeaningfulConfig(providerConfig.model) ||
      hasMeaningfulConfig(providerConfig.models)
    );
  }

  // 标准提供商需要 apiKey 达到真实密钥的最低长度（20 字符），
  // 以过滤 "sk-"、"YOUR_KEY"、"OPENAI_API_KEY" 等短占位符。
  const apiKey = typeof providerConfig.apiKey === 'string' ? providerConfig.apiKey.trim() : '';
  return apiKey.length >= 20 && hasMeaningfulConfig(apiKey);
}

async function detectConfiguredAiProviders(entry, env, manager, hints = {}) {
  const configured = [];
  const seen = new Set();
  const valueCache = new Map();
  const aiState = manager && typeof manager.getPluginState === 'function'
    ? manager.getPluginState('com.openclaw.ai-providers')
    : null;
  const lastProvider = String(aiState && aiState.lastProvider || '').trim().toLowerCase();
  const lastCustomKey = String(aiState && aiState.lastCustomKey || '').trim();
  const providersRoot = hints && hints.providersRoot && typeof hints.providersRoot === 'object' ? hints.providersRoot : null;
  const legacyModelsRoot = hints && hints.legacyModelsRoot && typeof hints.legacyModelsRoot === 'object' ? hints.legacyModelsRoot : null;

  const addProvider = (providerId) => {
    const label = AI_PROVIDER_LABELS[providerId] || providerId;
    if (!label || seen.has(label)) return;
    seen.add(label);
    configured.push(label);
  };

  const removeProvider = (providerId) => {
    const label = AI_PROVIDER_LABELS[providerId] || providerId;
    if (!label || !seen.has(label)) return;
    seen.delete(label);
    const index = configured.indexOf(label);
    if (index >= 0) configured.splice(index, 1);
  };

  const hasConfigValue = async (key) => {
    if (!key) return false;
    if (valueCache.has(key)) return valueCache.get(key);
    const value = await readOpenclawConfigValueByEntry(entry, env, key, { timeoutMs: CONTROL_INSPECT_TIMEOUT_MS.configValue });
    const ok = Boolean(String(value || '').trim());
    valueCache.set(key, ok);
    return ok;
  };

  if (providersRoot) {
    for (const providerId of AI_PROVIDER_IDS) {
      if (providerLooksConfigured(providerId, providersRoot[providerId])) addProvider(providerId);
    }
  }

  if (legacyModelsRoot) {
    for (const providerId of AI_PROVIDER_IDS) {
      if (providerLooksConfigured(providerId, legacyModelsRoot[providerId])) addProvider(providerId);
    }
  }

  if (lastProvider === 'other' && lastCustomKey && await hasConfigValue(lastCustomKey)) {
    const customLabel = `自定义 (${lastCustomKey})`;
    if (!seen.has(customLabel)) configured.push(customLabel);
    seen.add(customLabel);
  }

  if (lastProvider && lastProvider !== 'other' && AI_PROVIDER_LABELS[lastProvider]) {
    const lastProviderKeys = AI_NO_KEY_PROVIDER_IDS.has(lastProvider)
      ? [`models.providers.${lastProvider}.baseUrl`, `models.${lastProvider}.baseUrl`]
      : [`models.providers.${lastProvider}.apiKey`, `models.${lastProvider}.apiKey`];
    const lastProviderChecks = await Promise.all(lastProviderKeys.map((key) => hasConfigValue(key)));
    if (lastProviderChecks.some(Boolean)) {
      addProvider(lastProvider);
    } else if (lastProvider === 'deepseek') {
      // 兼容旧版 DeepSeek：仅写入了 OpenAI 键，但用户在插件中选择的是 deepseek。
      const compatChecks = await Promise.all(
        ['models.providers.openai.apiKey', 'models.openai.apiKey'].map((key) => hasConfigValue(key))
      );
      if (compatChecks.some(Boolean)) {
        addProvider('deepseek');
        removeProvider('openai');
      }
    }
  }

  if (configured.length === 0) {
    const fallbackProviders = ['openai', 'deepseek', 'anthropic', 'qwen', 'moonshot', 'ollama'];
    for (const providerId of fallbackProviders) {
      const keys = AI_NO_KEY_PROVIDER_IDS.has(providerId)
        ? [`models.providers.${providerId}.baseUrl`, `models.${providerId}.baseUrl`]
        : [`models.providers.${providerId}.apiKey`, `models.${providerId}.apiKey`];
      const checks = await Promise.all(keys.map((key) => hasConfigValue(key)));
      if (checks.some(Boolean)) addProvider(providerId);
    }
  }

  return configured;
}

function buildChannelLabelMap(manager) {
  const map = new Map();
  const plugins = manager && typeof manager.getPlugins === 'function' ? manager.getPlugins() : [];
  for (const plugin of plugins) {
    if (!plugin || plugin.loadError || plugin.enabled === false) continue;
    const pluginId = String(plugin.id || '').trim();
    if (!pluginId.startsWith('com.openclaw.')) continue;
    if (pluginId === 'com.openclaw.ai-providers') continue;
    const key = pluginId.replace(/^com\.openclaw\./, '');
    if (!key) continue;
    map.set(key, normalizeConfiguredName(plugin.name || key));
  }
  return map;
}

async function detectConfiguredControlIntegrations(entry, env) {
  const manager = ensurePluginManager();
  const channelLabelMap = buildChannelLabelMap(manager);
  const channelConfigHints = {
    feishu: ['appId', 'appSecret'],
    telegram: ['botToken', 'accounts.default.botToken'],
    discord: ['token', 'accounts.default.token'],
    dingtalk: ['clientId', 'clientSecret']
  };
  const genericChannelHints = [
    'token',
    'botToken',
    'appId',
    'appSecret',
    'clientId',
    'clientSecret',
    'apiKey',
    'webhook',
    'baseUrl'
  ];
  const [channelsRoot, providersRoot, legacyModelsRoot] = await Promise.all([
    readOpenclawConfigJsonByEntry(entry, env, 'channels'),
    readOpenclawConfigJsonByEntry(entry, env, 'models.providers'),
    readOpenclawConfigJsonByEntry(entry, env, 'models')
  ]);

  const configuredChannels = [];
  const configuredChannelSet = new Set();

  if (channelsRoot) {
    for (const [channelKey, channelConfig] of Object.entries(channelsRoot)) {
      if (!hasMeaningfulConfig(channelConfig)) continue;
      const channelName = channelLabelMap.get(channelKey) || channelKey;
      if (!channelName || configuredChannelSet.has(channelName)) continue;
      configuredChannelSet.add(channelName);
      configuredChannels.push(channelName);
    }
  }

  if (configuredChannels.length === 0 && channelLabelMap.size > 0) {
    const checks = await Promise.all(
      Array.from(channelLabelMap.entries()).map(async ([channelKey, channelName]) => {
        const enabled = await readOpenclawConfigValueByEntry(entry, env, `channels.${channelKey}.enabled`, {
          timeoutMs: CONTROL_INSPECT_TIMEOUT_MS.configValue
        });
        if (isTruthyFlag(enabled)) return channelName;

        const hintKeys = new Set([
          ...(Array.isArray(channelConfigHints[channelKey]) ? channelConfigHints[channelKey] : []),
          ...genericChannelHints
        ]);
        hintKeys.add('');

        for (const suffix of hintKeys) {
          const fullKey = suffix ? `channels.${channelKey}.${suffix}` : `channels.${channelKey}`;
          const value = await readOpenclawConfigValueByEntry(entry, env, fullKey, {
            timeoutMs: CONTROL_INSPECT_TIMEOUT_MS.configValue
          });
          if (!value) continue;
          const parsed = parseJsonFromText(value);
          if (hasMeaningfulConfig(parsed || value)) return channelName;
        }

        return '';
      })
    );
    for (const name of checks) {
      if (!name || configuredChannelSet.has(name)) continue;
      configuredChannelSet.add(name);
      configuredChannels.push(name);
    }
  }

  const configuredModels = await detectConfiguredAiProviders(entry, env, manager, {
    providersRoot,
    legacyModelsRoot
  });

  if ((providersRoot || legacyModelsRoot) && configuredModels.length === 0) {
    configuredModels.push('已配置（未识别提供商）');
  }

  return {
    configuredModels,
    configuredChannels
  };
}

async function getGatewayMode(entry, env) {
  const res = await runAndCapture(entry, ['config', 'get', 'gateway.mode'], env);
  if (res.code !== 0) return null;
  const value = parseFirstValue(res.output);
  if (!value) return null;
  if (/unset|null|undefined/i.test(value)) return null;
  return value;
}

async function setGatewayModeLocal(entry, env, showRawErrors) {
  const res = await runAndCapture(entry, ['config', 'set', 'gateway.mode', 'local'], env);
  if (res.code !== 0) {
    const err = new Error('failed to set gateway.mode');
    err.exitCode = res.code;
    if (showRawErrors) err.details = res.output;
    throw err;
  }
}

function normalizeActionError(message, action) {
  const text = String(message || '').trim();
  if (!text) return text;
  if (!/^(安装失败：|操作失败：)/.test(text)) return text;

  if (action === 'start') return text.replace(/^安装失败：|^操作失败：/, '启动失败：');
  if (action === 'uninstall') return text.replace(/^安装失败：|^操作失败：/, '卸载失败：');
  if (action === 'repair') return text.replace(/^安装失败：|^操作失败：/, '修复失败：');
  if (action === 'reinstall') return text.replace(/^安装失败：|^操作失败：/, '重新安装失败：');
  if (action === 'update') return text.replace(/^安装失败：|^操作失败：/, '更新失败：');
  return text;
}

// ── 辅助：自动触发 macOS Xcode CLT 安装弹窗 ─────────────────────────────────
function tryTriggerXcodeInstall(sendLog) {
  sendLog('正在检测 Xcode 命令行工具状态…');
  // 先用 xcode-select -p 检查 CLT 是否已注册
  const check = spawn('xcode-select', ['-p'], { stdio: ['ignore', 'pipe', 'ignore'] });
  let cltPath = '';
  check.stdout.on('data', (d) => { cltPath += d; });
  check.on('error', () => {
    sendLog('自动触发失败，请手动在终端执行：xcode-select --install');
  });
  check.on('close', (code) => {
    cltPath = cltPath.trim();
    if (code === 0 && cltPath) {
      // CLT 已安装但编译仍失败，可能路径失效或工具损坏，提示修复步骤
      sendLog(`Xcode 命令行工具已安装（${cltPath}），但编译仍失败，可能需要修复。`);
      sendLog('请在终端依次执行以下命令修复：');
      sendLog('  sudo xcode-select --reset');
      sendLog('  xcode-select --install');
      sendLog('或通过「系统设置 → 软件更新」更新命令行工具后重试。');
      return;
    }
    // CLT 未安装，触发安装弹窗
    sendLog('正在为您触发 Xcode 命令行工具安装，请在弹出的对话框中点击「安装」后重试…');
    const install = spawn('xcode-select', ['--install'], { detached: true, stdio: 'ignore' });
    install.on('error', () => {
      sendLog('自动触发失败，请手动在终端执行：xcode-select --install');
    });
    install.unref();
  });
}

// ── 辅助：从 npm registry 获取最新版本 ──────────────────────────────────────
function fetchLatestVersion(packageName, settings) {
  return new Promise((resolve) => {
    const url = `https://registry.npmmirror.com/${encodeURIComponent(packageName)}/latest`;
    const req = https.get(
      url,
      getRequestOptions(url, settings, { timeout: 3000 }),
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try { resolve(JSON.parse(data).version || null); } catch { resolve(null); }
        });
      }
    );
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

// ── 新增 IPC Handler ──────────────────────────────────────────────────────────

// 获取安装状态 + 版本信息
ipcMain.handle('openclaw:status', async () => {
  const entry = resolveAnyOpenclawEntry();
  const installed = Boolean(entry);
  const settings = loadSettings();
  let currentVersion = null;
  let latestVersion = null;
  let hasUpdate = false;

  if (installed) {
    try {
      const env = buildEnv(settings);
      const result = await runAndCapture(entry, ['--version'], env);
      const match = String(result.output || '').match(/(\d+\.\d+\.\d+)/);
      if (match) currentVersion = match[1];
    } catch {}
  }

  try {
    const cfg = getDownloadConfig(settings);
    if (cfg.version) {
      latestVersion = cfg.version;
    } else if (cfg.tarballUrl) {
      latestVersion = null;
    } else {
      const packageName = cfg.packageName || 'openclaw';
      latestVersion = await fetchLatestVersion(packageName, settings);
    }
    if (currentVersion && latestVersion && currentVersion !== latestVersion) {
      hasUpdate = semverLt(currentVersion, latestVersion);
    }
  } catch {}

  return { installed, currentVersion, latestVersion, hasUpdate };
});

ipcMain.handle('control:inspect', async () => {
  if (controlInspectInFlight) return controlInspectInFlight;

  controlInspectInFlight = (async () => {
    const checkedAt = new Date().toISOString();
    const settings = loadSettings();
    const entry = resolveAnyOpenclawEntry();
    const cliSource = detectCliSource(entry, path.normalize(getUserOpenclawRoot()));
    const baseResult = {
      checkedAt,
      installed: Boolean(entry),
      cliSource,
      cliSourceText: formatCliSource(cliSource),
      entryPath: entry || '',
      binPath: cliSource === 'system' ? (getSystemOpenclawBin() || '') : '',
      version: '',
      commands: [],
      mappedCommands: {},
      capabilities: [],
      configuredModels: [],
      configuredChannels: [],
      gateway: {
        status: 'unknown',
        running: false,
        reachable: false,
        host: '',
        port: 0,
        url: '',
        detail: ''
      },
      warnings: [],
      error: ''
    };

    if (!entry) {
      return {
        ...baseResult,
        gateway: {
          ...baseResult.gateway,
          status: 'not-installed',
          detail: '未检测到 OpenClaw，请先安装。'
        },
        warnings: ['未检测到 OpenClaw，控制面板能力暂不可用。']
      };
    }

    try {
      const env = buildEnv(settings);
      const [versionResult, helpResult] = await Promise.all([
        runAndCapture(entry, ['--version'], env, { timeoutMs: CONTROL_INSPECT_TIMEOUT_MS.version }),
        runAndCapture(entry, ['--help'], env, { timeoutMs: CONTROL_INSPECT_TIMEOUT_MS.help })
      ]);
      const versionMatch = String(versionResult.output || '').match(/(\d+\.\d+\.\d+)/);
      const version = versionMatch ? versionMatch[1] : '';

      const helpText = String(helpResult.output || '');
      const commands = extractCommands(helpText);
      const has = (name) => (
        commands.size > 0
          ? commands.has(name)
          : new RegExp(`\\b${name}\\b`, 'i').test(helpText)
      );

      const commandContext = { helpText, commands };
      const integrationPromise = detectConfiguredControlIntegrations(entry, env)
        .catch(() => ({ configuredModels: [], configuredChannels: [] }));
      const gatewayPromise = (async () => {
        const gatewayWarnings = [];
        let gateway = {
          status: 'unsupported',
          running: false,
          reachable: false,
          host: '',
          port: 0,
          url: '',
          detail: '当前 CLI 未检测到 gateway 命令。'
        };
        if (!has('gateway')) return { gateway, gatewayWarnings };

        const status = await runAndCapture(entry, ['gateway', 'status'], env, {
          timeoutMs: CONTROL_INSPECT_TIMEOUT_MS.gatewayStatus
        });
        const statusOutput = String(status.output || '').trim();
        const statusInfo = parseGatewayInfo(statusOutput);
        const host = normalizeGatewayHost(statusInfo.host || settings.gatewayHost || DEFAULT_GATEWAY_HOST);
        const port = Number.isFinite(statusInfo.port) ? statusInfo.port : (Number(settings.gatewayPort) || DEFAULT_GATEWAY_PORT);
        const runningByOutput = status.code === 0 && isGatewayRunning(statusOutput);
        const reachable = await waitForPort(host, port, 1200, 200);
        gateway = {
          status: runningByOutput || reachable ? 'running' : 'stopped',
          running: Boolean(runningByOutput || reachable),
          reachable: Boolean(reachable),
          host,
          port,
          url: `http://${host}:${port}`,
          detail: statusOutput ? summarizeChildOutput(statusOutput) : '未返回 gateway 状态详情。'
        };
        if (statusMissingConfig(statusOutput)) {
          gatewayWarnings.push('gateway 配置未完成，建议执行 openclaw setup。');
        } else if (statusSuggestsRepair(statusOutput)) {
          gatewayWarnings.push('gateway 状态异常，建议执行修复。');
        }
        return { gateway, gatewayWarnings };
      })().catch(() => ({
        gateway: {
          status: 'unknown',
          running: false,
          reachable: false,
          host: '',
          port: 0,
          url: '',
          detail: 'gateway 状态探测失败。'
        },
        gatewayWarnings: ['gateway 状态探测失败，请稍后重试。']
      }));

      const [installCommand, repairCommand, uninstallCommand, integrationConfig, gatewayState] = await Promise.all([
        resolveInstallCommand(entry, env, commandContext),
        resolveActionCommand(entry, env, 'repair', commandContext),
        resolveActionCommand(entry, env, 'uninstall', commandContext),
        integrationPromise,
        gatewayPromise
      ]);

      const startPlan = resolveStartPlan(settings, commands, helpText, DEFAULT_GATEWAY_PORT);
      const repairExec = repairCommand.unknown ? installCommand : repairCommand;
      const mappedCommands = {
        install: toCommandText(installCommand.args),
        update: toCommandText(installCommand.args),
        start: startPlan.command,
        startFollowup: startPlan.followup,
        repair: toCommandText(repairExec.args),
        uninstall: toCommandText(uninstallCommand.args),
        diagnose: '系统诊断（安装器内置）'
      };

      const capabilities = [];
      capabilities.push({
        id: 'install',
        label: '安装',
        status: installCommand.args.length === 0 ? 'unavailable' : (installCommand.unknown ? 'degraded' : 'available'),
        command: mappedCommands.install || '-',
        detail: installCommand.unknown ? '命令未明确识别，执行时将回退到 install。' : '可直接执行安装流程。'
      });
      capabilities.push({
        id: 'update',
        label: '更新',
        status: installCommand.args.length === 0 ? 'unavailable' : (installCommand.unknown ? 'degraded' : 'available'),
        command: mappedCommands.update || '-',
        detail: installCommand.unknown ? '命令未明确识别，更新流程将回退到 install。' : '可直接执行更新流程。'
      });
      capabilities.push({
        id: 'start',
        label: '启动',
        status: startPlan.status,
        command: mappedCommands.start || '-',
        detail: startPlan.detail
      });
      capabilities.push({
        id: 'repair',
        label: '修复',
        status: repairCommand.unknown ? 'degraded' : 'available',
        command: mappedCommands.repair || '-',
        detail: repairCommand.unknown ? '未识别修复命令，执行时将回退到安装命令。' : '可直接执行修复流程。'
      });
      capabilities.push({
        id: 'uninstall',
        label: '卸载',
        status: uninstallCommand.unknown ? 'degraded' : 'available',
        command: mappedCommands.uninstall || '-',
        detail: uninstallCommand.unknown ? '未识别卸载命令，操作时仅清理本地缓存。' : '可直接执行卸载流程。'
      });
      capabilities.push({
        id: 'diagnose',
        label: '诊断',
        status: 'available',
        command: mappedCommands.diagnose,
        detail: '由安装器内置诊断模块执行。'
      });

      const warnings = [];
      if (!version) warnings.push('未解析到 OpenClaw 版本号。');
      if (installCommand.unknown) warnings.push('安装/更新命令未明确识别，当前将回退到 install。');
      if (repairCommand.unknown) warnings.push('修复命令未识别，执行时将回退到安装命令。');
      if (uninstallCommand.unknown) warnings.push('卸载命令未识别，卸载时仅清理本地缓存。');
      if (startPlan.status === 'unavailable') warnings.push('未识别启动命令，建议在配置页填写“启动命令”。');
      warnings.push(...gatewayState.gatewayWarnings);

      return {
        ...baseResult,
        version,
        commands: Array.from(commands),
        mappedCommands,
        capabilities,
        configuredModels: integrationConfig.configuredModels,
        configuredChannels: integrationConfig.configuredChannels,
        gateway: gatewayState.gateway,
        warnings
      };
    } catch (err) {
      return {
        ...baseResult,
        error: err && err.message ? err.message : '控制面板探测失败。',
        warnings: ['控制面板探测失败，请刷新重试。']
      };
    }
  })();

  try {
    return await controlInspectInFlight;
  } finally {
    controlInspectInFlight = null;
  }
});

ipcMain.handle('installer:update-status', async () => {
  const settings = loadSettings();
  return getInstallerUpdateStatus(settings, app.getVersion());
});

ipcMain.handle('installer:update-download', async () => {
  if (running) return { ok: false, message: '当前有任务进行中，请稍后再试。' };

  try {
    const settings = loadSettings();
    sendLog('开始下载安装器更新…');
    const result = await downloadAndOpenInstallerUpdate(settings);
    if (result.ok) {
      if (result.restartNow) {
        sendLog(`安装器更新已就绪：v${result.latestVersion}，正在重启安装。`);
      } else {
        sendLog(`安装器更新已下载完成：v${result.latestVersion}。`);
      }
    } else if (result.message) {
      sendLog(result.message);
    }
    return result;
  } catch (err) {
    const message = `安装器更新失败：${err.message}`;
    sendLog(message);
    return { ok: false, message };
  }
});

ipcMain.handle('plugins:list-panels', async () => {
  const manager = ensurePluginManager();
  return manager.getPanels('config.panel');
});

ipcMain.handle('plugins:list-local', async () => {
  const manager = ensurePluginManager();
  return manager.getPluginSummaries();
});

ipcMain.handle('plugins:list-diagnostics', async () => {
  const manager = ensurePluginManager();
  return manager.getDiagnostics();
});

ipcMain.handle('plugins:catalog', async () => {
  const manager = ensurePluginManager();
  const settings = loadSettings();
  return loadRemotePluginCatalog(settings, manager.getPluginSummaries());
});

ipcMain.handle('plugins:run-action', async (_, payload) => {
  if (running) return { ok: false, message: '当前有任务进行中，请稍后再试。' };

  const pluginId = payload && typeof payload.pluginId === 'string' ? payload.pluginId : '';
  const actionId = payload && typeof payload.actionId === 'string' ? payload.actionId : '';
  const actionPayload = payload && payload.payload && typeof payload.payload === 'object'
    ? payload.payload
    : {};

  if (!pluginId || !actionId) {
    return { ok: false, message: '插件动作参数无效。' };
  }

  running = true;
  try {
    const manager = ensurePluginManager();
    return await manager.runAction(pluginId, actionId, actionPayload, createPluginHost());
  } catch (err) {
    const message = `插件执行失败：${err.message}`;
    sendLog(message);
    return { ok: false, message, logged: true };
  } finally {
    running = false;
  }
});

ipcMain.handle('plugins:run-diagnostic', async (_, payload) => {
  const pluginId = payload && typeof payload.pluginId === 'string' ? payload.pluginId : '';
  const diagnosticId = payload && typeof payload.diagnosticId === 'string' ? payload.diagnosticId : '';
  if (!pluginId || !diagnosticId) {
    return { ok: false, message: '插件诊断参数无效。' };
  }

  try {
    const manager = ensurePluginManager();
    const result = await manager.runDiagnostic(pluginId, diagnosticId, createPluginHost());
    return { ok: true, checks: Array.isArray(result) ? result : [result] };
  } catch (err) {
    return { ok: false, message: `插件诊断失败：${err.message}` };
  }
});

ipcMain.handle('plugins:install', async (_, payload) => {
  if (running) return { ok: false, message: '当前有任务进行中，请稍后再试。' };

  const pluginId = payload && typeof payload.pluginId === 'string' ? payload.pluginId : '';
  if (!pluginId) {
    return { ok: false, message: '插件安装参数无效。' };
  }

  running = true;
  try {
    const manager = ensurePluginManager();
    const settings = loadSettings();
    sendLog(`开始同步插件 ${pluginId}…`);
    const result = await installRemotePlugin(
      pluginId,
      settings,
      manager.getPluginSummaries(),
      getInstalledPluginsDir()
    );
    ensurePluginManager();
    sendLog(`插件 ${pluginId} 已安装/更新到 v${result.version}。`);
    return { ok: true, pluginId, version: result.version };
  } catch (err) {
    const message = `插件安装失败：${err.message}`;
    sendLog(message);
    return { ok: false, message };
  } finally {
    running = false;
  }
});

// 危险操作确认对话框
ipcMain.handle('dialog:confirm', async (_, opts) => {
  if (!mainWindow) return { response: 1 };
  return dialog.showMessageBox(mainWindow, {
    type: 'warning',
    buttons: ['确定', '取消'],
    defaultId: 1,
    cancelId: 1,
    ...opts
  });
});

// 打开日志目录
ipcMain.handle('logs:open', () => {
  if (logFilePath) shell.openPath(path.dirname(logFilePath));
});

// 系统诊断
ipcMain.handle('system:diagnose', async () => {
  const checks = [];
  const settings = loadSettings();

  // 检查内置 Node
  try {
    const nodePath = getBundledNodePath();
    fs.accessSync(nodePath, fs.constants.X_OK);
    checks.push({ name: '内置 Node 运行时', ok: true, message: '正常' });
  } catch (err) {
    checks.push({ name: '内置 Node 运行时', ok: false, message: err.message });
  }

  // 检查 OpenClaw 是否已安装
  const entry = resolveOpenclawEntry(getUserOpenclawRoot());
  checks.push({
    name: 'OpenClaw 已安装',
    ok: Boolean(entry),
    message: entry ? '已安装' : '未安装，请先执行安装操作'
  });

  // 检查 Gateway 端口是否可用
  const port = Number(settings.gatewayPort) || DEFAULT_GATEWAY_PORT;
  await new Promise((resolve) => {
    const sock = new net.Socket();
    sock.setTimeout(1000);
    sock.on('connect', () => {
      sock.destroy();
      checks.push({ name: `端口 ${port}`, ok: false, message: `已被占用（Gateway 可能已在运行）` });
      resolve();
    });
    sock.on('error', () => {
      checks.push({ name: `端口 ${port}`, ok: true, message: '可正常使用' });
      resolve();
    });
    sock.on('timeout', () => {
      sock.destroy();
      checks.push({ name: `端口 ${port}`, ok: true, message: '可正常使用' });
      resolve();
    });
    sock.connect(port, '127.0.0.1');
  });

  // 检查网络连接
  await new Promise((resolve) => {
    const req = https.request(
      { host: 'registry.npmmirror.com', path: '/', method: 'HEAD', timeout: 5000 },
      () => {
        checks.push({ name: '网络连接', ok: true, message: '可访问 npmmirror 镜像源' });
        resolve();
      }
    );
    req.on('error', () => {
      checks.push({ name: '网络连接', ok: false, message: '无法访问 npmmirror 镜像源，请检查网络或代理设置' });
      resolve();
    });
    req.on('timeout', () => {
      req.destroy();
      checks.push({ name: '网络连接', ok: false, message: '网络连接超时，请检查网络设置' });
      resolve();
    });
    req.end();
  });

  const CHANNEL_PLUGINS = {
    'com.openclaw.feishu':   '飞书',
    'com.openclaw.telegram': 'Telegram',
    'com.openclaw.discord':  'Discord',
    'com.openclaw.dingtalk': '钉钉',
  };

  const manager = ensurePluginManager();
  const channelResults = [];

  for (const diagnostic of manager.getDiagnostics()) {
    const channelName = CHANNEL_PLUGINS[diagnostic.pluginId];
    try {
      const result = await manager.runDiagnostic(diagnostic.pluginId, diagnostic.id, createPluginHost());
      const items = Array.isArray(result) ? result : [result];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        if (channelName) {
          channelResults.push({ ok: Boolean(item.ok), channelName });
        } else {
          checks.push({ name: item.name || diagnostic.title, ok: Boolean(item.ok), message: item.message || '' });
        }
      }
    } catch (err) {
      if (!channelName) {
        checks.push({ name: diagnostic.title, ok: false, message: `插件诊断失败：${err.message}` });
      }
    }
  }

  // 消息渠道：只需配置其中一个即可
  if (channelResults.length > 0) {
    const configured = channelResults.filter((r) => r.ok).map((r) => r.channelName);
    if (configured.length > 0) {
      checks.push({ name: '消息渠道', ok: true, message: `已配置：${configured.join('、')}` });
    } else {
      checks.push({ name: '消息渠道', ok: false, message: '飞书 / Telegram / Discord / 均未配置，请至少配置一个。' });
    }
  }

  return { checks };
});

// 导出配置
ipcMain.handle('settings:export', async () => {
  if (!mainWindow) return { ok: false };
  const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
    title: '导出配置',
    defaultPath: 'openclaw-settings.json',
    filters: [{ name: 'JSON 配置文件', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false };
  try {
    fs.writeFileSync(filePath, JSON.stringify(loadSettings(), null, 2), 'utf8');
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err.message };
  }
});

// 导入配置
ipcMain.handle('settings:import', async () => {
  if (!mainWindow) return { ok: false };
  const { filePaths, canceled } = await dialog.showOpenDialog(mainWindow, {
    title: '导入配置',
    filters: [{ name: 'JSON 配置文件', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (canceled || !filePaths || !filePaths[0]) return { ok: false };
  try {
    const data = fs.readFileSync(filePaths[0], 'utf8');
    const settings = JSON.parse(data);
    return { ok: true, settings };
  } catch (err) {
    return { ok: false, message: '文件解析失败：' + err.message };
  }
});

ipcMain.handle('settings:get', () => loadSettings());
ipcMain.handle('settings:save', (_, next) => saveSettings(next));
ipcMain.handle('config:apply', async (_, items) => {
  if (running) return { ok: false, message: '当前有任务进行中，请稍后再试。' };
  running = true;
  try {
    sendLog('开始应用 OpenClaw 配置…');
    return await applyConfigItems(items);
  } catch (err) {
    const human = toHumanError(err).humanMessage;
    sendLog(human);
    return { ok: false, message: human };
  } finally {
    running = false;
  }
});

ipcMain.on('renderer:stdin', (_, payload) => {
  const text = typeof payload === 'string' ? payload : '';
  if (!activeInputChild || !activeInputChild.stdin || activeInputChild.killed) return;
  if (activeInputAction !== 'setup') return;
  try {
    activeInputChild.stdin.write(text);
    if (!text.endsWith('\n')) activeInputChild.stdin.write('\n');
  } catch {
    // ignore write failures
  }
});

ipcMain.on('renderer:action', (_, action) => {
  if (!mainWindow || running) return;
  if (!ACTION_LABELS[action]) return;
  running = true;

  (async () => {
    const settings = loadSettings();
    const showRawErrors = !app.isPackaged || settings.showRawErrors;
    const env = buildEnv(settings);
    const steps = ACTION_STEPS[action];
    const tracker = createStepTracker(steps);

    sendState({ status: 'running', action, steps: steps.map((step) => ({ id: step.id, label: step.label })) });
    sendLog(`开始${ACTION_LABELS[action]}…`);

    try {
      if (action === 'install') {
        const cliRoot = await ensureOpenclawInstalled(sendLog, {
          settings,
          onStep: tracker.setStatus,
          onProgress: (percent) => tracker.setProgress('download', percent)
        });
        const entry = getOpenclawEntry(cliRoot);
        const command = await resolveInstallCommand(entry, env);
        if (command.unknown) {
          tracker.setStatus('install', 'skipped');
          sendLog('未识别 openclaw 安装命令，跳过安装后初始化步骤。');
        } else {
          sendLog(`使用 openclaw ${command.label} 进行安装。`);
          await runOpenclawCommand(entry, command.args, env, showRawErrors, tracker, 'install');
        }
        // 创建系统 shim，使用户可在终端直接使用 openclaw 命令
        ensureMacPathConfig();
        const shimResult = installShim(entry);
        if (shimResult) {
          const shimPath = shimResult.shimPath;
          if (shimResult.needsPathReload) {
            sendLog(`已创建终端快捷命令：${shimPath}`);
            sendLog('请重新打开终端或重新登录后，即可使用 openclaw 命令。');
          } else {
            sendLog(`已创建终端快捷命令：${shimPath}`);
            sendLog('新开终端窗口即可使用 openclaw 命令。');
          }
        }
        sendLog('安装完成，可点击”启动”。');
      }

      if (action === 'start') {
        tracker.setStatus('check', 'running');
        const entry = resolveAnyOpenclawEntry();
        if (!entry) {
          tracker.setStatus('check', 'error');
          sendLog('未检测到已安装的 openclaw，请先完成安装后再启动。');
          return;
        }
        tracker.setStatus('check', 'done');

        const customArgs = parseCommandLine(settings.startCommand);
        if (customArgs.length > 0) {
          tracker.setStatus('setup', 'skipped');
          sendLog(`使用自定义命令启动：${customArgs.join(' ')}`);
          await runOpenclawCommand(entry, customArgs, env, showRawErrors, tracker, 'start');
          sendLog('启动完成。');
        } else {
          const commands = await getAvailableCommands(entry, env);
          const has = (name) => (commands.size > 0 ? commands.has(name) : false);

          if (!has('gateway') && !has('dashboard')) {
            tracker.setStatus('setup', 'skipped');
            tracker.setStatus('start', 'skipped');
            const list = commands && commands.size > 0 ? Array.from(commands).join('、') : null;
            if (list) {
              sendLog(`未识别 openclaw 启动命令，可用命令：${list}`);
            } else {
              sendLog('未识别 openclaw 启动命令，请手动启动或在配置中填写启动命令。');
            }
            return;
          }

          let gatewayRunning = false;
          let statusInfo = { host: null, port: null };
          let statusOutput = '';
          if (has('gateway')) {
            const status = await runAndCapture(entry, ['gateway', 'status'], env);
            statusOutput = status.output || '';
            gatewayRunning = status.code === 0 && isGatewayRunning(statusOutput);
            statusInfo = parseGatewayInfo(statusOutput);
            logMultiline('gateway status: ', statusOutput);
            if (statusSuggestsRepair(statusOutput)) {
              sendLog('检测到 gateway 配置异常，建议先点击“修复”（openclaw doctor --repair）。');
              sendLog('若首次使用，请在终端运行 openclaw setup 完成初始化。');
            }
          }

          const didSetup = await runSetupIfNeeded(entry, env, showRawErrors, tracker, statusOutput);
          if (didSetup && has('gateway')) {
            const status = await runAndCapture(entry, ['gateway', 'status'], env);
            statusOutput = status.output || '';
            gatewayRunning = status.code === 0 && isGatewayRunning(statusOutput);
            statusInfo = parseGatewayInfo(statusOutput);
            logMultiline('gateway status: ', statusOutput);
          }

          tracker.setStatus('start', 'running');
          const configuredHost = normalizeGatewayHost(settings.gatewayHost);
          const configuredPort = Number.isFinite(Number(settings.gatewayPort))
            ? Number(settings.gatewayPort)
            : DEFAULT_GATEWAY_PORT;
          const statusHost = normalizeGatewayHost(statusInfo.host);
          const statusPort = Number.isFinite(statusInfo.port) ? statusInfo.port : null;
          const effectiveHost = statusHost || configuredHost || DEFAULT_GATEWAY_HOST;
          const effectivePort = statusPort || configuredPort || DEFAULT_GATEWAY_PORT;
          if (statusPort && statusPort !== configuredPort) {
            sendLog(`检测到 gateway 端口为 ${statusPort}，将以实际端口为准。`);
          }

          if (statusMissingConfig(statusOutput) && !settings.allowUnconfiguredGateway) {
            tracker.setStatus('start', 'error');
            sendLog('启动失败：未完成初始化（openclaw setup）。');
            sendLog('可在终端运行 openclaw setup，或在配置中勾选“允许无配置启动 Gateway”。');
            return;
          }

          if (!gatewayRunning && has('config')) {
            const mode = await getGatewayMode(entry, env);
            if (!mode) {
              sendLog('检测到 gateway.mode 未设置，自动设置为 local…');
              await setGatewayModeLocal(entry, env, showRawErrors);
              sendLog('gateway.mode 已设置为 local。');
            }
          }

          if (!gatewayRunning && has('gateway')) {
            sendLog('启动 openclaw gateway（独立后台运行）…');
            gatewayChild = null;
            await runOpenclawDetached(
              entry,
              [
                'gateway',
                '--port',
                String(configuredPort),
                ...(settings.allowUnconfiguredGateway ? ['--allow-unconfigured'] : [])
              ],
              env,
              showRawErrors,
              null,
              null,
              2000,
              (child) => {
                gatewayChild = child;
                if (child && child.pid) writeGatewayPid(child.pid);
              },
              true // detached：安装器退出后 gateway 继续运行
            );
          } else if (gatewayRunning) {
            sendLog('openclaw gateway 已在运行。');
          }

          let portReady = true;
          if (has('gateway')) {
            sendLog(`等待 gateway 就绪（${effectiveHost}:${effectivePort}）…`);
            portReady = await waitForPort(effectiveHost, effectivePort, 20000, 500);
          }

          if (!portReady) {
            tracker.setStatus('start', 'error');
            sendLog(`启动失败：gateway 未在 ${effectiveHost}:${effectivePort} 就绪。`);
            sendLog('请检查 gateway 日志或在配置中填写正确的 host/port 或启动命令。');
            return;
          }

          if (has('dashboard')) {
            sendLog('打开 OpenClaw 控制台…');
            await runOpenclawCommand(entry, ['dashboard'], env, showRawErrors, null, null);
          }

          tracker.setStatus('start', 'done');
          // P0.2 发送 Gateway 就绪事件 + 更新托盘
          const gwUrl = `http://${effectiveHost}:${effectivePort}`;
          gatewayUrl = gwUrl;
          if (mainWindow) mainWindow.webContents.send('gateway:ready', { url: gwUrl });
          rebuildTrayMenu(true);
          sendLog(`启动完成。Gateway 已就绪：${gwUrl}`);
        }
      }

      if (action === 'repair') {
        const repairSettings = { ...settings, forceDepInstall: true };
        const cliRoot = await ensureOpenclawInstalled(sendLog, {
          settings: repairSettings,
          onStep: tracker.setStatus,
          onProgress: (percent) => tracker.setProgress('download', percent)
        });
        const entry = getOpenclawEntry(cliRoot);
        const command = await resolveActionCommand(entry, env, 'repair');
        let finalCommand = command;
        if (command.unknown) {
          sendLog('未识别 openclaw 修复命令，改为执行安装命令。');
          finalCommand = await resolveInstallCommand(entry, env);
        } else {
          sendLog(`使用 openclaw ${command.label} 进行修复。`);
        }
        await runOpenclawCommand(entry, finalCommand.args, env, showRawErrors, tracker, 'repair');
        sendLog('修复完成。');
      }

      if (action === 'reinstall') {
        tracker.setStatus('cleanup', 'running');
        await removeLocalOpenclaw();
        tracker.setStatus('cleanup', 'done');

        const reinstallSettings = { ...settings, forceDepInstall: true };
        const cliRoot = await ensureOpenclawInstalled(sendLog, {
          settings: reinstallSettings,
          forceDownload: true,
          onStep: tracker.setStatus,
          onProgress: (percent) => tracker.setProgress('download', percent)
        });
        const entry = getOpenclawEntry(cliRoot);
        const command = await resolveInstallCommand(entry, env);
        if (command.unknown) {
          tracker.setStatus('install', 'skipped');
          sendLog('未识别 openclaw 安装命令，跳过安装后初始化步骤。');
        } else {
          sendLog(`使用 openclaw ${command.label} 进行重新安装。`);
          await runOpenclawCommand(entry, command.args, env, showRawErrors, tracker, 'install');
        }
        sendLog('重新安装完成。');
      }

      if (action === 'update') {
        const updateSettings = { ...settings };
        const cliRoot = await ensureOpenclawInstalled(sendLog, {
          settings: updateSettings,
          forceDownload: true,
          onStep: tracker.setStatus,
          onProgress: (percent) => tracker.setProgress('download', percent)
        });
        const entry = getOpenclawEntry(cliRoot);
        const command = await resolveInstallCommand(entry, env);
        if (command.unknown) {
          tracker.setStatus('install', 'skipped');
          sendLog('未识别 openclaw 安装命令，跳过安装后初始化步骤。');
        } else {
          sendLog(`使用 openclaw ${command.label} 进行更新。`);
          await runOpenclawCommand(entry, command.args, env, showRawErrors, tracker, 'install');
        }
        sendLog('更新完成。');
      }

      if (action === 'uninstall') {
        let uninstallError = null;
        const cliRoot = getUserOpenclawRoot();
        const entry = resolveOpenclawEntry(cliRoot);
        if (entry) {
          const command = await resolveActionCommand(entry, env, 'uninstall');
          if (command.unknown) {
            tracker.setStatus('uninstall', 'skipped');
            sendLog('未识别 openclaw 卸载命令，将仅清理本地缓存。');
          } else {
            sendLog(`使用 openclaw ${command.label} 进行卸载。`);
            try {
              await runOpenclawCommand(entry, command.args, env, showRawErrors, tracker, 'uninstall');
            } catch (err) {
              uninstallError = err;
            }
          }
        } else {
          tracker.setStatus('uninstall', 'skipped');
          sendLog('未发现本地 openclaw CLI，跳过卸载命令。');
        }

        tracker.setStatus('cleanup', 'running');
        await removeLocalOpenclaw();
        tracker.setStatus('cleanup', 'done');
        if (uninstallError) throw uninstallError;
        sendLog('卸载完成。');
      }
    } catch (err) {
      const human = toHumanError(err).humanMessage;
      sendLog(normalizeActionError(human, action));
      if (isXcodeError(err) && process.platform === 'darwin') {
        tryTriggerXcodeInstall(sendLog);
      }
    } finally {
      setActiveInput(null, null);
      running = false;
      sendState({ status: 'idle' });
    }
  })();
});

// ── P1.1 停止 Gateway ────────────────────────────────────────────────────────
async function stopGateway() {
  // 先尝试 openclaw gateway stop
  const entry = resolveAnyOpenclawEntry();
  if (entry) {
    try {
      const env = buildEnv(loadSettings());
      const help = await runAndCapture(entry, ['--help'], env);
      const commands = extractCommands(help.output);
      if (commands.has('gateway')) {
        await runAndCapture(entry, ['gateway', 'stop'], env);
      }
    } catch {}
  }
  // 兜底：通过子进程引用 kill
  if (gatewayChild && !gatewayChild.killed) {
    try { gatewayChild.kill('SIGTERM'); } catch {}
  }
  // 通过 PID 文件 kill（跨会话：安装器重启后仍能停止上次留下的 gateway）
  const savedPid = readGatewayPid();
  if (savedPid) {
    try { process.kill(savedPid, 'SIGTERM'); } catch {}
  }
  clearGatewayPid();
  gatewayChild = null;
  gatewayUrl = null;
  sendLog('Gateway 已停止。');
  if (mainWindow) mainWindow.webContents.send('gateway:stopped', {});
  rebuildTrayMenu(false);
  return { ok: true };
}

ipcMain.handle('gateway:stop', async () => {
  if (running) return { ok: false, message: '当前有任务进行中，请稍后再试。' };
  return stopGateway();
});

// ── P0.2 在浏览器打开 Gateway ────────────────────────────────────────────────
ipcMain.handle('gateway:open', () => {
  const settings = loadSettings();
  const host = normalizeGatewayHost(settings.gatewayHost) || DEFAULT_GATEWAY_HOST;
  const port = Number(settings.gatewayPort) || DEFAULT_GATEWAY_PORT;
  const url = gatewayUrl || `http://${host}:${port}`;
  shell.openExternal(url);
  return { ok: true, url };
});

// ── P0.2 Gateway 健康检查（TCP 连通性） ────────────────────────────────────
ipcMain.handle('gateway:status-check', async () => {
  const settings = loadSettings();
  const host = normalizeGatewayHost(settings.gatewayHost) || DEFAULT_GATEWAY_HOST;
  const port = Number(settings.gatewayPort) || DEFAULT_GATEWAY_PORT;
  const running = await waitForPort(host, port, 2000, 200);
  const url = gatewayUrl || `http://${host}:${port}`;
  if (running && !gatewayUrl) gatewayUrl = url;
  // 清理失效的 PID 文件（进程已死但端口也没响应）
  if (!running && !isGatewayPidAlive()) clearGatewayPid();
  rebuildTrayMenu(running);
  return { running, url };
});

ipcMain.handle('app:version', () => app.getVersion());

// ── P2.2 开机自启 ──────────────────────────────────────────────────────────
ipcMain.handle('app:autostart-get', () => {
  try {
    if (!canManageAutostart()) return { enabled: false, supported: false };
    return { enabled: app.getLoginItemSettings().openAtLogin };
  } catch {
    return { enabled: false, supported: false };
  }
});

ipcMain.handle('app:autostart-set', (_, enabled) => {
  try {
    if (!canManageAutostart()) {
      return { ok: false, message: '当前仅支持已打包应用设置开机自启。' };
    }
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    const settings = loadSettings();
    saveSettings({ ...settings, autoStart: Boolean(enabled) });
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err.message };
  }
});

// ── P2.1 托盘最小化设置 ────────────────────────────────────────────────────
ipcMain.handle('app:minimize-to-tray-set', (_, enabled) => {
  minimizeToTray = Boolean(enabled);
  const settings = loadSettings();
  saveSettings({ ...settings, minimizeToTray: minimizeToTray });
  return { ok: true };
});

// ── 外部链接 ───────────────────────────────────────────────────────────────
ipcMain.handle('shell:open-external', (_, url) => {
  if (typeof url === 'string' && /^https?:\/\//.test(url)) {
    shell.openExternal(url);
  }
});

ipcMain.handle('clipboard:copy', (_, text) => {
  clipboard.writeText(String(text || ''));
  return { ok: true };
});

// ── 插件市场 ───────────────────────────────────────────────────────────────
function getMarketplacePath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'plugin-marketplace.json')
    : path.join(__dirname, '../../resources/plugin-marketplace.json');
}

function readMarketplaceCatalog() {
  const raw = fs.readFileSync(getMarketplacePath(), 'utf8');
  return JSON.parse(raw);
}

const DEFAULT_FREEOPEN_SERVER_URL = String(process.env.FREEOPEN_SERVER_URL || 'https://leo.aitradehk.com').trim() || 'https://leo.aitradehk.com';

function normalizeServerUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return DEFAULT_FREEOPEN_SERVER_URL;
  const normalized = raw.endsWith('/') ? raw.slice(0, -1) : raw;
  try {
    const parsed = new URL(normalized);
    if (!/^https?:$/.test(parsed.protocol)) return DEFAULT_FREEOPEN_SERVER_URL;
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return DEFAULT_FREEOPEN_SERVER_URL;
  }
}

function getAuthServerUrl(state = null) {
  const source = state && typeof state === 'object' ? state : readAuthState();
  return normalizeServerUrl(source.serverUrl || DEFAULT_FREEOPEN_SERVER_URL);
}

function toServerErrorMessage(err, fallback = '请求失败') {
  if (!err) return fallback;
  if (typeof err.serverMessage === 'string' && err.serverMessage.trim()) return err.serverMessage;
  if (typeof err.message === 'string' && err.message.trim()) return err.message;
  return fallback;
}

async function requestServerJson({ serverUrl, apiPath, method = 'GET', token = '', body = null, timeoutMs = 15000 }) {
  const baseUrl = normalizeServerUrl(serverUrl);
  const requestUrl = `${baseUrl}${apiPath}`;
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(requestUrl, {
      method,
      headers,
      body: body == null ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });

    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      error.serverMessage = data && typeof data.error === 'string' ? data.error : '';
      throw error;
    }

    return data;
  } finally {
    clearTimeout(timer);
  }
}

function getSkillInstallRoot() {
  const codexHome = String(process.env.CODEX_HOME || '').trim();
  const base = codexHome || path.join(app.getPath('home'), '.codex');
  return path.join(base, 'skills');
}

function isSkillInstalled(skillId, skillName) {
  return _isSkillInstalled(skillId, skillName, getSkillInstallRoot());
}

function enrichSkillMarket(skillMarket) {
  return _enrichSkillMarket(skillMarket, getSkillInstallRoot());
}

// ── awesome-openclaw-skills（由 server 端抓取） ────────────────────────────────
async function fetchAwesomeSkillsFromServer(serverUrl) {
  const data = await requestServerJson({
    serverUrl,
    apiPath: '/api/marketplace/awesome-skills',
    timeoutMs: 20000
  });
  return Array.isArray(data && data.sections) ? data.sections : [];
}

async function downloadToFile(url, dest) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000); // 2分钟超时
  const settings = loadSettings();
  const proxyUrl = getProxyUrl(url, settings);

  const fetchOptions = {
    redirect: 'follow',
    signal: controller.signal,
    headers: {
      'User-Agent': `freeOpen/${app.getVersion()}`,
      'Accept': 'application/octet-stream,application/json;q=0.9,*/*;q=0.8',
    },
  };
  if (proxyUrl) {
    try {
      const { ProxyAgent } = require('undici');
      fetchOptions.dispatcher = new ProxyAgent(proxyUrl);
    } catch {
      // undici 不可用时忽略，继续直连
    }
  }

  try {
    const response = await fetch(url, fetchOptions);
    if (!response.ok) {
      throw new Error(`下载失败（HTTP ${response.status}）`);
    }
    const arrayBuffer = await response.arrayBuffer();
    fs.writeFileSync(dest, Buffer.from(arrayBuffer));
  } finally {
    clearTimeout(timer);
  }
}

// 进程级别的 Skill 仓库解压缓存，同一 URL 只下载解压一次
const _skillRepoExtractCache = new Map(); // archiveUrl → extractRoot

async function getOrExtractSkillRepo(archiveUrl) {
  if (_skillRepoExtractCache.has(archiveUrl)) {
    return _skillRepoExtractCache.get(archiveUrl);
  }
  const cacheRoot = await fs.promises.mkdtemp(path.join(app.getPath('temp'), 'openinstall-skill-cache-'));
  const archivePath = path.join(cacheRoot, 'repo.tgz');
  const extractRoot = path.join(cacheRoot, 'extract');
  try {
    await fs.promises.mkdir(extractRoot, { recursive: true });
    await downloadToFile(archiveUrl, archivePath);
    await tar.x({ file: archivePath, cwd: extractRoot });
    _skillRepoExtractCache.set(archiveUrl, extractRoot);
    return extractRoot;
  } catch (err) {
    await fs.promises.rm(cacheRoot, { recursive: true, force: true });
    throw err;
  }
}

async function installSkillFromCatalogEntry(skillEntry) {
  const skillId = String((skillEntry && skillEntry.id) || '').trim();
  const skillName = String((skillEntry && skillEntry.name) || '').trim();
  const repoUrl = String((skillEntry && skillEntry.repoUrl) || '').trim();
  const dirName = resolveSkillDirName(skillId, skillName);
  if (!skillId || !skillName || !repoUrl || !dirName) {
    throw new Error('Skill 信息不完整，无法安装。');
  }
  if (isSkillInstalled(skillId, skillName)) {
    return { ok: true, skillId, name: skillName, alreadyInstalled: true };
  }
  const repoMeta = parseGithubSkillUrl(repoUrl);
  if (!repoMeta) {
    throw new Error('当前仅支持 GitHub 仓库链接的一键安装。');
  }

  const archiveUrl = repoMeta.branch
    ? `https://codeload.github.com/${repoMeta.owner}/${repoMeta.repo}/tar.gz/refs/heads/${repoMeta.branch}`
    : `https://github.com/${repoMeta.owner}/${repoMeta.repo}/archive/HEAD.tar.gz`;

  sendLog(`正在下载 ${repoMeta.owner}/${repoMeta.repo}…`);
  const extractRoot = await getOrExtractSkillRepo(archiveUrl);

  const extractedDirs = (await fs.promises.readdir(extractRoot, { withFileTypes: true })).filter((entry) => entry.isDirectory());
  if (extractedDirs.length === 0) {
    throw new Error('Skill 包下载成功但解压目录为空。');
  }

  const repoRoot = path.join(extractRoot, extractedDirs[0].name);
  const sourceDir = repoMeta.subPath ? path.join(repoRoot, repoMeta.subPath) : repoRoot;
  const sourceSkillFile = path.join(sourceDir, 'SKILL.md');
  if (!fs.existsSync(sourceSkillFile)) {
    throw new Error('未在仓库路径中找到 SKILL.md。');
  }

  const skillRoot = getSkillInstallRoot();
  const finalDir = path.join(skillRoot, dirName);
  const stagingDir = path.join(skillRoot, `${dirName}.tmp-${Date.now()}`);

  await fs.promises.mkdir(skillRoot, { recursive: true });
  await fs.promises.rm(stagingDir, { recursive: true, force: true });
  await fs.promises.cp(sourceDir, stagingDir, { recursive: true });
  await fs.promises.rm(finalDir, { recursive: true, force: true });
  await fs.promises.rename(stagingDir, finalDir);

  return {
    ok: true,
    skillId,
    name: skillName,
    path: finalDir
  };
}

async function getMarketplaceCatalogFromServer(state, localPlugins = []) {
  const token = String(state && state.token || '').trim();
  const serverUrl = getAuthServerUrl(state);

  if (!token) {
    return {
      authRequired: true,
      serverUrl,
      message: '请先登录后访问插件市场。',
    };
  }

  const [pluginResp, skillResp] = await Promise.all([
    requestServerJson({ serverUrl, apiPath: '/api/marketplace/plugins', token }),
    requestServerJson({ serverUrl, apiPath: '/api/marketplace/skills', token }),
  ]);

  const installedById = new Map((Array.isArray(localPlugins) ? localPlugins : []).map((plugin) => [plugin.id, plugin]));
  const rawPlugins = Array.isArray(pluginResp && pluginResp.plugins) ? pluginResp.plugins : [];
  const plugins = rawPlugins.map((plugin) => {
    const local = installedById.get(plugin.id);
    return {
      id: String(plugin.id || ''),
      name: String(plugin.name || ''),
      description: String(plugin.description || ''),
      category: String(plugin.category || 'all'),
      version: String(plugin.version || ''),
      author: String(plugin.author || ''),
      license: String(plugin.license || ''),
      githubUrl: plugin.githubUrl ? String(plugin.githubUrl) : '',
      npmPackage: plugin.npmPackage ? String(plugin.npmPackage) : '',
      icon: plugin.icon ? String(plugin.icon) : '',
      tags: Array.isArray(plugin.tags) ? plugin.tags.map((tag) => String(tag)) : [],
      source: String(plugin.source || 'community'),
      bundled: Boolean(plugin.bundled),
      installed: Boolean(local),
      installedVersion: local ? String(local.version || '') : '',
    };
  });

  const rawCategories = Array.isArray(pluginResp && pluginResp.categories) ? pluginResp.categories : [];
  const categories = rawCategories
    .map((category) => ({
      id: String(category && category.id || '').trim(),
      name: String(category && category.name || '').trim(),
    }))
    .filter((category) => category.id && category.name);
  if (!categories.some((category) => category.id === 'all')) {
    categories.unshift({ id: 'all', name: '全部' });
  }

  const rawSkills = Array.isArray(skillResp && skillResp.skills) ? skillResp.skills : [];
  const skillSection = {
    id: 'community-skills',
    name: '社区 Skills',
    description: '来自 freeopen-server',
    skills: rawSkills.map((skill) => {
      const skillId = String(skill && skill.id || '');
      const skillName = String(skill && skill.name || skillId);
      const repoUrl = String(skill && skill.githubUrl || '');
      return {
        id: skillId,
        name: skillName,
        description: String(skill && (skill.description || skill.readmeExcerpt) || ''),
        tags: Array.isArray(skill && skill.tags) ? skill.tags.map((tag) => String(tag)) : [],
        source: String(skill && skill.source || 'github'),
        repoUrl,
        level: '',
        maintainers: skill && skill.author ? [String(skill.author)] : [],
        installed: isSkillInstalled(skillId, skillName),
        installable: Boolean(repoUrl),
      };
    }),
  };

  return {
    version: String(pluginResp && pluginResp.version || '1'),
    categories,
    plugins,
    skillMarket: {
      sections: skillSection.skills.length > 0 ? [skillSection] : [],
    },
    source: 'server',
    serverUrl,
  };
}

ipcMain.handle('marketplace:get', async () => {
  try {
    const manager = ensurePluginManager();
    const localPlugins = manager.getPluginSummaries();
    const localMap = new Map(localPlugins.map((p) => [p.id, p]));
    const authState = readAuthState();
    let catalog = null;
    let serverError = '';
    let authRequired = false;

    try {
      catalog = await getMarketplaceCatalogFromServer(authState, localPlugins);
      if (catalog && catalog.authRequired) {
        authRequired = true;
        serverError = catalog.message || '';
        catalog = readMarketplaceCatalog();
      }
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) {
        authRequired = true;
        const nextState = { ...authState };
        delete nextState.token;
        delete nextState.user;
        writeAuthState(nextState);
        serverError = toServerErrorMessage(err, '登录已过期，请重新登录。');
        catalog = readMarketplaceCatalog();
      } else {
        serverError = toServerErrorMessage(err, '无法连接插件市场服务。');
        catalog = readMarketplaceCatalog();
      }
    }

    const enrich = (p) => ({
      ...p,
      installed: localMap.has(p.id),
      installedVersion: localMap.get(p.id) ? localMap.get(p.id).version : undefined
    });

    // 未登录时只显示已安装插件，不展示远端目录
    const mergedCatalogPlugins = authRequired ? [] : [
      ...(catalog.plugins || []).map(enrich),
      ...(catalog.communityPlugins || []).map((p) => ({ ...enrich(p), source: 'community' }))
    ];
    const existingIds = new Set(mergedCatalogPlugins.map((plugin) => String(plugin && plugin.id || '').trim()).filter(Boolean));

    // 将”已安装但不在市场目录中的插件”补充到市场，确保用户可见。
    const extraInstalledPlugins = localPlugins
      .filter((plugin) => plugin && plugin.id && !existingIds.has(String(plugin.id)))
      .map((plugin) => {
        const isBundled = plugin.source === 'bundled';
        const tags = [
          isBundled ? '内置' : '本地安装',
          plugin.enabled ? '已启用' : '已禁用'
        ];
        if (plugin.loadError) tags.push('加载异常');
        return {
          id: plugin.id,
          name: plugin.name || plugin.id,
          description: plugin.loadError
            ? `插件加载异常：${plugin.loadError}`
            : '本地已安装插件（未收录在当前市场目录）。',
          category: 'all',
          version: plugin.version || '',
          source: 'installed-local',
          installed: true,
          installedVersion: plugin.version || '',
          bundled: isBundled,
          installable: false,
          enabled: Boolean(plugin.enabled),
          loadError: plugin.loadError || '',
          tags
        };
      });

    catalog.plugins = [...mergedCatalogPlugins, ...extraInstalledPlugins];
    catalog.skillMarket = enrichSkillMarket(catalog.skillMarket);
    delete catalog.communityPlugins;
    if (serverError) catalog.error = serverError;
    catalog.authRequired = authRequired;
    catalog.serverUrl = getAuthServerUrl(authState);

    // 始终加载 awesome-openclaw-skills 精选列表（公开内容，无需登录）
    try {
      const awesomeSections = await fetchAwesomeSkillsFromServer(getAuthServerUrl(authState));
      const enrichedAwesome = awesomeSections.map((section) => ({
        ...section,
        skills: section.skills.map((skill) => ({
          ...skill,
          installed: isSkillInstalled(skill.id, skill.name),
          installable: Boolean(skill.repoUrl)
        }))
      }));

      const existingSkillSections = Array.isArray(catalog.skillMarket && catalog.skillMarket.sections)
        ? catalog.skillMarket.sections
        : [];
      catalog.skillMarket = {
        ...catalog.skillMarket,
        sections: [...existingSkillSections, ...enrichedAwesome]
      };

      // 将精选分类追加到 categories
      if (!Array.isArray(catalog.categories)) catalog.categories = [{ id: 'all', name: '全部' }];
      const existingCatIds = new Set(catalog.categories.map((c) => c.id));
      for (const section of enrichedAwesome) {
        if (!existingCatIds.has(section.id)) {
          catalog.categories.push({ id: section.id, name: section.name });
          existingCatIds.add(section.id);
        }
      }
    } catch (err) {
      sendLog(`精选 Skills 加载失败：${err.message}`);
    }

    return catalog;
  } catch (err) {
    return { version: '1', categories: [], plugins: [], skillMarket: { sections: [] }, error: err.message };
  }
});

// 一键安装社区插件（从 npm 注册表下载）
ipcMain.handle('marketplace:install-community', async (_, { npmPackage, pluginId }) => {
  if (!npmPackage || typeof npmPackage !== 'string') {
    return { ok: false, message: '无效的 npm 包名。' };
  }
  const pluginsDir = getInstalledPluginsDir();
  const settings = loadSettings();
  sendLog(`正在从 npm 安装社区插件 ${npmPackage}…`);
  try {
    const result = await installCommunityPlugin(npmPackage, pluginsDir, settings);
    ensurePluginManager();
    sendLog(`社区插件 ${npmPackage} 已安装 v${result.version}。`);
    reportInstallEvent('plugin', { plugin_id: pluginId || result.pluginId, plugin_version: result.version });
    return { ok: true, pluginId: result.pluginId, version: result.version };
  } catch (err) {
    const message = `安装失败：${err.message}`;
    sendLog(message);
    return { ok: false, message };
  }
});

// 一键安装 Skill（写入 $CODEX_HOME/skills 或 ~/.codex/skills）
ipcMain.handle('marketplace:install-skill', async (_, { skillId, name, repoUrl }) => {
  const id = String(skillId || '').trim();
  if (!id) {
    return { ok: false, message: '无效的 Skill ID。' };
  }

  try {
    let skillEntry = null;

    // 优先使用渲染侧传入的完整数据（适用于动态加载的 awesome skills，无需登录即可安装）
    const incomingName = String(name || '').trim();
    const incomingRepoUrl = String(repoUrl || '').trim();
    if (incomingName && incomingRepoUrl) {
      skillEntry = { id, name: incomingName, repoUrl: incomingRepoUrl };
    }

    // 其次从后端获取 Skill 详情（兼容服务端动态技能列表）
    if (!skillEntry) {
      const authState = readAuthState();
      const token = String(authState.token || '').trim();
      if (token) {
        try {
          const detail = await requestServerJson({
            serverUrl: getAuthServerUrl(authState),
            apiPath: `/api/marketplace/skills/${encodeURIComponent(id)}`,
            token
          });
          if (detail && detail.id) {
            skillEntry = {
              id: String(detail.id),
              name: String(detail.name || detail.id),
              repoUrl: String(detail.githubUrl || '')
            };
          }
        } catch (err) {
          if (!(err && err.status === 404)) {
            sendLog(`Skill 详情拉取失败（${id}）：${toServerErrorMessage(err, '未知错误')}，尝试使用本地目录。`);
          }
        }
      }
    }

    // 兜底：读取本地 marketplace 目录
    if (!skillEntry) {
      const catalog = readMarketplaceCatalog();
      skillEntry = listCatalogSkills(catalog).find((item) => String(item.id || '').trim() === id) || null;
    }

    // 再兜底：匹配精选 awesome skills（避免旧版前端仅传 skillId 时无法安装）
    if (!skillEntry) {
      try {
        const awesomeSections = await fetchAwesomeSkillsFromServer(getAuthServerUrl(readAuthState()));
        const awesomeSkills = Array.isArray(awesomeSections)
          ? awesomeSections.flatMap((section) => (Array.isArray(section && section.skills) ? section.skills : []))
          : [];
        const matched = awesomeSkills.find((item) => String(item && item.id || '').trim() === id);
        if (matched) {
          skillEntry = {
            id: String(matched.id || id),
            name: String(matched.name || matched.id || id),
            repoUrl: String(matched.repoUrl || '')
          };
        }
      } catch (err) {
        sendLog(`精选 Skill 匹配失败（${id}）：${err.message || '未知错误'}`);
      }
    }

    if (!skillEntry) {
      return { ok: false, message: `未找到 Skill：${id}` };
    }

    sendLog(`正在安装 Skill：${skillEntry.name}…`);
    const result = await installSkillFromCatalogEntry(skillEntry);
    if (result.alreadyInstalled) {
      sendLog(`Skill ${skillEntry.name} 已安装，跳过。`);
      return { ok: true, skillId: id, name: skillEntry.name, alreadyInstalled: true };
    }

    sendLog(`Skill ${skillEntry.name} 安装完成。`);
    reportInstallEvent('skill', { skill_id: id, skill_name: skillEntry.name });
    return { ok: true, skillId: id, name: skillEntry.name, path: result.path || '' };
  } catch (err) {
    const message = `安装失败：${err.message || '未知错误'}`;
    sendLog(`Skill ${id} 安装失败：${err.message || '未知错误'}`);
    return { ok: false, message };
  }
});

// ── 用户认证（JWT token + 后端服务 URL）────────────────────────────────────
const AUTH_FILE = 'auth-state.json';

function getAuthFilePath() {
  return path.join(app.getPath('userData'), AUTH_FILE);
}

function readAuthState() {
  try {
    const raw = fs.readFileSync(getAuthFilePath(), 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function writeAuthState(state) {
  fs.writeFileSync(getAuthFilePath(), JSON.stringify(state, null, 2));
}

// ── 安装统计上报 ──────────────────────────────────────────────────────────────

function getOrCreateDeviceId() {
  const state = readAuthState();
  if (state.deviceId) return state.deviceId;
  const { randomUUID } = require('crypto');
  const id = randomUUID();
  state.deviceId = id;
  writeAuthState(state);
  return id;
}

// 上报安装事件到后端（非阻塞，失败静默忽略）
function reportInstallEvent(eventType, extra = {}) {
  try {
    const os = require('os');
    const state = readAuthState();
    const serverUrl = getAuthServerUrl(state);
    const headers = { 'Content-Type': 'application/json' };
    if (state.token) headers['Authorization'] = `Bearer ${state.token}`;
    fetch(`${serverUrl}/api/stats/install`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        event_type: eventType,
        device_id: getOrCreateDeviceId(),
        app_version: app.getVersion(),
        platform: process.platform,
        arch: process.arch,
        os_version: os.release(),
        locale: app.getLocale(),
        ...extra,
      }),
    }).catch(() => {});
  } catch {}
}

ipcMain.handle('auth:getToken', () => readAuthState().token || null);

ipcMain.handle('auth:setToken', (_, token) => {
  const state = readAuthState();
  state.token = String(token || '').trim();
  writeAuthState(state);
  return { ok: true };
});

ipcMain.handle('auth:clearToken', () => {
  const state = readAuthState();
  delete state.token;
  delete state.user;
  writeAuthState(state);
  return { ok: true };
});

ipcMain.handle('auth:getServerUrl', () => getAuthServerUrl(readAuthState()));

ipcMain.handle('auth:setServerUrl', (_, url) => {
  const state = readAuthState();
  state.serverUrl = normalizeServerUrl(url);
  writeAuthState(state);
  return { ok: true, serverUrl: state.serverUrl };
});

ipcMain.handle('auth:register', async (_, payload = {}) => {
  const username = String(payload && payload.username || '').trim();
  const email = String(payload && payload.email || '').trim();
  const password = String(payload && payload.password || '');
  const serverUrl = normalizeServerUrl(payload && payload.serverUrl);

  if (!username || !email || !password) {
    return { ok: false, message: '用户名、邮箱和密码均为必填项。' };
  }

  try {
    const data = await requestServerJson({
      serverUrl,
      apiPath: '/api/auth/register',
      method: 'POST',
      body: { username, email, password }
    });
    const state = readAuthState();
    state.serverUrl = serverUrl;
    if (data && data.token) state.token = String(data.token);
    if (data && data.user) state.user = data.user;
    writeAuthState(state);
    return { ok: true, token: data && data.token ? String(data.token) : '', user: data && data.user ? data.user : null };
  } catch (err) {
    return { ok: false, message: toServerErrorMessage(err, '注册失败。') };
  }
});

ipcMain.handle('auth:login', async (_, payload = {}) => {
  const email = String(payload && payload.email || '').trim();
  const password = String(payload && payload.password || '');
  const serverUrl = normalizeServerUrl(payload && payload.serverUrl);

  if (!email || !password) {
    return { ok: false, message: '邮箱和密码均为必填项。' };
  }

  try {
    const data = await requestServerJson({
      serverUrl,
      apiPath: '/api/auth/login',
      method: 'POST',
      body: { email, password }
    });
    const state = readAuthState();
    state.serverUrl = serverUrl;
    if (data && data.token) state.token = String(data.token);
    if (data && data.user) state.user = data.user;
    writeAuthState(state);
    return { ok: true, token: data && data.token ? String(data.token) : '', user: data && data.user ? data.user : null };
  } catch (err) {
    return { ok: false, message: toServerErrorMessage(err, '登录失败。') };
  }
});

ipcMain.handle('auth:me', async () => {
  const state = readAuthState();
  const token = String(state.token || '').trim();
  const serverUrl = getAuthServerUrl(state);

  if (!token) {
    return { ok: false, code: 'UNAUTHORIZED', message: '未登录。' };
  }

  try {
    const user = await requestServerJson({
      serverUrl,
      apiPath: '/api/auth/me',
      token
    });
    state.user = user;
    writeAuthState(state);
    return { ok: true, user };
  } catch (err) {
    if (err && (err.status === 401 || err.status === 403)) {
      delete state.token;
      delete state.user;
      writeAuthState(state);
      return { ok: false, code: 'UNAUTHORIZED', message: toServerErrorMessage(err, '登录已失效，请重新登录。') };
    }
    return { ok: false, code: 'REQUEST_FAILED', message: toServerErrorMessage(err, '获取用户信息失败。') };
  }
});

// ── 空闲状态结束时重置 Gateway URL（若 start 失败） ───────────────────────
// 通过 onState idle 重置（在 sendState({ status: 'idle' }) 之前已处理）

app.on('before-quit', () => {
  quittingForInstallerUpdate = true;
  app.isQuitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
