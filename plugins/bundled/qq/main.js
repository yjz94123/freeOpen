function extractDetail(result) {
  const text = String((result && result.output) || '');
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return '';
  const last = lines[lines.length - 1];
  return last.length > 200 ? `${last.slice(0, 197)}...` : last;
}

module.exports = {
  actions: {
    async install({ host }) {
      if (typeof host.runOpenclaw !== 'function') {
        return { ok: false, message: '当前安装器版本不支持插件安装动作。' };
      }
      host.log('正在安装 QQ Bot 插件：openclaw plugins install @sliverp/qqbot@latest …');
      const result = await host.runOpenclaw(['plugins', 'install', '@sliverp/qqbot@latest']);
      if (result && result.code === 0) {
        host.log('@sliverp/qqbot 安装完成。');
        return { ok: true, logged: true, message: 'QQ Bot 插件安装成功，请继续执行"QQ 初始化"。' };
      }
      const detail = extractDetail(result);
      if (detail) host.log(`安装失败详情：${detail}`);
      return {
        ok: false,
        logged: true,
        message: detail ? `插件安装失败：${detail}` : '插件安装失败，请检查网络或 openclaw 版本。'
      };
    },

    async setup({ host }) {
      if (typeof host.runOpenclaw !== 'function') {
        return { ok: false, message: '当前安装器版本不支持此动作。' };
      }
      host.log('正在执行 openclaw china setup …');
      const result = await host.runOpenclaw(['china', 'setup']);
      if (result && result.code === 0) {
        host.log('QQ 初始化完成。');
        return { ok: true, logged: true, message: 'QQ 初始化完成，请填写下方配置后点击"应用 QQ 配置"。' };
      }
      const detail = extractDetail(result);
      if (detail) host.log(`初始化输出：${detail}`);
      return {
        ok: false,
        logged: true,
        message: detail ? `初始化失败：${detail}` : '初始化失败，请确认 openclaw china 命令已安装。'
      };
    },

    async apply({ payload, host }) {
      const httpApiUrl = String(payload.httpApiUrl || '').trim();
      const token      = String(payload.token      || '').trim();

      if (!httpApiUrl) {
        return { ok: false, message: '请填写 OneBot HTTP API 地址。' };
      }

      const items = [
        { key: 'channels.qq.enabled',    type: 'bool',   value: 'true' },
        { key: 'channels.qq.httpApiUrl', type: 'string', value: httpApiUrl },
      ];

      if (token) items.push({ key: 'channels.qq.token', type: 'string', value: token });

      host.log('开始应用 QQ 配置…');
      const result = await host.applyConfig(items);
      if (result.ok) host.log('QQ 配置应用完成。');
      return { ...result, logged: true };
    }
  },

  diagnostics: {
    async config({ host }) {
      const httpApiUrl = await host.readConfig('channels.qq.httpApiUrl');
      if (!httpApiUrl) {
        return { name: 'QQ 配置完整性', ok: false, message: '缺少 OneBot HTTP API 地址。' };
      }
      return { name: 'QQ 配置完整性', ok: true, message: 'QQ 已配置。' };
    }
  }
};
