function extractFailureDetail(output) {
  const lines = String(output || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  const preferred = lines.find((line) => /^Error:/i.test(line))
    || lines.find((line) => /pairing|approve|whatsapp|not found|invalid|failed/i.test(line))
    || lines[lines.length - 1];
  if (!preferred) return '';
  return preferred.length > 180 ? `${preferred.slice(0, 177)}...` : preferred;
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const dmPolicy = String(payload.dmPolicy || 'pairing').trim();

      const items = [
        { key: 'channels.whatsapp.enabled', type: 'bool', value: 'true' },
        { key: 'channels.whatsapp.dmPolicy', type: 'string', value: dmPolicy }
      ];

      host.log('开始应用 WhatsApp 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) {
        host.log('WhatsApp 配置应用完成。');
        host.log('提示：请确保已运行 openclaw channels add --channel whatsapp 完成账号绑定。');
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

      host.log(`开始审批 WhatsApp 配对码 ${pairingCode}…`);
      const result = await host.runOpenclaw(['pairing', 'approve', 'whatsapp', pairingCode]);
      if (result && result.code === 0) {
        host.log('WhatsApp 配对码审批完成。');
        return { ok: true, logged: true, message: '配对码已审批，请让该用户重新发送消息。' };
      }

      const detail = extractFailureDetail(result && result.output);
      if (detail) host.log(`配对审批失败详情：${detail}`);
      return {
        ok: false,
        logged: true,
        message: detail ? `WhatsApp 配对码审批失败：${detail}` : 'WhatsApp 配对码审批失败。'
      };
    }
  },

  diagnostics: {
    async config({ host }) {
      const enabled = await host.readConfig('channels.whatsapp.enabled');
      if (String(enabled).trim() === 'true') {
        return { name: 'WhatsApp 配置完整性', ok: true, message: 'WhatsApp 已启用。' };
      }
      return { name: 'WhatsApp 配置完整性', ok: false, message: 'WhatsApp 未启用，请先配置并绑定账号。' };
    }
  }
};
