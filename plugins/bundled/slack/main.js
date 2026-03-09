function readText(value) {
  return String(value || '').trim();
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const appToken     = readText(payload.appToken);
      const botToken     = readText(payload.botToken);
      const signingSecret = readText(payload.signingSecret);

      if (!appToken) return { ok: false, message: '请填写 Slack App Token（xapp-*）。' };
      if (!botToken) return { ok: false, message: '请填写 Slack Bot Token（xoxb-*）。' };

      const items = [
        { key: 'channels.slack.enabled',  type: 'bool',   value: 'true' },
        { key: 'channels.slack.appToken', type: 'string', value: appToken },
        { key: 'channels.slack.botToken', type: 'string', value: botToken }
      ];
      if (signingSecret) {
        items.push({ key: 'channels.slack.signingSecret', type: 'string', value: signingSecret });
      }

      host.log('开始应用 Slack 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('Slack 配置应用完成。');
      return { ...result, logged: true };
    }
  },

  diagnostics: {
    async config({ host }) {
      const appToken = readText(await host.readConfig('channels.slack.appToken'));
      const botToken = readText(await host.readConfig('channels.slack.botToken'));
      if (appToken && botToken) {
        return { name: 'Slack 配置完整性', ok: true, message: 'Slack 已配置。' };
      }
      return { name: 'Slack 配置完整性', ok: false, message: '缺少 App Token 或 Bot Token。' };
    }
  }
};
