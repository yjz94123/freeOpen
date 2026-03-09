const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseCommandLine,
  parseConfigGetValue,
  toCommandText,
  detectCliSource,
  formatCliSource,
  resolveStartPlan,
  classifyGatewayStatus,
  statusMissingConfig,
  statusSuggestsRepair
} = require('../src/main/control-inspect-utils');

test('parseCommandLine supports quoted args', () => {
  const args = parseCommandLine('gateway --host "127.0.0.1" --name \'dev env\'');
  assert.deepEqual(args, ['gateway', '--host', '127.0.0.1', '--name', 'dev env']);
});

test('parseConfigGetValue parses key-value style output', () => {
  const output = 'channels.discord.enabled = true';
  assert.equal(parseConfigGetValue(output, 'channels.discord.enabled'), 'true');
});

test('parseConfigGetValue ignores noisy logs and keeps the value line', () => {
  const output = [
    '[info] reading config...',
    'channels.telegram.botToken: "123:abc"',
    '[debug] done'
  ].join('\n');
  assert.equal(parseConfigGetValue(output, 'channels.telegram.botToken'), '123:abc');
});

test('parseConfigGetValue returns last meaningful non-log line without explicit key', () => {
  const output = [
    'warning: cache miss',
    'openclaw config get models.openai.apiKey',
    'sk-test-123456'
  ].join('\n');
  assert.equal(parseConfigGetValue(output), 'sk-test-123456');
});

test('toCommandText joins openclaw command', () => {
  assert.equal(toCommandText(['gateway', '--port', '18789']), 'openclaw gateway --port 18789');
  assert.equal(toCommandText([]), '');
});

test('detectCliSource classifies entry path', () => {
  const managedRoot = '/tmp/user/openclaw/cli';
  assert.equal(detectCliSource('', managedRoot), 'none');
  assert.equal(detectCliSource('/usr/local/bin/openclaw.js', managedRoot), 'system');
  assert.equal(detectCliSource('/tmp/user/openclaw/cli/bin/openclaw.js', managedRoot), 'managed');
});

test('formatCliSource returns localized text', () => {
  assert.equal(formatCliSource('managed'), '本地托管');
  assert.equal(formatCliSource('system'), '系统环境');
  assert.equal(formatCliSource('none'), '未安装');
});

test('resolveStartPlan prefers custom start command', () => {
  const plan = resolveStartPlan(
    { startCommand: 'custom-start --prod', gatewayPort: '', allowUnconfiguredGateway: false },
    new Set(['gateway', 'dashboard']),
    '',
    18789
  );
  assert.deepEqual(plan, {
    status: 'available',
    command: 'custom-start --prod',
    detail: '使用配置中的自定义启动命令。',
    followup: ''
  });
});

test('resolveStartPlan builds gateway command and dashboard followup', () => {
  const plan = resolveStartPlan(
    { startCommand: '', gatewayPort: '19999', allowUnconfiguredGateway: true },
    new Set(['gateway', 'dashboard']),
    '',
    18789
  );
  assert.equal(plan.status, 'available');
  assert.equal(plan.command, 'openclaw gateway --port 19999 --allow-unconfigured');
  assert.equal(plan.followup, 'openclaw dashboard');
});

test('resolveStartPlan degrades to dashboard only', () => {
  const plan = resolveStartPlan(
    { startCommand: '' },
    new Set(['dashboard']),
    '',
    18789
  );
  assert.deepEqual(plan, {
    status: 'degraded',
    command: 'openclaw dashboard',
    detail: '可打开控制台，但无法自动拉起 gateway。',
    followup: ''
  });
});

test('resolveStartPlan returns unavailable when no start capability', () => {
  const plan = resolveStartPlan(
    { startCommand: '' },
    new Set(['install', 'doctor']),
    '',
    18789
  );
  assert.equal(plan.status, 'unavailable');
  assert.equal(plan.command, '');
});

test('resolveStartPlan falls back to help text when command set is empty', () => {
  const plan = resolveStartPlan(
    { startCommand: '', gatewayPort: '', allowUnconfiguredGateway: false },
    new Set(),
    'Commands:\n  gateway\n  dashboard',
    18789
  );
  assert.equal(plan.status, 'available');
  assert.equal(plan.command, 'openclaw gateway --port 18789');
});

test('classifyGatewayStatus identifies missing config from text output', () => {
  const output = 'gateway status: config missing, please run setup';
  assert.equal(statusMissingConfig(output), true);
  assert.equal(statusSuggestsRepair(output), false);
});

test('classifyGatewayStatus identifies repair suggestion from recommendation', () => {
  const output = 'status: degraded\nrecommendation: run openclaw doctor --repair';
  assert.equal(statusMissingConfig(output), false);
  assert.equal(statusSuggestsRepair(output), true);
});

test('classifyGatewayStatus does not treat plain not loaded as repair', () => {
  const output = 'gateway is not loaded yet';
  const result = classifyGatewayStatus(output);
  assert.deepEqual(result, { missingConfig: false, suggestsRepair: false });
});

test('classifyGatewayStatus parses JSON payloads', () => {
  const output = JSON.stringify({
    status: 'error',
    config: { state: 'ok' },
    recommendation: 'run openclaw doctor --repair'
  });
  const result = classifyGatewayStatus(output);
  assert.deepEqual(result, { missingConfig: false, suggestsRepair: true });
});
