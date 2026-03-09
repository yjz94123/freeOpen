function readText(value) {
  return String(value || '').trim();
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const privateKey = readText(payload.privateKey);
      const relaysRaw  = readText(payload.relays);

      if (!privateKey) return { ok: false, message: '请填写 Nostr 私钥。' };
      if (!relaysRaw)  return { ok: false, message: '请填写至少一个 Relay 地址。' };

      const relays = relaysRaw.split(',').map((r) => r.trim()).filter(Boolean);

      const items = [
        { key: 'channels.nostr.enabled',    type: 'bool',   value: 'true' },
        { key: 'channels.nostr.privateKey', type: 'string', value: privateKey },
        { key: 'channels.nostr.relays',     type: 'json',   value: JSON.stringify(relays) }
      ];

      host.log('开始应用 Nostr 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('Nostr 配置应用完成。');
      return { ...result, logged: true };
    }
  },
  diagnostics: {
    async config({ host }) {
      const privateKey = readText(await host.readConfig('channels.nostr.privateKey'));
      if (privateKey) return { name: 'Nostr 配置完整性', ok: true, message: 'Nostr 已配置。' };
      return { name: 'Nostr 配置完整性', ok: false, message: '缺少私钥。' };
    }
  }
};
