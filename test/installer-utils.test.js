const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { buildRepairCommand, extractCommands } = require('../src/main/command-resolution');
const { createRedirectDownloadArgs } = require('../src/main/download-utils');
const { toHumanError } = require('../src/main/error-map');
const {
  semverLt,
  normalizeUpdateSourceInput,
  toProviderBaseUrl,
  getInstallerUpdateStatus
} = require('../src/main/installer-update');
const { PluginManager } = require('../src/main/plugin-manager');
const { validateManifest } = require('../src/main/plugin-validator');
const { isSensitiveKey, maskValue } = require('../src/main/redaction');

test('extractCommands parses command names from help output', () => {
  const commands = extractCommands(`
Usage: openclaw [options] [command]

Commands:
  start      Start the app
  doctor     Diagnose installation
  gateway    Manage gateway
`);

  assert.deepEqual(Array.from(commands), ['start', 'doctor', 'gateway']);
});

test('buildRepairCommand prefers doctor --repair when supported', () => {
  const commands = new Set(['doctor']);
  const result = buildRepairCommand(commands, 'doctor', 'Usage: openclaw doctor [options]\n  --repair  Repair installation');
  assert.deepEqual(result, {
    args: ['doctor', '--repair'],
    label: 'doctor --repair'
  });
});

test('buildRepairCommand falls back to doctor without --repair when unavailable', () => {
  const commands = new Set(['doctor']);
  const result = buildRepairCommand(commands, 'doctor', 'Usage: openclaw doctor [options]');
  assert.deepEqual(result, {
    args: ['doctor'],
    label: 'doctor'
  });
});

test('isSensitiveKey treats api keys as secrets', () => {
  assert.equal(isSensitiveKey('models.openai.apiKey'), true);
  assert.equal(isSensitiveKey('channels.feishu.accounts.main.appSecret'), true);
  assert.equal(isSensitiveKey('gateway.mode'), false);
});

test('maskValue redacts middle characters', () => {
  assert.equal(maskValue('sk-1234567890'), 'sk****90');
  assert.equal(maskValue('abc'), '****');
});

test('toHumanError reports bundled npm runtime issues clearly', () => {
  const human = toHumanError({ code: 'OPENCLAW_PM_NOT_FOUND', bundled: true });
  assert.equal(human.humanMessage, '安装失败：安装器缺少内置 npm 运行时，请重新下载安装包。');
});

test('toHumanError preserves dependency install stderr summary', () => {
  const human = toHumanError({
    code: 'OPENCLAW_DEP_INSTALL_FAILED',
    stderr: 'npm ERR! code E404\nnpm ERR! 404 Not Found - GET https://registry.npmjs.org/foo\n'
  });
  assert.match(human.humanMessage, /依赖安装失败/);
  assert.match(human.humanMessage, /404 Not Found/);
});

test('toHumanError detects Windows missing VS build tools via gyp find VS error', () => {
  const human = toHumanError({
    code: 'OPENCLAW_DEP_INSTALL_FAILED',
    detail: 'gyp ERR! find VS could not find any Visual Studio installation to use',
    stderr: [
      'gyp info it worked if it ends with ok',
      'gyp ERR! find VS',
      'gyp ERR! find VS msvs_version not set from command line or npm config',
      'gyp ERR! find VS VCINSTALLDIR not set, not running in VS Command Prompt',
      'gyp ERR! find VS could not find any Visual Studio installation to use',
      'gyp ERR! not ok'
    ].join('\n')
  });
  // 检测到缺少构建工具时，应告知用户安装 Visual Studio Build Tools
  assert.match(human.humanMessage, /Visual Studio Build Tools|构建工具/);
});

test('toHumanError detects Windows missing Python via gyp find Python error', () => {
  const human = toHumanError({
    code: 'OPENCLAW_DEP_INSTALL_FAILED',
    detail: 'gyp ERR! find Python Python is not found in PATH',
    stderr: 'gyp ERR! find Python\ngyp ERR! find Python Python is not found in PATH\n'
  });
  assert.match(human.humanMessage, /Visual Studio Build Tools|构建工具|Python/);
});

test('toHumanError detects Windows spawn cl.exe ENOENT error', () => {
  const human = toHumanError({
    code: 'OPENCLAW_DEP_INSTALL_FAILED',
    detail: 'spawn cl.exe ENOENT',
    stderr: 'gyp ERR! build error\ngyp ERR! stack Error: spawn cl.exe ENOENT\n'
  });
  assert.match(human.humanMessage, /构建工具|Visual Studio|ENOENT/);
});

test('toHumanError ENOENT condition does not false-positive on HTTP 404 Not Found', () => {
  // "404 Not Found" 不应触发 Windows 构建工具错误提示
  const human = toHumanError({
    code: 'OPENCLAW_DEP_INSTALL_FAILED',
    detail: '404 Not Found - GET https://registry.npmjs.org/foo',
    stderr: 'npm ERR! code E404\nnpm ERR! 404 Not Found - GET https://registry.npmjs.org/foo\n'
  });
  assert.match(human.humanMessage, /依赖安装失败/);
  assert.equal(human.humanMessage.includes('Visual Studio'), false);
  assert.equal(human.humanMessage.includes('构建工具'), false);
});

test('toHumanError reports OPENCLAW_WIN_BUILD_TOOLS_MISSING with download link', () => {
  const human = toHumanError({ code: 'OPENCLAW_WIN_BUILD_TOOLS_MISSING' });
  assert.match(human.humanMessage, /winget/);
  assert.match(human.humanMessage, /Visual Studio Build Tools|vs_buildtools/);
  assert.match(human.humanMessage, /Python 3/);
});

test('toHumanError detects xcode-select in detail and gives install instruction', () => {
  // 复现用户遇到的真实错误：npm 在编译原生模块时因缺少 Xcode CLT 失败，
  // 最后一行 stderr 是 "See `man xcode-select` for more details."
  const human = toHumanError({
    code: 'OPENCLAW_DEP_INSTALL_FAILED',
    detail: 'See `man xcode-select` for more details.',
    stderr: 'xcode-select: error: tool \'xcodebuild\' requires Xcode\nSee `man xcode-select` for more details.'
  });
  assert.match(human.humanMessage, /xcode-select --install/);
  assert.match(human.humanMessage, /Xcode 命令行工具/);
  // xcode 错误时不应再把原始 detail 追加到消息末尾（避免产生中英文混排的困惑信息）
  assert.equal(human.humanMessage.includes('详情：'), false);
});

test('toHumanError detects xcode error in full stderr even when detail is not the last line', () => {
  // gyp 构建失败的场景：detail 可能是 "gyp ERR! build error"，stderr 包含 xcode-select
  const human = toHumanError({
    code: 'OPENCLAW_DEP_INSTALL_FAILED',
    detail: 'gyp ERR! build error',
    stderr: 'gyp info it worked if\ngyp ERR! build error\nxcode-select: error: tool not found\nSee `man xcode-select` for more details.'
  });
  assert.match(human.humanMessage, /xcode-select --install/);
});

test('toHumanError still shows detail for unrelated dep install failures', () => {
  // 普通网络错误仍然应该追加 detail
  const human = toHumanError({
    code: 'OPENCLAW_DEP_INSTALL_FAILED',
    detail: '404 Not Found',
    stderr: 'npm ERR! code E404\nnpm ERR! 404 Not Found\n'
  });
  assert.match(human.humanMessage, /依赖安装失败/);
  assert.match(human.humanMessage, /详情：/);
  assert.match(human.humanMessage, /404 Not Found/);
});

test('toHumanError explains bundled Node version mismatch for openclaw CLI', () => {
  const human = toHumanError({
    exitCode: 1,
    stderr: "import { enableCompileCache } from \"node:module\";\nThe requested module 'node:module' does not provide an export named 'enableCompileCache'"
  });
  assert.equal(human.humanMessage, '安装失败：安装器内置 Node.js 版本过低，无法运行当前 openclaw，请更新安装器后重试。');
});

test('createRedirectDownloadArgs preserves onProgress and increments redirect count', () => {
  const onLog = () => {};
  const onProgress = () => {};
  const integrity = { algo: 'sha512' };
  const args = createRedirectDownloadArgs('https://example.com/next.tgz', '/tmp/openclaw.tgz', onLog, integrity, onProgress, 2);

  assert.equal(args[0], 'https://example.com/next.tgz');
  assert.equal(args[1], '/tmp/openclaw.tgz');
  assert.equal(args[2], onLog);
  assert.equal(args[3], integrity);
  assert.equal(args[4], onProgress);
  assert.equal(args[5], 3);
});

test('semverLt compares installer versions correctly', () => {
  assert.equal(semverLt('0.1.0', '0.2.0'), true);
  assert.equal(semverLt('1.2.3', '1.2.3'), false);
  assert.equal(semverLt('1.10.0', '1.2.0'), false);
});

test('normalizeUpdateSourceInput accepts bare domain', () => {
  assert.equal(
    normalizeUpdateSourceInput('down.aitradehk.com'),
    'https://down.aitradehk.com'
  );
});

test('toProviderBaseUrl supports domain-only input', () => {
  const feedUrl = toProviderBaseUrl('down.aitradehk.com');
  assert.equal(feedUrl, 'https://down.aitradehk.com/');
});

test('toProviderBaseUrl maps legacy json manifest url to directory', () => {
  const feedUrl = toProviderBaseUrl('https://example.com/openclaw-installer-update.json');
  assert.equal(feedUrl, 'https://example.com/');
});

test('validateManifest accepts bundled plugin manifests', () => {
  const manifest = validateManifest(require('../plugins/bundled/feishu/plugin.json'));
  assert.equal(manifest.id, 'com.openclaw.feishu');
  assert.equal(manifest.contributes.panels[0].slot, 'config.panel');
  assert.equal(manifest.update.packageUrl, '');
});

test('PluginManager discovers bundled plugin panels', () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();
  const panels = manager.getPanels('config.panel');
  const pluginIds = new Set(panels.map((panel) => panel.pluginId));
  const expected = [
    'com.openclaw.ai-providers',
    'com.openclaw.feishu',
    'com.openclaw.telegram',
    'com.openclaw.discord',
    'com.openclaw.dingtalk'
  ];
  for (const pluginId of expected) {
    assert.equal(pluginIds.has(pluginId), true);
  }
  assert.equal(panels.length >= expected.length, true);
  const summaries = manager.getPluginSummaries();
  const aiSummary = summaries.find((item) => item.id === 'com.openclaw.ai-providers');
  assert.equal(Boolean(aiSummary), true);
  assert.equal(aiSummary.source, 'bundled');
});

test('bundled feishu plugin maps payload to config items', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();

  const calls = [];
  const host = {
    log: () => {},
    setPluginState: () => {},
    applyConfig: async (items) => {
      calls.push(items);
      return { ok: true };
    }
  };

  const result = await manager.runAction('com.openclaw.feishu', 'apply', {
    enabled: true,
    account: 'main',
    appId: 'cli_xxx',
    appSecret: 'secret',
    botName: 'bot',
    dmPolicy: 'pairing',
    domain: 'lark'
  }, host);

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0].key, 'channels.feishu.enabled');
  assert.equal(calls[0][1].key, 'channels.feishu.appId');
  assert.equal(calls[0][2].key, 'channels.feishu.appSecret');
});

test('bundled feishu plugin approves pairing code via openclaw command', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();

  const calls = [];
  const host = {
    log: () => {},
    runOpenclaw: async (args) => {
      calls.push(args);
      return { code: 0, output: 'ok' };
    }
  };

  const result = await manager.runAction('com.openclaw.feishu', 'approvePairing', {
    pairingCode: 'vqw5x2nv'
  }, host);

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ['pairing', 'approve', 'feishu', 'VQW5X2NV']);
});

test('bundled telegram plugin writes official botToken config key', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();

  const calls = [];
  const host = {
    log: () => {},
    applyConfig: async (items) => {
      calls.push(items);
      return { ok: true };
    }
  };

  const result = await manager.runAction('com.openclaw.telegram', 'apply', {
    botToken: '123:abc'
  }, host);

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].some((item) => item.key === 'channels.telegram.botToken'), true);
  assert.equal(calls[0].some((item) => item.key === 'channels.telegram.accounts.default.botToken'), true);
});

test('bundled telegram plugin approves pairing code via openclaw command', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();

  const calls = [];
  const host = {
    log: () => {},
    runOpenclaw: async (args) => {
      calls.push(args);
      return { code: 0, output: 'ok' };
    }
  };

  const result = await manager.runAction('com.openclaw.telegram', 'approvePairing', {
    pairingCode: 'vqw5x2nv'
  }, host);

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ['pairing', 'approve', 'telegram', 'VQW5X2NV']);
});

test('bundled telegram diagnostic accepts root botToken key', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();

  const host = {
    readConfig: async (key) => key === 'channels.telegram.botToken' ? '123:abc' : null
  };

  const result = await manager.runDiagnostic('com.openclaw.telegram', 'config', host);
  assert.equal(result.ok, true);
});

test('bundled discord plugin writes official token config key', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();

  const calls = [];
  const host = {
    log: () => {},
    applyConfig: async (items) => {
      calls.push(items);
      return { ok: true };
    }
  };

  const result = await manager.runAction('com.openclaw.discord', 'apply', {
    token: 'discord-bot-token'
  }, host);

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].some((item) => item.key === 'channels.discord.token'), true);
  assert.equal(calls[0].some((item) => item.key === 'channels.discord.accounts.default.token'), true);
});

test('bundled discord plugin approves pairing code via openclaw command', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();

  const calls = [];
  const host = {
    log: () => {},
    runOpenclaw: async (args) => {
      calls.push(args);
      return { code: 0, output: 'ok' };
    }
  };

  const result = await manager.runAction('com.openclaw.discord', 'approvePairing', {
    pairingCode: 'vqw5x2nv'
  }, host);

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ['pairing', 'approve', 'discord', 'VQW5X2NV']);
});

test('bundled discord diagnostic accepts root token key', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();

  const host = {
    readConfig: async (key) => key === 'channels.discord.token' ? 'discord-bot-token' : null
  };

  const result = await manager.runDiagnostic('com.openclaw.discord', 'config', host);
  assert.equal(result.ok, true);
});

test('PluginManager exposes plugin diagnostics', () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();
  const diagnostics = manager.getDiagnostics();
  const pluginIds = new Set(diagnostics.map((item) => item.pluginId));
  const expected = [
    'com.openclaw.ai-providers',
    'com.openclaw.feishu',
    'com.openclaw.telegram',
    'com.openclaw.discord',
    'com.openclaw.dingtalk'
  ];
  for (const pluginId of expected) {
    assert.equal(pluginIds.has(pluginId), true);
  }
});

test('bundled ai provider diagnostic uses plugin state and config reader', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();
  manager.updatePluginState('com.openclaw.ai-providers', {
    lastProvider: 'openai'
  });

  const host = {
    readConfig: async (key) => key === 'models.providers.openai.apiKey' ? 'sk-test' : null,
    getPluginState: (pluginId) => manager.getPluginState(pluginId)
  };

  const result = await manager.runDiagnostic('com.openclaw.ai-providers', 'config', host);
  assert.equal(result.ok, true);
  assert.match(result.message, /API Key 已配置/);
});

test('bundled ai provider prefers modern models.providers keys', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();

  const calls = [];
  const host = {
    log: () => {},
    setPluginState: () => {},
    applyConfig: async (items) => {
      calls.push(items);
      return { ok: true };
    }
  };

  const result = await manager.runAction('com.openclaw.ai-providers', 'apply', {
    provider: 'deepseek',
    apiKey: 'sk-test',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat'
  }, host);

  assert.equal(result.ok, true);
  assert.equal(result.compatibilityMode, 'modern');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0].key, 'models.providers.deepseek');
  assert.equal(calls[0][0].type, 'json');
});

test('bundled ai provider falls back to openai keys for deepseek on old openclaw', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();

  const calls = [];
  const host = {
    log: () => {},
    setPluginState: () => {},
    applyConfig: async (items) => {
      calls.push(items);
      if (calls.length === 1) {
        return { ok: false, message: '配置 models.providers.deepseek 设置失败。' };
      }
      if (calls.length === 2) {
        return { ok: false, message: '配置 models.deepseek.apiKey 设置失败。' };
      }
      return { ok: true };
    }
  };

  const result = await manager.runAction('com.openclaw.ai-providers', 'apply', {
    provider: 'deepseek',
    apiKey: 'sk-test',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat'
  }, host);

  assert.equal(result.ok, true);
  assert.equal(result.compatibilityMode, 'openai');
  assert.equal(calls.length, 3);
  assert.equal(calls[0][0].key, 'models.providers.deepseek');
  assert.equal(calls[1].some((item) => item.key === 'models.deepseek.apiKey'), true);
  assert.equal(calls[2].some((item) => item.key === 'models.openai.apiKey'), true);
});

test('bundled ai provider diagnostic accepts deepseek openai-compat key', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();
  manager.updatePluginState('com.openclaw.ai-providers', {
    lastProvider: 'deepseek'
  });

  const host = {
    readConfig: async (key) => key === 'models.openai.apiKey' ? 'sk-test' : null,
    getPluginState: (pluginId) => manager.getPluginState(pluginId)
  };

  const result = await manager.runDiagnostic('com.openclaw.ai-providers', 'config', host);
  assert.equal(result.ok, true);
  assert.match(result.message, /OpenAI 兼容键/);
});

test('bundled ai provider diagnostic accepts modern deepseek key', async () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();
  manager.updatePluginState('com.openclaw.ai-providers', {
    lastProvider: 'deepseek'
  });

  const host = {
    readConfig: async (key) => key === 'models.providers.deepseek.apiKey' ? 'sk-test' : null,
    getPluginState: (pluginId) => manager.getPluginState(pluginId)
  };

  const result = await manager.runDiagnostic('com.openclaw.ai-providers', 'config', host);
  assert.equal(result.ok, true);
  assert.match(result.message, /API Key 已配置/);
});

// ── installer-update: semverLt edge cases ────────────────────────────────────

test('semverLt handles v-prefixed version strings', () => {
  assert.equal(semverLt('v0.1.0', 'v0.2.0'), true);
  assert.equal(semverLt('v1.0.0', 'v1.0.0'), false);
  assert.equal(semverLt('v2.0.0', 'v1.9.9'), false);
});

test('semverLt compares patch versions correctly', () => {
  assert.equal(semverLt('1.0.0', '1.0.1'), true);
  assert.equal(semverLt('1.0.1', '1.0.0'), false);
  assert.equal(semverLt('0.0.1', '0.0.2'), true);
});

test('semverLt handles partial version strings', () => {
  assert.equal(semverLt('1', '1.1'), true);
  assert.equal(semverLt('1.1', '1'), false);
  assert.equal(semverLt('1', '1'), false);
});

test('semverLt treats missing segments as 0', () => {
  assert.equal(semverLt('1.0', '1.0.1'), true);
  assert.equal(semverLt('1.0.0', '1.0'), false);
});

test('semverLt treats empty or non-string version as 0.0.0', () => {
  assert.equal(semverLt('', '0.0.1'), true);
  assert.equal(semverLt('0.0.1', ''), false);
  assert.equal(semverLt('', ''), false);
});

// ── installer-update: normalizeUpdateSourceInput edge cases ──────────────────

test('normalizeUpdateSourceInput returns empty for empty/null/undefined', () => {
  assert.equal(normalizeUpdateSourceInput(''), '');
  assert.equal(normalizeUpdateSourceInput(null), '');
  assert.equal(normalizeUpdateSourceInput(undefined), '');
});

test('normalizeUpdateSourceInput preserves full https URL unchanged', () => {
  const url = 'https://example.com/updates';
  assert.equal(normalizeUpdateSourceInput(url), url);
});

test('normalizeUpdateSourceInput preserves full http URL unchanged', () => {
  const url = 'http://internal.corp/updates';
  assert.equal(normalizeUpdateSourceInput(url), url);
});

test('normalizeUpdateSourceInput trims whitespace before normalizing', () => {
  assert.equal(normalizeUpdateSourceInput('  down.example.com  '), 'https://down.example.com');
});

test('normalizeUpdateSourceInput returns bare non-domain text as-is', () => {
  assert.equal(normalizeUpdateSourceInput('notadomain'), 'notadomain');
});

test('normalizeUpdateSourceInput preserves https URL with path', () => {
  const url = 'https://example.com/path/update.json';
  assert.equal(normalizeUpdateSourceInput(url), url);
});

// ── installer-update: toProviderBaseUrl edge cases ───────────────────────────

test('toProviderBaseUrl returns empty for empty input', () => {
  assert.equal(toProviderBaseUrl(''), '');
});

test('toProviderBaseUrl returns empty for invalid URL-like text', () => {
  assert.equal(toProviderBaseUrl('notadomain'), '');
});

test('toProviderBaseUrl rejects non-http protocols', () => {
  assert.equal(toProviderBaseUrl('ftp://example.com/updates'), '');
});

test('toProviderBaseUrl strips query string and hash', () => {
  assert.equal(toProviderBaseUrl('https://example.com/updates?foo=bar#section'), 'https://example.com/updates/');
});

test('toProviderBaseUrl adds trailing slash to URL without one', () => {
  assert.equal(toProviderBaseUrl('https://example.com/updates'), 'https://example.com/updates/');
});

test('toProviderBaseUrl keeps already-trailing-slash URL unchanged', () => {
  assert.equal(toProviderBaseUrl('https://example.com/updates/'), 'https://example.com/updates/');
});

test('toProviderBaseUrl maps .json manifest path to parent directory', () => {
  assert.equal(toProviderBaseUrl('https://example.com/sub/release.json'), 'https://example.com/sub/');
});

test('toProviderBaseUrl normalizes root-level json to base URL', () => {
  assert.equal(toProviderBaseUrl('https://example.com/update.json'), 'https://example.com/');
});

// ── installer-update: getInstallerUpdateStatus in non-Electron env ───────────

test('getInstallerUpdateStatus returns disabled status in non-Electron environment', async () => {
  const status = await getInstallerUpdateStatus({}, '0.1.0');
  assert.equal(status.enabled, false);
  assert.equal(status.hasUpdate, false);
  assert.equal(status.currentVersion, '0.1.0');
  assert.equal(status.latestVersion, null);
  assert.equal(typeof status.message, 'string');
  assert.ok(status.message.length > 0, 'disabled message should be non-empty');
});

test('getInstallerUpdateStatus preserves currentVersion in disabled status', async () => {
  const status = await getInstallerUpdateStatus({}, '1.2.3');
  assert.equal(status.currentVersion, '1.2.3');
  assert.equal(status.enabled, false);
});

test('getInstallerUpdateStatus disabled status has empty manifestUrl and downloadUrl', async () => {
  const status = await getInstallerUpdateStatus({}, '0.1.0');
  assert.equal(status.manifestUrl, '');
  assert.equal(status.downloadUrl, '');
  assert.equal(status.releaseNotes, '');
});
