module.exports = {
  actions: {
    async apply({ payload, host }) {
      const items = [];

      const gatewayMode = String(payload.gatewayMode || '').trim();
      if (gatewayMode) {
        items.push({ key: 'gateway.mode', type: 'string', value: gatewayMode });
      }

      const authMode = String(payload.authMode || '').trim();
      if (authMode) {
        items.push({ key: 'gateway.auth.mode', type: 'string', value: authMode });
      }

      const authToken = String(payload.authToken || '').trim();
      if (authToken) {
        items.push({ key: 'gateway.auth.token', type: 'string', value: authToken });
      }

      if (items.length === 0) {
        return { ok: false, message: '没有可写入的配置项。' };
      }

      return host.applyConfig(items);
    }
  }
};
