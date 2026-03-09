function readText(value) {
  return String(value || '').trim();
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const serverUrl = readText(payload.serverUrl);
      const password  = readText(payload.password);

      if (!serverUrl) return { ok: false, message: '请填写 BlueBubbles 服务地址。' };
      if (!password)  return { ok: false, message: '请填写服务密码。' };

      const items = [
        { key: 'channels.bluebubbles.enabled',   type: 'bool',   value: 'true' },
        { key: 'channels.bluebubbles.serverUrl',  type: 'string', value: serverUrl },
        { key: 'channels.bluebubbles.password',   type: 'string', value: password }
      ];

      host.log('开始应用 BlueBubbles 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('BlueBubbles 配置应用完成。');
      return { ...result, logged: true };
    }
  },
  diagnostics: {
    async config({ host }) {
      const serverUrl = readText(await host.readConfig('channels.bluebubbles.serverUrl'));
      const password  = readText(await host.readConfig('channels.bluebubbles.password'));
      if (serverUrl && password) {
        return { name: 'BlueBubbles 配置完整性', ok: true, message: 'BlueBubbles 已配置。' };
      }
      return { name: 'BlueBubbles 配置完整性', ok: false, message: '缺少服务地址或密码。' };
    }
  }
};
