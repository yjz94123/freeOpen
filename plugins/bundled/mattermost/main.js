function readText(value) {
  return String(value || '').trim();
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const baseUrl  = readText(payload.baseUrl);
      const botToken = readText(payload.botToken);

      if (!baseUrl)  return { ok: false, message: '请填写 Mattermost 服务地址。' };
      if (!botToken) return { ok: false, message: '请填写 Bot Token。' };

      const items = [
        { key: 'channels.mattermost.enabled',  type: 'bool',   value: 'true' },
        { key: 'channels.mattermost.baseUrl',   type: 'string', value: baseUrl },
        { key: 'channels.mattermost.botToken',  type: 'string', value: botToken }
      ];

      host.log('开始应用 Mattermost 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('Mattermost 配置应用完成。');
      return { ...result, logged: true };
    }
  },
  diagnostics: {
    async config({ host }) {
      const baseUrl  = readText(await host.readConfig('channels.mattermost.baseUrl'));
      const botToken = readText(await host.readConfig('channels.mattermost.botToken'));
      if (baseUrl && botToken) {
        return { name: 'Mattermost 配置完整性', ok: true, message: 'Mattermost 已配置。' };
      }
      return { name: 'Mattermost 配置完整性', ok: false, message: '缺少服务地址或 Bot Token。' };
    }
  }
};
