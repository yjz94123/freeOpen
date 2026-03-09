const fs = require('fs');
const { execFileSync } = require('child_process');

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

/**
 * 从 Keychain 的 Developer ID Application 证书中提取 Team ID。
 * 证书格式：Developer ID Application: Name (TEAMID)
 */
function detectTeamId(identities) {
  const match = identities.match(/Developer ID Application:[^(]+\(([A-Z0-9]{10})\)/);
  return match ? match[1] : null;
}

/**
 * 校验签名环境，返回 { teamId, identities }。
 * 若 APPLE_TEAM_ID 未设置，自动从 Keychain 证书提取。
 */
function check() {
  const skipNotarize = process.env.SKIP_NOTARIZE === '1';

  const identities = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], {
    encoding: 'utf8'
  });

  if (!/Developer ID Application:/.test(identities)) {
    throw new Error(
      'Keychain 中未找到 Developer ID Application 证书\n' +
      '请先运行：bash scripts/setup-mac-cert.sh'
    );
  }

  // 优先用环境变量，否则从证书自动提取
  let teamId = process.env.APPLE_TEAM_ID || detectTeamId(identities);
  if (!teamId) {
    throw new Error('无法从证书中提取 Team ID，请手动设置 APPLE_TEAM_ID 环境变量');
  }
  console.log(`Team ID: ${teamId}`);

  if (!skipNotarize) {
    const hasApiKey =
      process.env.APPLE_API_KEY &&
      process.env.APPLE_API_KEY_ID &&
      process.env.APPLE_API_ISSUER;

    const hasAppleId =
      process.env.APPLE_ID &&
      process.env.APPLE_APP_SPECIFIC_PASSWORD;

    if (!hasApiKey && !hasAppleId) {
      throw new Error(
        '公证需要以下二选一：\n' +
        '  方式一（API Key）：APPLE_API_KEY + APPLE_API_KEY_ID + APPLE_API_ISSUER\n' +
        '  方式二（Apple ID）：APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD'
      );
    }

    if (hasApiKey) {
      const apiKeyPath = process.env.APPLE_API_KEY;
      if (!fs.existsSync(apiKeyPath)) {
        throw new Error(`APPLE_API_KEY file not found: ${apiKeyPath}`);
      }
      if (!apiKeyPath.endsWith('.p8')) {
        throw new Error(`APPLE_API_KEY should be a .p8 file, got: ${apiKeyPath}`);
      }
      console.log('公证方式：App Store Connect API Key');
    } else {
      console.log('公证方式：Apple ID + 专用密码');
    }
  } else {
    console.log('跳过公证（SKIP_NOTARIZE=1）。');
  }

  const specifiedIdentity = process.env.MAC_SIGNING_IDENTITY;
  if (specifiedIdentity && !identities.includes(specifiedIdentity)) {
    throw new Error(`MAC_SIGNING_IDENTITY "${specifiedIdentity}" not found in keychain`);
  }
  if (specifiedIdentity) {
    console.log(`Using signing identity: ${specifiedIdentity}`);
  }

  console.log('Apple 签名前置检查通过。');
  return { teamId, identities };
}

module.exports = { check };

// 直接运行时（兼容旧用法）
if (require.main === module) {
  try {
    check();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
