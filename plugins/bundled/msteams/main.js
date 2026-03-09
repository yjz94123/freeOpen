function readText(value) {
  return String(value || '').trim();
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const appId        = readText(payload.appId);
      const clientSecret = readText(payload.clientSecret);
      const tenantId     = readText(payload.tenantId);

      if (!appId)        return { ok: false, message: '请填写 App ID。' };
      if (!clientSecret) return { ok: false, message: '请填写 Client Secret。' };

      const items = [
        { key: 'channels.msteams.enabled',      type: 'bool',   value: 'true' },
        { key: 'channels.msteams.appId',         type: 'string', value: appId },
        { key: 'channels.msteams.clientSecret',  type: 'string', value: clientSecret }
      ];
      if (tenantId) items.push({ key: 'channels.msteams.tenantId', type: 'string', value: tenantId });

      host.log('开始应用 Microsoft Teams 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('Microsoft Teams 配置应用完成。');
      return { ...result, logged: true };
    }
  },
  diagnostics: {
    async config({ host }) {
      const appId        = readText(await host.readConfig('channels.msteams.appId'));
      const clientSecret = readText(await host.readConfig('channels.msteams.clientSecret'));
      if (appId && clientSecret) {
        return { name: 'Microsoft Teams 配置完整性', ok: true, message: 'Microsoft Teams 已配置。' };
      }
      return { name: 'Microsoft Teams 配置完整性', ok: false, message: '缺少 App ID 或 Client Secret。' };
    }
  }
};
