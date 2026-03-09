function readText(value) {
  return String(value || '').trim();
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const homeserverUrl = readText(payload.homeserverUrl);
      const userId        = readText(payload.userId);
      const accessToken   = readText(payload.accessToken);

      if (!homeserverUrl) return { ok: false, message: '请填写 Matrix Homeserver 地址。' };
      if (!userId)        return { ok: false, message: '请填写 Matrix User ID。' };
      if (!accessToken)   return { ok: false, message: '请填写 Matrix Access Token。' };

      const items = [
        { key: 'channels.matrix.enabled',       type: 'bool',   value: 'true' },
        { key: 'channels.matrix.homeserverUrl',  type: 'string', value: homeserverUrl },
        { key: 'channels.matrix.userId',         type: 'string', value: userId },
        { key: 'channels.matrix.accessToken',    type: 'string', value: accessToken }
      ];

      host.log('开始应用 Matrix 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('Matrix 配置应用完成。');
      return { ...result, logged: true };
    }
  },
  diagnostics: {
    async config({ host }) {
      const homeserverUrl = readText(await host.readConfig('channels.matrix.homeserverUrl'));
      const accessToken   = readText(await host.readConfig('channels.matrix.accessToken'));
      if (homeserverUrl && accessToken) {
        return { name: 'Matrix 配置完整性', ok: true, message: 'Matrix 已配置。' };
      }
      return { name: 'Matrix 配置完整性', ok: false, message: '缺少 Homeserver 地址或 Access Token。' };
    }
  }
};
