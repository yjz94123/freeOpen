function extractFailureDetail(output) {
  const lines = String(output || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';
  const preferred = lines.find((line) => /^Error:/i.test(line))
    || lines.find((line) => /pairing|approve|feishu|not found|invalid|failed/i.test(line))
    || lines[lines.length - 1];
  if (!preferred) return '';
  return preferred.length > 180 ? `${preferred.slice(0, 177)}...` : preferred;
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const appId = String(payload.appId || '').trim();
      const appSecret = String(payload.appSecret || '').trim();

      if (!appId || !appSecret) {
        return { ok: false, message: '请填写飞书 App ID 和 App Secret。' };
      }

      // appId/appSecret 写在 channels.feishu 根层级（不在 accounts 子级）
      const items = [
        { key: 'channels.feishu.enabled', type: 'bool', value: 'true' },
        { key: 'channels.feishu.appId', type: 'string', value: appId },
        { key: 'channels.feishu.appSecret', type: 'string', value: appSecret }
      ];

      host.log('开始应用飞书配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('飞书配置应用完成。');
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

      host.log(`开始审批飞书配对码 ${pairingCode}…`);
      const result = await host.runOpenclaw(['pairing', 'approve', 'feishu', pairingCode]);
      if (result && result.code === 0) {
        host.log('飞书配对码审批完成。');
        return { ok: true, logged: true, message: '配对码已审批，请让该用户重新发送消息。' };
      }

      const detail = extractFailureDetail(result && result.output);
      if (detail) host.log(`配对审批失败详情：${detail}`);
      return {
        ok: false,
        logged: true,
        message: detail ? `飞书配对码审批失败：${detail}` : '飞书配对码审批失败。'
      };
    }
  },
  diagnostics: {
    async config({ host }) {
      const appId = await host.readConfig('channels.feishu.appId');
      const appSecret = await host.readConfig('channels.feishu.appSecret');

      if (!appId || !appSecret) {
        return { name: '飞书配置完整性', ok: false, message: '缺少 App ID 或 App Secret。' };
      }

      return { name: '飞书配置完整性', ok: true, message: '飞书已配置。' };
    }
  }
};
