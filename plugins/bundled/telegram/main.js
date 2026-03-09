function readText(value) {
  return String(value || '').trim();
}

function parseJsonObject(raw) {
  const text = readText(raw);
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function extractFailureDetail(output) {
  const lines = String(output || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  const preferred = lines.find((line) => /^Error:/i.test(line))
    || lines.find((line) => /pairing|approve|telegram|not found|invalid|failed/i.test(line))
    || lines[lines.length - 1];
  if (!preferred) return '';
  return preferred.length > 180 ? `${preferred.slice(0, 177)}...` : preferred;
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const botToken = String(payload.botToken || '').trim();

      if (!botToken) {
        return { ok: false, message: '请填写 Telegram Bot Token。' };
      }

      const items = [
        { key: 'channels.telegram.enabled', type: 'bool', value: 'true' },
        // Official OpenClaw docs use channels.telegram.botToken as the primary key.
        { key: 'channels.telegram.botToken', type: 'string', value: botToken },
        // Keep accounts.default for compatibility with older account-based configs.
        { key: 'channels.telegram.accounts.default.botToken', type: 'string', value: botToken }
      ];

      host.log('开始应用 Telegram 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) {
        host.log('Telegram 配置应用完成。');
        host.log('提示：Telegram 私信默认需要配对审批，请在收到 Pairing Code 后执行审批。');
      }
      return { ...result, logged: true };
    },
    async approvePairing({ payload, host }) {
      const pairingCode = String(payload.pairingCode || '').trim().toUpperCase();
      if (!pairingCode) {
        return { ok: false, message: '请填写 Pairing Code。' };
      }
      if (typeof host.runOpenclaw !== 'function') {
        return { ok: false, message: '当前安装器版本不支持配对审批动作。' };
      }

      host.log(`开始审批 Telegram 配对码 ${pairingCode}…`);
      const result = await host.runOpenclaw(['pairing', 'approve', 'telegram', pairingCode]);
      if (result && result.code === 0) {
        host.log('Telegram 配对码审批完成。');
        return { ok: true, logged: true, message: '配对码已审批，请让该用户重新发送消息。' };
      }

      const detail = extractFailureDetail(result && result.output);
      if (detail) host.log(`配对审批失败详情：${detail}`);
      return {
        ok: false,
        logged: true,
        message: detail ? `Telegram 配对码审批失败：${detail}` : 'Telegram 配对码审批失败。'
      };
    }
  },
  diagnostics: {
    async config({ host }) {
      const rootToken = readText(await host.readConfig('channels.telegram.botToken'));
      if (rootToken) {
        return { name: 'Telegram 配置完整性', ok: true, message: 'Telegram 已配置。' };
      }

      const botToken = readText(await host.readConfig('channels.telegram.accounts.default.botToken'));

      if (botToken) {
        return { name: 'Telegram 配置完整性', ok: true, message: 'Telegram 已配置。' };
      }

      const accounts = parseJsonObject(await host.readConfig('channels.telegram.accounts'));
      if (accounts) {
        const hasAnyToken = Object.values(accounts).some((account) => (
          account
          && typeof account === 'object'
          && readText(account.botToken)
        ));
        if (hasAnyToken) {
          return { name: 'Telegram 配置完整性', ok: true, message: 'Telegram 已配置。' };
        }
      }

      return { name: 'Telegram 配置完整性', ok: false, message: '缺少 Bot Token。' };
    }
  }
};
