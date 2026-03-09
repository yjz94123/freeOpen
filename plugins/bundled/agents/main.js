// 静态 fallback 选项（当 openclaw 未安装或 models.providers 为空时使用）
const STATIC_MODEL_OPTIONS = [
  { label: 'deepseek / deepseek-chat', value: 'deepseek/deepseek-chat' },
  { label: 'openai / gpt-4o-mini', value: 'openai/gpt-4o-mini' },
  { label: 'openai / gpt-4o', value: 'openai/gpt-4o' },
  { label: 'anthropic / claude-3-5-sonnet-latest', value: 'anthropic/claude-3-5-sonnet-latest' },
  { label: 'google / gemini-2.0-flash', value: 'google/gemini-2.0-flash' },
];

const CUSTOM_OPTION = { label: '自定义…', value: '__custom__' };

function buildModelOptions(providers) {
  if (!providers || typeof providers !== 'object') return null;

  const options = [];
  const seen = new Set();

  for (const [providerKey, provider] of Object.entries(providers)) {
    const models = Array.isArray(provider.models) ? provider.models : [];
    for (const m of models) {
      const modelId = typeof m === 'string' ? m : (m && m.id);
      if (!modelId) continue;
      const value = `${providerKey}/${modelId}`;
      if (seen.has(value)) continue;
      seen.add(value);
      options.push({ label: `${providerKey} / ${modelId}`, value });
    }
  }

  return options.length > 0 ? options : null;
}

module.exports = {
  actions: {
    async loadModels({ host }) {
      try {
        const raw = await host.readConfig('models.providers');
        if (raw) {
          const providers = JSON.parse(raw);
          const dynamic = buildModelOptions(providers);
          if (dynamic) {
            return { ok: true, fieldOptions: { primaryModel: [...dynamic, CUSTOM_OPTION] } };
          }
        }
      } catch {
        // 解析失败或 openclaw 未安装，静默回退
      }
      return { ok: true, fieldOptions: { primaryModel: [...STATIC_MODEL_OPTIONS, CUSTOM_OPTION] } };
    },

    async apply({ payload, host }) {
      const items = [];

      // 处理模型选择（支持 select + 自定义输入）
      let primaryModel = String(payload.primaryModel || '').trim();
      if (primaryModel === '__custom__') {
        primaryModel = String(payload.primaryModelCustom || '').trim();
      }
      if (primaryModel && primaryModel !== '__custom__') {
        items.push({ key: 'agents.defaults.model.primary', type: 'string', value: primaryModel });
      }

      const compactionMode = String(payload.compactionMode || '').trim();
      if (compactionMode) {
        items.push({ key: 'agents.defaults.compaction.mode', type: 'string', value: compactionMode });
      }

      const commandsNative = String(payload.commandsNative || '').trim();
      if (commandsNative) {
        items.push({ key: 'commands.native', type: 'string', value: commandsNative });
      }

      const commandsNativeSkills = String(payload.commandsNativeSkills || '').trim();
      if (commandsNativeSkills) {
        items.push({ key: 'commands.nativeSkills', type: 'string', value: commandsNativeSkills });
      }

      if (payload.commandsRestart !== undefined) {
        items.push({ key: 'commands.restart', type: 'bool', value: String(Boolean(payload.commandsRestart)) });
      }

      const commandsOwnerDisplay = String(payload.commandsOwnerDisplay || '').trim();
      if (commandsOwnerDisplay) {
        items.push({ key: 'commands.ownerDisplay', type: 'string', value: commandsOwnerDisplay });
      }

      if (items.length === 0) {
        return { ok: false, message: '没有可写入的配置项。' };
      }

      return host.applyConfig(items);
    }
  }
};
