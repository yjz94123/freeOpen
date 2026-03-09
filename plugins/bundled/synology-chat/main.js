function readText(value) {
  return String(value || '').trim();
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const token       = readText(payload.token);
      const incomingUrl = readText(payload.incomingUrl);

      if (!token)       return { ok: false, message: '请填写 Bot Token。' };
      if (!incomingUrl) return { ok: false, message: '请填写 Incoming Webhook URL。' };

      const items = [
        { key: 'channels.synology-chat.enabled',     type: 'bool',   value: 'true' },
        { key: 'channels.synology-chat.token',        type: 'string', value: token },
        { key: 'channels.synology-chat.incomingUrl',  type: 'string', value: incomingUrl }
      ];

      host.log('开始应用 Synology Chat 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('Synology Chat 配置应用完成。');
      return { ...result, logged: true };
    }
  },
  diagnostics: {
    async config({ host }) {
      const token       = readText(await host.readConfig('channels.synology-chat.token'));
      const incomingUrl = readText(await host.readConfig('channels.synology-chat.incomingUrl'));
      if (token && incomingUrl) {
        return { name: 'Synology Chat 配置完整性', ok: true, message: 'Synology Chat 已配置。' };
      }
      return { name: 'Synology Chat 配置完整性', ok: false, message: '缺少 Token 或 Incoming URL。' };
    }
  }
};
