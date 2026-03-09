function readText(value) {
  return String(value || '').trim();
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const baseUrl   = readText(payload.baseUrl);
      const botSecret = readText(payload.botSecret);

      if (!baseUrl)   return { ok: false, message: '请填写 Nextcloud 服务地址。' };
      if (!botSecret) return { ok: false, message: '请填写 Bot Secret。' };

      const items = [
        { key: 'channels.nextcloud-talk.enabled',   type: 'bool',   value: 'true' },
        { key: 'channels.nextcloud-talk.baseUrl',    type: 'string', value: baseUrl },
        { key: 'channels.nextcloud-talk.botSecret',  type: 'string', value: botSecret }
      ];

      host.log('开始应用 Nextcloud Talk 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('Nextcloud Talk 配置应用完成。');
      return { ...result, logged: true };
    }
  },
  diagnostics: {
    async config({ host }) {
      const baseUrl   = readText(await host.readConfig('channels.nextcloud-talk.baseUrl'));
      const botSecret = readText(await host.readConfig('channels.nextcloud-talk.botSecret'));
      if (baseUrl && botSecret) {
        return { name: 'Nextcloud Talk 配置完整性', ok: true, message: 'Nextcloud Talk 已配置。' };
      }
      return { name: 'Nextcloud Talk 配置完整性', ok: false, message: '缺少服务地址或 Bot Secret。' };
    }
  }
};
