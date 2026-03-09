// Provider metadata: default baseUrl, default model, api protocol, optional flags
// api: 'openai-completions' for OpenAI-compatible endpoints, 'anthropic-messages' for Anthropic
const OAI = 'openai-completions';
const ANT = 'anthropic-messages';

const PROVIDERS = {
  openai:      { base: 'https://api.openai.com/v1',                              model: 'gpt-4o-mini',                                    api: OAI },
  anthropic:   { base: 'https://api.anthropic.com/v1',                           model: 'claude-3-5-sonnet-latest',                       api: ANT },
  google:      { base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash', extra: ['projectId'],         api: OAI },
  deepseek:    { base: 'https://api.deepseek.com/v1',                            model: 'deepseek-chat',                                  api: OAI },
  groq:        { base: 'https://api.groq.com/openai/v1',                         model: 'llama-3.3-70b-versatile',                        api: OAI },
  mistral:     { base: 'https://api.mistral.ai/v1',                              model: 'mistral-large-latest',                           api: OAI },
  xai:         { base: 'https://api.x.ai/v1',                                    model: 'grok-2-latest',                                  api: OAI },
  together:    { base: 'https://api.together.xyz/v1',                            model: 'meta-llama/Llama-3-70b-chat-hf',                 api: OAI },
  openrouter:  { base: 'https://openrouter.ai/api/v1',                           model: 'openai/gpt-4o',                                  api: OAI },
  nvidia:      { base: 'https://integrate.api.nvidia.com/v1',                    model: 'nvidia/llama-3.1-nemotron-70b-instruct',         api: OAI },
  huggingface: { base: 'https://api-inference.huggingface.co/v1',                model: '',                                               api: OAI },
  cerebras:    { base: 'https://api.cerebras.ai/v1',                             model: 'llama-3.3-70b',                                  api: OAI },
  azure:       { base: null, model: 'gpt-4o-mini', extra: ['apiVersion', 'resource'],                                                     api: OAI },
  moonshot:    { base: 'https://api.moonshot.cn/v1',                             model: 'moonshot-v1-8k',                                 api: OAI },
  minimax:     { base: 'https://api.minimax.chat/v1',                            model: 'MiniMax-Text-01',                                api: OAI },
  qwen:        { base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',      model: 'qwen-plus',                                      api: OAI },
  volcengine:  { base: 'https://ark.cn-beijing.volces.com/api/v3',               model: '',                                               api: OAI },
  qianfan:     { base: 'https://qianfan.baidubce.com/v2',                        model: 'ernie-4.5-turbo-128k',                           api: OAI },
  ollama:      { base: 'http://localhost:11434/v1',                              model: 'llama3.2',  noKeyRequired: true,                 api: OAI },
  vllm:        { base: 'http://localhost:8000/v1',                               model: '',          noKeyRequired: true,                 api: OAI },
  litellm:     { base: 'http://localhost:4000',                                  model: '',          noKeyRequired: true,                 api: OAI },
};

function getLegacyItems(provider, values) {
  const meta = PROVIDERS[provider];
  if (!meta) return null;
  const prefix = `models.${provider}`;
  const items = [];
  if (meta.api)       items.push({ key: `${prefix}.api`,     type: 'string', value: meta.api });
  if (values.apiKey)  items.push({ key: `${prefix}.apiKey`,  type: 'string', value: values.apiKey });
  if (values.baseUrl) items.push({ key: `${prefix}.baseUrl`, type: 'string', value: values.baseUrl });
  if (values.model)   items.push({ key: `${prefix}.model`,   type: 'string', value: values.model });
  for (const field of meta.extra || []) {
    if (values[field]) items.push({ key: `${prefix}.${field}`, type: 'string', value: values[field] });
  }
  return items;
}

function getModernItem(provider, values) {
  const meta = PROVIDERS[provider];
  if (!meta || provider === 'other') return null;
  const baseUrl = values.baseUrl || meta.base;
  const model = values.model || meta.model;
  if (!baseUrl || !model) return null; // azure requires explicit baseUrl
  return {
    key: `models.providers.${provider}`,
    type: 'json',
    value: JSON.stringify({
      api: meta.api,
      baseUrl,
      apiKey: values.apiKey || undefined,
      models: [{ id: model, name: model }]
    })
  };
}

function getOpenAICompatItems(values) {
  const items = [];
  items.push({ key: 'models.openai.api', type: 'string', value: OAI });
  if (values.apiKey)  items.push({ key: 'models.openai.apiKey', type: 'string', value: values.apiKey });
  if (values.baseUrl) items.push({ key: 'models.openai.baseUrl', type: 'string', value: values.baseUrl });
  if (values.model)   items.push({ key: 'models.openai.model', type: 'string', value: values.model });
  return items;
}

function getDiagnosticKeys(provider, customKey) {
  if (provider === 'other') return customKey ? [customKey] : [];
  if (!PROVIDERS[provider]) return [];
  return [`models.providers.${provider}.apiKey`, `models.${provider}.apiKey`];
}

function readText(value) {
  return String(value || '').trim();
}

async function detectProviderConfig(host, provider) {
  const keys = getDiagnosticKeys(provider, '');
  for (const key of keys) {
    const value = readText(await host.readConfig(key));
    if (value) {
      return { ok: true, message: `${provider} 的 API Key 已配置。` };
    }
  }

  // Old OpenClaw versions may store DeepSeek key under OpenAI key
  if (provider === 'deepseek') {
    const compat = readText(await host.readConfig('models.openai.apiKey'));
    if (compat) {
      return { ok: true, message: 'DeepSeek 已配置（检测到 OpenAI 兼容键）。' };
    }
  }

  if (!PROVIDERS[provider] || !PROVIDERS[provider].noKeyRequired) {
    return { ok: false, message: `未检测到 ${provider} 的 API Key。` };
  }

  const legacyBaseUrl = readText(await host.readConfig(`models.${provider}.baseUrl`));
  const legacyModel = readText(await host.readConfig(`models.${provider}.model`));
  if (legacyBaseUrl || legacyModel) {
    return { ok: true, message: `${provider} 为本地服务，无需 API Key。` };
  }

  return { ok: false, message: `未检测到 ${provider} 的配置。` };
}

async function detectAnyCommonProvider(host) {
  const commonProviders = ['openai', 'deepseek', 'anthropic', 'qwen', 'moonshot'];
  for (const provider of commonProviders) {
    const result = await detectProviderConfig(host, provider);
    if (result.ok) return result;
  }
  return { ok: false, message: '未检测到 AI Key 配置。' };
}

module.exports = {
  actions: {
    async apply({ payload, host }) {
      const provider  = String(payload.provider  || '').trim();
      const customKey = String(payload.customKey || '').trim();
      const apiKey    = String(payload.apiKey    || '').trim();
      const baseUrl   = String(payload.baseUrl   || '').trim();
      const model     = String(payload.model     || '').trim();
      const apiVersion = String(payload.apiVersion || '').trim();
      const resource  = String(payload.resource  || '').trim();
      const projectId = String(payload.projectId || '').trim();

      const meta = PROVIDERS[provider];

      if (!meta && provider !== 'other') {
        return { ok: false, message: `未知模型：${provider}` };
      }
      if (provider === 'other' && !customKey) {
        return { ok: false, message: '请填写自定义 Key 名（Other）。' };
      }
      if (!apiKey && !meta?.noKeyRequired) {
        return { ok: false, message: '请填写 API Key。' };
      }
      if (provider === 'azure' && !baseUrl) {
        return { ok: false, message: 'Azure 需要填写 Base URL（部署端点）。' };
      }

      const values = { apiKey, baseUrl, model, apiVersion, resource, projectId };

      host.setPluginState('com.openclaw.ai-providers', { lastProvider: provider, lastCustomKey: customKey });
      host.log('开始应用 AI Key 配置…');

      // For "other", write the custom key directly
      if (provider === 'other') {
        const result = await host.applyConfig([{ key: customKey, type: 'string', value: apiKey }]);
        if (result.ok) host.log('AI Key 配置应用完成。');
        return { ...result, logged: true, compatibilityMode: 'custom' };
      }

      // Try modern JSON format first (models.providers.PROVIDER)
      const modernItem = getModernItem(provider, values);
      if (modernItem) {
        const modernResult = await host.applyConfig([modernItem]);
        if (modernResult.ok) {
          host.log('AI Key 配置应用完成。');
          return { ...modernResult, logged: true, compatibilityMode: 'modern' };
        }
        host.log('新版配置键写入失败，尝试旧版配置键…');
      }

      // Fall back to legacy flat keys (models.PROVIDER.apiKey)
      const legacyItems = getLegacyItems(provider, values);
      if (!legacyItems || legacyItems.length === 0) {
        return { ok: false, message: '没有可写入的配置项。', logged: true };
      }
      const result = await host.applyConfig(legacyItems);
      if (result.ok) {
        host.log('AI Key 配置应用完成。');
        return { ...result, logged: true, compatibilityMode: 'legacy' };
      }

      // DeepSeek on old OpenClaw may only support openai keys.
      if (provider === 'deepseek') {
        host.log('旧版配置键写入失败，尝试 OpenAI 兼容键…');
        const openaiCompatItems = getOpenAICompatItems(values);
        const compatResult = await host.applyConfig(openaiCompatItems);
        if (compatResult.ok) host.log('AI Key 配置应用完成。');
        return { ...compatResult, logged: true, compatibilityMode: 'openai' };
      }

      return { ...result, logged: true, compatibilityMode: 'legacy' };
    }
  },

  diagnostics: {
    async config({ host }) {
      const state = host.getPluginState('com.openclaw.ai-providers');
      const provider = state.lastProvider || 'openai';
      const customKey = state.lastCustomKey || '';

      if (customKey) {
        const customValue = readText(await host.readConfig(customKey));
        if (customValue) {
          return { name: 'AI Provider 配置完整性', ok: true, message: '自定义 Key 已配置。' };
        }
      }

      if (provider && provider !== 'other' && PROVIDERS[provider]) {
        const direct = await detectProviderConfig(host, provider);
        if (direct.ok) return { name: 'AI Provider 配置完整性', ...direct };
      }

      const fallback = await detectAnyCommonProvider(host);
      return { name: 'AI Provider 配置完整性', ...fallback };
    }
  }
};
