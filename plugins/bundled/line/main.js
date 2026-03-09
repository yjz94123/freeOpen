function readText(value) {
  return String(value || '').trim();
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const channelAccessToken = readText(payload.channelAccessToken);
      const channelSecret      = readText(payload.channelSecret);

      if (!channelAccessToken) return { ok: false, message: '请填写 LINE Channel Access Token。' };
      if (!channelSecret)      return { ok: false, message: '请填写 LINE Channel Secret。' };

      const items = [
        { key: 'channels.line.enabled',             type: 'bool',   value: 'true' },
        { key: 'channels.line.channelAccessToken',  type: 'string', value: channelAccessToken },
        { key: 'channels.line.channelSecret',       type: 'string', value: channelSecret }
      ];

      host.log('开始应用 LINE 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('LINE 配置应用完成。');
      return { ...result, logged: true };
    }
  },
  diagnostics: {
    async config({ host }) {
      const token  = readText(await host.readConfig('channels.line.channelAccessToken'));
      const secret = readText(await host.readConfig('channels.line.channelSecret'));
      if (token && secret) return { name: 'LINE 配置完整性', ok: true, message: 'LINE 已配置。' };
      return { name: 'LINE 配置完整性', ok: false, message: '缺少 Channel Access Token 或 Channel Secret。' };
    }
  }
};
