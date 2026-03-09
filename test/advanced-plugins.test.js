const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { validateManifest, validatePanelSchema } = require('../src/main/plugin-validator');
const { PluginManager } = require('../src/main/plugin-manager');

// ─── validateManifest ────────────────────────────────────────────────────────

test('validateManifest accepts agents plugin manifest', () => {
  const manifest = validateManifest(require('../plugins/bundled/agents/plugin.json'));
  assert.equal(manifest.id, 'com.openclaw.agents');
  assert.equal(manifest.name, 'Agent 设置');
  assert.equal(manifest.contributes.panels[0].slot, 'config.panel');
  assert.equal(manifest.contributes.panels[0].action, 'apply');
  assert.equal(manifest.contributes.panels[0].preloadAction, 'loadModels');
  assert.equal(manifest.update.packageUrl, '');
});

test('validateManifest accepts gateway-auth plugin manifest', () => {
  const manifest = validateManifest(require('../plugins/bundled/gateway-auth/plugin.json'));
  assert.equal(manifest.id, 'com.openclaw.gateway-auth');
  assert.equal(manifest.name, '网关认证');
  assert.equal(manifest.contributes.panels[0].slot, 'config.panel');
  assert.equal(manifest.contributes.panels[0].note, 'Token 不写入日志');
  assert.equal(manifest.update.packageUrl, '');
});

test('validateManifest accepts tool-permissions plugin manifest', () => {
  const manifest = validateManifest(require('../plugins/bundled/tool-permissions/plugin.json'));
  assert.equal(manifest.id, 'com.openclaw.tool-permissions');
  assert.equal(manifest.name, '工具权限');
  assert.equal(manifest.contributes.panels[0].slot, 'config.panel');
  assert.equal(manifest.contributes.panels[0].preloadAction, 'loadCurrent');
  assert.equal(manifest.update.packageUrl, '');
});

// ─── validatePanelSchema ─────────────────────────────────────────────────────

test('agents schema has all expected fields with valid types', () => {
  const schema = validatePanelSchema(
    require('../plugins/bundled/agents/schema.json'),
    'com.openclaw.agents'
  );
  const names = schema.fields.map((f) => f.name);
  assert.ok(names.includes('primaryModel'));
  assert.ok(names.includes('primaryModelCustom'));
  assert.ok(names.includes('compactionMode'));
  assert.ok(names.includes('commandsNative'));
  assert.ok(names.includes('commandsNativeSkills'));
  assert.ok(names.includes('commandsRestart'));
  assert.ok(names.includes('commandsOwnerDisplay'));

  // primaryModel 改为 select，并包含 __custom__ 选项
  const primaryModelField = schema.fields.find((f) => f.name === 'primaryModel');
  assert.equal(primaryModelField.type, 'select');
  assert.ok(primaryModelField.options.length >= 2, 'should have at least static fallback options');
  const customOption = primaryModelField.options.find((o) => o.value === '__custom__');
  assert.ok(customOption, '__custom__ option should exist');

  // primaryModelCustom 通过 showWhen 条件显示
  const customField = schema.fields.find((f) => f.name === 'primaryModelCustom');
  assert.equal(customField.type, 'text');
  assert.ok(customField.showWhen && customField.showWhen.field === 'primaryModel');
  assert.equal(customField.showWhen.equals, '__custom__');

  const restartField = schema.fields.find((f) => f.name === 'commandsRestart');
  assert.equal(restartField.type, 'checkbox');

  const compactionField = schema.fields.find((f) => f.name === 'compactionMode');
  assert.equal(compactionField.type, 'select');
  assert.equal(compactionField.options.length, 3);
});

test('gateway-auth schema has all expected fields with valid types', () => {
  const schema = validatePanelSchema(
    require('../plugins/bundled/gateway-auth/schema.json'),
    'com.openclaw.gateway-auth'
  );
  const names = schema.fields.map((f) => f.name);
  assert.ok(names.includes('gatewayMode'));
  assert.ok(names.includes('authMode'));
  assert.ok(names.includes('authToken'));

  const authTokenField = schema.fields.find((f) => f.name === 'authToken');
  assert.equal(authTokenField.type, 'password');
  assert.ok(authTokenField.showWhen && authTokenField.showWhen.field === 'authMode');
  assert.equal(authTokenField.showWhen.equals, 'token');

  const authModeField = schema.fields.find((f) => f.name === 'authMode');
  assert.equal(authModeField.type, 'select');
  assert.equal(authModeField.options.length, 2);
});

test('tool-permissions schema has expected fields', () => {
  const schema = validatePanelSchema(
    require('../plugins/bundled/tool-permissions/schema.json'),
    'com.openclaw.tool-permissions'
  );
  const names = schema.fields.map((f) => f.name);
  assert.ok(names.includes('toolsProfile'));
  assert.ok(names.includes('sandboxMode'));
  assert.ok(names.includes('execHost'));
  assert.ok(names.includes('execSecurity'));
  assert.ok(names.includes('execAsk'));
  assert.ok(names.includes('execEnabled'));
  assert.ok(names.includes('webSearchEnabled'));
  assert.ok(names.includes('webFetchEnabled'));
  assert.ok(names.includes('elevatedEnabled'));
  const profileField = schema.fields.find((f) => f.name === 'toolsProfile');
  const sandboxField = schema.fields.find((f) => f.name === 'sandboxMode');
  const hostField = schema.fields.find((f) => f.name === 'execHost');
  const secField = schema.fields.find((f) => f.name === 'execSecurity');
  const askField = schema.fields.find((f) => f.name === 'execAsk');
  const execField = schema.fields.find((f) => f.name === 'execEnabled');
  const searchField = schema.fields.find((f) => f.name === 'webSearchEnabled');
  const webField = schema.fields.find((f) => f.name === 'webFetchEnabled');
  const elevatedField = schema.fields.find((f) => f.name === 'elevatedEnabled');
  assert.equal(profileField.type, 'select');
  assert.equal(sandboxField.type, 'select');
  assert.equal(hostField.type, 'select');
  assert.equal(secField.type, 'select');
  assert.equal(askField.type, 'select');
  assert.equal(execField.type, 'checkbox');
  assert.equal(searchField.type, 'checkbox');
  assert.equal(webField.type, 'checkbox');
  assert.equal(elevatedField.type, 'checkbox');
});

// ─── PluginManager 发现新插件 ─────────────────────────────────────────────────

test('PluginManager discovers agents/gateway-auth/tool-permissions plugins', () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();
  const panels = manager.getPanels('config.panel');
  const pluginIds = new Set(panels.map((p) => p.pluginId));
  assert.equal(pluginIds.has('com.openclaw.agents'), true);
  assert.equal(pluginIds.has('com.openclaw.gateway-auth'), true);
  assert.equal(pluginIds.has('com.openclaw.tool-permissions'), true);
});

test('agents plugin panel has all schema fields loaded', () => {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();
  const panels = manager.getPanels('config.panel');
  const agentPanel = panels.find((p) => p.pluginId === 'com.openclaw.agents');
  assert.ok(agentPanel, 'agents panel should be discovered');
  const fieldNames = agentPanel.fields.map((f) => f.name);
  assert.ok(fieldNames.includes('primaryModel'));
  assert.ok(fieldNames.includes('commandsRestart'));
});

// ─── agents plugin apply action ───────────────────────────────────────────────

function makeManager() {
  const manager = new PluginManager({
    pluginDirs: [{ path: path.join(__dirname, '../plugins/bundled'), source: 'bundled' }]
  });
  manager.refresh();
  return manager;
}

function makeHost(calls = []) {
  return {
    log: () => {},
    applyConfig: async (items) => {
      calls.push(items);
      return { ok: true };
    }
  };
}

test('bundled agents plugin writes primaryModel config key', async () => {
  const manager = makeManager();
  const calls = [];
  const result = await manager.runAction('com.openclaw.agents', 'apply', {
    primaryModel: 'deepseek/deepseek-chat',
    compactionMode: 'safeguard'
  }, makeHost(calls));

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  const keys = calls[0].map((i) => i.key);
  assert.ok(keys.includes('agents.defaults.model.primary'));
  const modelItem = calls[0].find((i) => i.key === 'agents.defaults.model.primary');
  assert.equal(modelItem.value, 'deepseek/deepseek-chat');
  assert.equal(modelItem.type, 'string');
});

test('bundled agents plugin writes compactionMode config key', async () => {
  const manager = makeManager();
  const calls = [];
  await manager.runAction('com.openclaw.agents', 'apply', {
    compactionMode: 'auto'
  }, makeHost(calls));

  const item = calls[0].find((i) => i.key === 'agents.defaults.compaction.mode');
  assert.ok(item, 'compaction.mode item should exist');
  assert.equal(item.value, 'auto');
  assert.equal(item.type, 'string');
});

test('bundled agents plugin writes commands.restart as bool', async () => {
  const manager = makeManager();
  const calls = [];
  await manager.runAction('com.openclaw.agents', 'apply', {
    commandsRestart: true
  }, makeHost(calls));

  const item = calls[0].find((i) => i.key === 'commands.restart');
  assert.ok(item, 'commands.restart item should exist');
  assert.equal(item.type, 'bool');
  assert.equal(item.value, 'true');
});

test('bundled agents plugin writes commands.restart=false correctly', async () => {
  const manager = makeManager();
  const calls = [];
  await manager.runAction('com.openclaw.agents', 'apply', {
    commandsRestart: false
  }, makeHost(calls));

  const item = calls[0].find((i) => i.key === 'commands.restart');
  assert.ok(item, 'commands.restart item should exist');
  assert.equal(item.value, 'false');
});

test('bundled agents plugin writes all command fields', async () => {
  const manager = makeManager();
  const calls = [];
  await manager.runAction('com.openclaw.agents', 'apply', {
    commandsNative: 'enabled',
    commandsNativeSkills: 'disabled',
    commandsOwnerDisplay: 'friendly'
  }, makeHost(calls));

  const keys = calls[0].map((i) => i.key);
  assert.ok(keys.includes('commands.native'));
  assert.ok(keys.includes('commands.nativeSkills'));
  assert.ok(keys.includes('commands.ownerDisplay'));

  const nativeItem = calls[0].find((i) => i.key === 'commands.native');
  assert.equal(nativeItem.value, 'enabled');
});

test('bundled agents plugin returns error when no fields provided', async () => {
  const manager = makeManager();
  const calls = [];
  const result = await manager.runAction('com.openclaw.agents', 'apply', {
    primaryModel: '',
    compactionMode: '',
    commandsNative: '',
    commandsNativeSkills: '',
    commandsOwnerDisplay: ''
  }, makeHost(calls));

  assert.equal(result.ok, false);
  assert.equal(calls.length, 0);
});

test('bundled agents plugin ignores empty string fields', async () => {
  const manager = makeManager();
  const calls = [];
  await manager.runAction('com.openclaw.agents', 'apply', {
    primaryModel: 'openai/gpt-4o',
    compactionMode: '',
    commandsNative: ''
  }, makeHost(calls));

  const keys = calls[0].map((i) => i.key);
  assert.ok(keys.includes('agents.defaults.model.primary'));
  assert.equal(keys.includes('agents.defaults.compaction.mode'), false);
  assert.equal(keys.includes('commands.native'), false);
});

// ─── gateway-auth plugin apply action ────────────────────────────────────────

test('bundled gateway-auth plugin writes gateway.mode config key', async () => {
  const manager = makeManager();
  const calls = [];
  const result = await manager.runAction('com.openclaw.gateway-auth', 'apply', {
    gatewayMode: 'local',
    authMode: 'token',
    authToken: 'abc123xyz'
  }, makeHost(calls));

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  const keys = calls[0].map((i) => i.key);
  assert.ok(keys.includes('gateway.mode'));
  assert.ok(keys.includes('gateway.auth.mode'));
  assert.ok(keys.includes('gateway.auth.token'));

  const modeItem = calls[0].find((i) => i.key === 'gateway.mode');
  assert.equal(modeItem.value, 'local');
  assert.equal(modeItem.type, 'string');
});

test('bundled gateway-auth plugin writes authToken correctly', async () => {
  const manager = makeManager();
  const calls = [];
  await manager.runAction('com.openclaw.gateway-auth', 'apply', {
    authMode: 'token',
    authToken: 'secret-token-abc'
  }, makeHost(calls));

  const tokenItem = calls[0].find((i) => i.key === 'gateway.auth.token');
  assert.ok(tokenItem, 'gateway.auth.token item should exist');
  assert.equal(tokenItem.value, 'secret-token-abc');
  assert.equal(tokenItem.type, 'string');
});

test('bundled gateway-auth plugin skips empty authToken', async () => {
  const manager = makeManager();
  const calls = [];
  await manager.runAction('com.openclaw.gateway-auth', 'apply', {
    authMode: 'none',
    authToken: ''
  }, makeHost(calls));

  const keys = calls[0].map((i) => i.key);
  assert.equal(keys.includes('gateway.auth.token'), false);
  assert.ok(keys.includes('gateway.auth.mode'));
});

test('bundled gateway-auth plugin returns error when no fields provided', async () => {
  const manager = makeManager();
  const calls = [];
  const result = await manager.runAction('com.openclaw.gateway-auth', 'apply', {
    gatewayMode: '',
    authMode: '',
    authToken: ''
  }, makeHost(calls));

  assert.equal(result.ok, false);
  assert.equal(calls.length, 0);
});

// ─── tool-permissions plugin actions ─────────────────────────────────────────

test('tool-permissions loadCurrent returns current values', async () => {
  const manager = makeManager();
  const host = {
    readConfig: async (key) => {
      if (key === 'tools.deny') return '["exec","browser"]';
      if (key === 'tools.profile') return 'minimal';
      if (key === 'agents.defaults.sandbox.mode') return 'all';
      if (key === 'tools.exec.host') return 'gateway';
      if (key === 'tools.exec.security') return 'allowlist';
      if (key === 'tools.exec.ask') return 'always';
      if (key === 'tools.web.search.enabled') return 'false';
      if (key === 'tools.web.fetch.enabled') return 'false';
      if (key === 'tools.elevated.enabled') return 'true';
      return null;
    }
  };
  const result = await manager.runAction('com.openclaw.tool-permissions', 'loadCurrent', {}, host);
  assert.equal(result.ok, true);
  assert.deepEqual(result.fieldValues, {
    toolsProfile: 'minimal',
    sandboxMode: 'all',
    execHost: 'gateway',
    execSecurity: 'allowlist',
    execAsk: 'always',
    execEnabled: false,
    webSearchEnabled: false,
    webFetchEnabled: false,
    elevatedEnabled: true
  });
});

test('tool-permissions apply writes key permissions config', async () => {
  const manager = makeManager();
  const calls = [];
  const host = {
    readConfig: async (key) => key === 'tools.deny' ? '["browser"]' : null,
    applyConfig: async (items) => {
      calls.push(items);
      return { ok: true };
    }
  };

  const result = await manager.runAction('com.openclaw.tool-permissions', 'apply', {
    toolsProfile: 'coding',
    sandboxMode: 'non-main',
    execHost: 'sandbox',
    execSecurity: 'deny',
    execAsk: 'on-miss',
    execEnabled: false,
    webSearchEnabled: true,
    webFetchEnabled: true,
    elevatedEnabled: true
  }, host);

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  const items = calls[0];
  const profileItem = items.find((item) => item.key === 'tools.profile');
  const sandboxItem = items.find((item) => item.key === 'agents.defaults.sandbox.mode');
  const hostItem = items.find((item) => item.key === 'tools.exec.host');
  const secItem = items.find((item) => item.key === 'tools.exec.security');
  const askItem = items.find((item) => item.key === 'tools.exec.ask');
  const denyItem = items.find((item) => item.key === 'tools.deny');
  const webSearchItem = items.find((item) => item.key === 'tools.web.search.enabled');
  const webFetchItem = items.find((item) => item.key === 'tools.web.fetch.enabled');
  const elevatedItem = items.find((item) => item.key === 'tools.elevated.enabled');
  assert.ok(profileItem, 'tools.profile should be written');
  assert.equal(profileItem.value, 'coding');
  assert.ok(sandboxItem, 'sandbox mode should be written');
  assert.equal(sandboxItem.value, 'non-main');
  assert.ok(hostItem, 'exec host should be written');
  assert.equal(hostItem.value, 'sandbox');
  assert.ok(secItem, 'exec security should be written');
  assert.equal(secItem.value, 'deny');
  assert.ok(askItem, 'exec ask should be written');
  assert.equal(askItem.value, 'on-miss');
  assert.ok(denyItem, 'tools.deny should be written');
  assert.equal(denyItem.type, 'json');
  assert.equal(denyItem.value, '["browser","exec"]');
  assert.ok(webSearchItem, 'tools.web.search.enabled should be written');
  assert.equal(webSearchItem.type, 'bool');
  assert.equal(webSearchItem.value, 'true');
  assert.ok(webFetchItem, 'tools.web.fetch.enabled should be written');
  assert.equal(webFetchItem.type, 'bool');
  assert.equal(webFetchItem.value, 'true');
  assert.ok(elevatedItem, 'tools.elevated.enabled should be written');
  assert.equal(elevatedItem.type, 'bool');
  assert.equal(elevatedItem.value, 'true');
});

// ─── agents plugin: loadModels preload action ────────────────────────────────

function makeHostWithConfig(configMap) {
  return {
    log: () => {},
    readConfig: async (key) => configMap[key] ?? null,
    applyConfig: async (items) => { return { ok: true }; }
  };
}

test('agents loadModels returns dynamic options from models.providers', async () => {
  const manager = makeManager();
  const providersJson = JSON.stringify({
    deepseek: { models: [{ id: 'deepseek-chat', name: 'deepseek-chat' }] },
    openai:   { models: [{ id: 'gpt-4o-mini', name: 'gpt-4o-mini' }, { id: 'gpt-4o', name: 'gpt-4o' }] }
  });
  const host = makeHostWithConfig({ 'models.providers': providersJson });

  const result = await manager.runAction('com.openclaw.agents', 'loadModels', {}, host);

  assert.equal(result.ok, true);
  assert.ok(result.fieldOptions, 'fieldOptions should be present');
  const options = result.fieldOptions.primaryModel;
  assert.ok(Array.isArray(options), 'primaryModel options should be an array');
  const values = options.map((o) => o.value);
  assert.ok(values.includes('deepseek/deepseek-chat'));
  assert.ok(values.includes('openai/gpt-4o-mini'));
  assert.ok(values.includes('openai/gpt-4o'));
  // 末尾应有 __custom__ 选项
  assert.equal(values[values.length - 1], '__custom__');
});

test('agents loadModels falls back to static options when readConfig returns null', async () => {
  const manager = makeManager();
  const host = makeHostWithConfig({});

  const result = await manager.runAction('com.openclaw.agents', 'loadModels', {}, host);

  assert.equal(result.ok, true);
  const options = result.fieldOptions.primaryModel;
  assert.ok(options.length >= 2, 'should have static fallback options');
  const customOption = options.find((o) => o.value === '__custom__');
  assert.ok(customOption, '__custom__ option should exist in fallback');
});

test('agents loadModels falls back gracefully when JSON is invalid', async () => {
  const manager = makeManager();
  const host = makeHostWithConfig({ 'models.providers': 'not valid json {{{' });

  const result = await manager.runAction('com.openclaw.agents', 'loadModels', {}, host);

  assert.equal(result.ok, true);
  assert.ok(result.fieldOptions.primaryModel.length >= 1, 'should have fallback options on parse error');
});

test('agents loadModels deduplicates model entries', async () => {
  const manager = makeManager();
  const providersJson = JSON.stringify({
    deepseek: { models: [{ id: 'deepseek-chat' }, { id: 'deepseek-chat' }] }
  });
  const host = makeHostWithConfig({ 'models.providers': providersJson });

  const result = await manager.runAction('com.openclaw.agents', 'loadModels', {}, host);

  const options = result.fieldOptions.primaryModel.filter((o) => o.value === 'deepseek/deepseek-chat');
  assert.equal(options.length, 1, 'duplicate models should be deduplicated');
});

// ─── agents apply: __custom__ 自定义模型输入 ──────────────────────────────────

test('agents apply resolves __custom__ to primaryModelCustom value', async () => {
  const manager = makeManager();
  const calls = [];
  const result = await manager.runAction('com.openclaw.agents', 'apply', {
    primaryModel: '__custom__',
    primaryModelCustom: 'ollama/llama3.2'
  }, makeHost(calls));

  assert.equal(result.ok, true);
  const item = calls[0].find((i) => i.key === 'agents.defaults.model.primary');
  assert.ok(item, 'agents.defaults.model.primary should be written');
  assert.equal(item.value, 'ollama/llama3.2');
});

test('agents apply ignores __custom__ when primaryModelCustom is empty', async () => {
  const manager = makeManager();
  const calls = [];
  const result = await manager.runAction('com.openclaw.agents', 'apply', {
    primaryModel: '__custom__',
    primaryModelCustom: '   '
  }, makeHost(calls));

  // 没有任何其他字段，应返回 error
  assert.equal(result.ok, false);
  assert.equal(calls.length, 0);
});

test('agents apply does not write __custom__ as literal value', async () => {
  const manager = makeManager();
  const calls = [];
  await manager.runAction('com.openclaw.agents', 'apply', {
    primaryModel: '__custom__',
    primaryModelCustom: 'qwen/qwen-plus',
    compactionMode: 'auto'
  }, makeHost(calls));

  const item = calls[0].find((i) => i.key === 'agents.defaults.model.primary');
  assert.notEqual(item.value, '__custom__');
  assert.equal(item.value, 'qwen/qwen-plus');
});

// ─── redaction: gateway.auth.token 应被遮蔽 ─────────────────────────────────

test('isSensitiveKey treats gateway.auth.token as sensitive', () => {
  const { isSensitiveKey } = require('../src/main/redaction');
  assert.equal(isSensitiveKey('gateway.auth.token'), true);
  assert.equal(isSensitiveKey('gateway.auth.mode'), false);
  assert.equal(isSensitiveKey('gateway.mode'), false);
  assert.equal(isSensitiveKey('agents.defaults.model.primary'), false);
});
