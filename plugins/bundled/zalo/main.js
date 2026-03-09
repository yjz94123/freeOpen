function readText(value) {
  return String(value || '').trim();
}

function extractFailureDetail(output) {
  const lines = String(output || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return '';
  const preferred = lines.find((l) => /^Error:/i.test(l))
    || lines.find((l) => /pairing|approve|zalo|not found|invalid|failed/i.test(l))
    || lines[lines.length - 1];
  if (!preferred) return '';
  return preferred.length > 180 ? `${preferred.slice(0, 177)}...` : preferred;
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const botToken = readText(payload.botToken);
      if (!botToken) return { ok: false, message: '请填写 Zalo Bot Token。' };

      const items = [
        { key: 'channels.zalo.enabled',  type: 'bool',   value: 'true' },
        { key: 'channels.zalo.botToken', type: 'string', value: botToken }
      ];

      host.log('开始应用 Zalo 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) {
        host.log('Zalo 配置应用完成。');
        host.log('提示：Zalo 私信默认需要配对审批，请在收到 Pairing Code 后执行审批。');
      }
      return { ...result, logged: true };
    },

    async approvePairing({ payload, host }) {
      const pairingCode = readText(payload.pairingCode).toUpperCase();
      if (!pairingCode) return { ok: false, message: '请填写 Pairing Code。' };
      if (typeof host.runOpenclaw !== 'function') {
        return { ok: false, message: '当前安装器版本不支持配对审批动作。' };
      }

      host.log(`开始审批 Zalo 配对码 ${pairingCode}…`);
      const result = await host.runOpenclaw(['pairing', 'approve', 'zalo', pairingCode]);
      if (result && result.code === 0) {
        host.log('Zalo 配对码审批完成。');
        return { ok: true, logged: true, message: '配对码已审批，请让该用户重新发送消息。' };
      }

      const detail = extractFailureDetail(result && result.output);
      if (detail) host.log(`配对审批失败详情：${detail}`);
      return {
        ok: false, logged: true,
        message: detail ? `Zalo 配对码审批失败：${detail}` : 'Zalo 配对码审批失败。'
      };
    }
  },
  diagnostics: {
    async config({ host }) {
      const botToken = readText(await host.readConfig('channels.zalo.botToken'));
      if (botToken) return { name: 'Zalo 配置完整性', ok: true, message: 'Zalo 已配置。' };
      return { name: 'Zalo 配置完整性', ok: false, message: '缺少 Bot Token。' };
    }
  }
};
