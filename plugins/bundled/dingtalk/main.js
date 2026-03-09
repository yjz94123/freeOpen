module.exports = {
  actions: {
    async apply({ payload, host }) {
      const clientId     = String(payload.clientId     || '').trim();
      const clientSecret = String(payload.clientSecret || '').trim();
      const robotCode    = String(payload.robotCode    || '').trim();
      const corpId       = String(payload.corpId       || '').trim();
      const agentId      = String(payload.agentId      || '').trim();

      if (!clientId) {
        return { ok: false, message: '请填写 Client ID（AppKey）。' };
      }
      if (!clientSecret) {
        return { ok: false, message: '请填写 Client Secret（AppSecret）。' };
      }

      const items = [
        { key: 'channels.dingtalk.enabled',      type: 'bool',   value: 'true' },
        { key: 'channels.dingtalk.clientId',      type: 'string', value: clientId },
        { key: 'channels.dingtalk.clientSecret',  type: 'string', value: clientSecret },
      ];

      if (robotCode) items.push({ key: 'channels.dingtalk.robotCode', type: 'string', value: robotCode });
      if (corpId)    items.push({ key: 'channels.dingtalk.corpId',    type: 'string', value: corpId });
      if (agentId)   items.push({ key: 'channels.dingtalk.agentId',   type: 'string', value: agentId });

      host.log('开始应用钉钉配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('钉钉配置应用完成。');
      return { ...result, logged: true };
    }
  },

  diagnostics: {
    async config({ host }) {
      const clientId     = await host.readConfig('channels.dingtalk.clientId');
      const clientSecret = await host.readConfig('channels.dingtalk.clientSecret');

      if (!clientId || !clientSecret) {
        return { name: '钉钉配置完整性', ok: false, message: '缺少 Client ID 或 Client Secret。' };
      }

      return { name: '钉钉配置完整性', ok: true, message: '钉钉已配置。' };
    }
  }
};
