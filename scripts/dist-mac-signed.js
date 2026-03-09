#!/usr/bin/env node
/**
 * macOS 签名构建 wrapper。
 * 自动从 Keychain 提取 Team ID，无需手动设置 APPLE_TEAM_ID。
 *
 * 用法（由 package.json scripts 调用，不需要直接执行）：
 *   node scripts/dist-mac-signed.js [--arch arm64|x64|universal] [--no-notarize]
 */
const { spawnSync } = require('child_process');
const { check } = require('./check-mac-signing');

function parseArgs() {
  const args = process.argv.slice(2);
  const archIdx = args.indexOf('--arch');
  const arch = archIdx !== -1 ? args[archIdx + 1] : null;
  const noNotarize = args.includes('--no-notarize');
  return { arch, noNotarize };
}

function buildElectronBuilderArgs(arch) {
  const base = ['run', 'dist:mac'];
  if (!arch) return base;
  // 调用对应的基础 dist 脚本（不带 signed 后缀）
  return ['run', `dist:mac:${arch}`];
}

function main() {
  const { arch, noNotarize } = parseArgs();

  // 设置签名相关 env，让 check 能读到
  process.env.ENABLE_MAC_SIGNING = '1';
  if (noNotarize) process.env.SKIP_NOTARIZE = '1';

  // 校验签名环境，自动提取 Team ID
  let teamId;
  try {
    ({ teamId } = check());
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  // 构建子进程 env
  const env = {
    ...process.env,
    ENABLE_MAC_SIGNING: '1',
    APPLE_TEAM_ID: teamId
  };
  if (noNotarize) env.SKIP_NOTARIZE = '1';

  // 确定 electron-builder 参数
  const archFlag = arch ? [`--${arch}`] : [];
  const ebArgs = [
    'run', 'build:renderer', '&&',
    'node', 'scripts/stage-packaging.js', '&&',
    'npx', 'electron-builder', '--mac', ...archFlag,
    '--config', 'electron-builder.config.cjs'
  ];

  // 用 sh -c 执行，保留 && 链
  const cmd = [
    'npm run build:renderer',
    'npm run stage:packaging',
    `npx electron-builder --mac${arch ? ` --${arch}` : ''} --config electron-builder.config.cjs`
  ].join(' && ');

  console.log(`\n执行：${cmd}\n`);

  const result = spawnSync('sh', ['-c', cmd], {
    stdio: 'inherit',
    env
  });

  process.exit(result.status ?? 1);
}

main();
