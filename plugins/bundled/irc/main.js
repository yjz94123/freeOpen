function readText(value) {
  return String(value || '').trim();
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const host_   = readText(payload.host);
      const port    = readText(payload.port) || '6697';
      const nick    = readText(payload.nick);
      const tls     = payload.tls === true || payload.tls === 'true';
      const password = readText(payload.password);

      if (!host_) return { ok: false, message: '请填写 IRC 服务器地址。' };
      if (!nick)  return { ok: false, message: '请填写昵称（Nick）。' };

      const items = [
        { key: 'channels.irc.enabled', type: 'bool',   value: 'true' },
        { key: 'channels.irc.host',    type: 'string', value: host_ },
        { key: 'channels.irc.port',    type: 'string', value: port },
        { key: 'channels.irc.nick',    type: 'string', value: nick },
        { key: 'channels.irc.tls',     type: 'bool',   value: String(tls) }
      ];
      if (password) items.push({ key: 'channels.irc.password', type: 'string', value: password });

      host.log('开始应用 IRC 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('IRC 配置应用完成。');
      return { ...result, logged: true };
    }
  },
  diagnostics: {
    async config({ host }) {
      const h    = readText(await host.readConfig('channels.irc.host'));
      const nick = readText(await host.readConfig('channels.irc.nick'));
      if (h && nick) return { name: 'IRC 配置完整性', ok: true, message: 'IRC 已配置。' };
      return { name: 'IRC 配置完整性', ok: false, message: '缺少服务器地址或昵称。' };
    }
  }
};
