const EXEC_DENY_TOKENS = new Set(['exec', 'bash']);
const TOOLS_PROFILE_VALUES = new Set(['full', 'coding', 'messaging', 'minimal']);
const SANDBOX_MODE_VALUES = new Set(['off', 'non-main', 'all']);
const EXEC_HOST_VALUES = new Set(['sandbox', 'gateway', 'node']);
const EXEC_SECURITY_VALUES = new Set(['deny', 'allowlist', 'full']);
const EXEC_ASK_VALUES = new Set(['off', 'on-miss', 'always']);

function parseJsonSafe(raw, fallback) {
  if (raw == null || raw === '') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function toStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item || '').trim())
    .filter(Boolean);
}

function normalizeBool(value, fallback = true) {
  if (typeof value === 'boolean') return value;
  const text = String(value || '').trim().toLowerCase();
  if (text === 'true') return true;
  if (text === 'false') return false;
  return fallback;
}

function normalizeEnum(value, allowed, fallback) {
  const text = String(value || '').trim().toLowerCase();
  if (allowed.has(text)) return text;
  return fallback;
}

function isExecDenied(denyList) {
  for (const raw of denyList) {
    const token = String(raw || '').trim().toLowerCase();
    if (EXEC_DENY_TOKENS.has(token)) return true;
  }
  return false;
}

function removeExecDenyTokens(denyList) {
  return denyList.filter((item) => !EXEC_DENY_TOKENS.has(String(item || '').trim().toLowerCase()));
}

module.exports = {
  actions: {
    async loadCurrent({ host }) {
      let denyList = [];
      let toolsProfile = 'full';
      let sandboxMode = 'non-main';
      let execHost = 'sandbox';
      let execSecurity = 'deny';
      let execAsk = 'on-miss';
      let webSearchEnabled = true;
      let webFetchEnabled = true;
      let elevatedEnabled = false;

      try {
        const [
          denyRaw,
          profileRaw,
          sandboxModeRaw,
          execHostRaw,
          execSecurityRaw,
          execAskRaw,
          webSearchRaw,
          webFetchRaw,
          elevatedRaw
        ] = await Promise.all([
          host.readConfig('tools.deny'),
          host.readConfig('tools.profile'),
          host.readConfig('agents.defaults.sandbox.mode'),
          host.readConfig('tools.exec.host'),
          host.readConfig('tools.exec.security'),
          host.readConfig('tools.exec.ask'),
          host.readConfig('tools.web.search.enabled'),
          host.readConfig('tools.web.fetch.enabled'),
          host.readConfig('tools.elevated.enabled')
        ]);

        denyList = toStringArray(parseJsonSafe(denyRaw, []));
        toolsProfile = normalizeEnum(profileRaw, TOOLS_PROFILE_VALUES, 'full');
        sandboxMode = normalizeEnum(sandboxModeRaw, SANDBOX_MODE_VALUES, 'non-main');
        execHost = normalizeEnum(execHostRaw, EXEC_HOST_VALUES, 'sandbox');
        execSecurity = normalizeEnum(
          execSecurityRaw,
          EXEC_SECURITY_VALUES,
          execHost === 'sandbox' ? 'deny' : 'allowlist'
        );
        execAsk = normalizeEnum(execAskRaw, EXEC_ASK_VALUES, 'on-miss');
        webSearchEnabled = normalizeBool(webSearchRaw, true);
        webFetchEnabled = normalizeBool(webFetchRaw, true);
        elevatedEnabled = normalizeBool(elevatedRaw, false);
      } catch {
        // 保持默认值，避免阻断页面渲染
      }

      return {
        ok: true,
        fieldValues: {
          toolsProfile,
          sandboxMode,
          execHost,
          execSecurity,
          execAsk,
          execEnabled: !isExecDenied(denyList),
          webSearchEnabled,
          webFetchEnabled,
          elevatedEnabled
        }
      };
    },

    async apply({ payload, host }) {
      const toolsProfile = normalizeEnum(payload.toolsProfile, TOOLS_PROFILE_VALUES, 'full');
      const sandboxMode = normalizeEnum(payload.sandboxMode, SANDBOX_MODE_VALUES, 'non-main');
      const execHost = normalizeEnum(payload.execHost, EXEC_HOST_VALUES, 'sandbox');
      const execSecurity = normalizeEnum(
        payload.execSecurity,
        EXEC_SECURITY_VALUES,
        execHost === 'sandbox' ? 'deny' : 'allowlist'
      );
      const execAsk = normalizeEnum(payload.execAsk, EXEC_ASK_VALUES, 'on-miss');
      const execEnabled = Boolean(payload.execEnabled);
      const webSearchEnabled = Boolean(payload.webSearchEnabled);
      const webFetchEnabled = Boolean(payload.webFetchEnabled);
      const elevatedEnabled = Boolean(payload.elevatedEnabled);

      const items = [];

      items.push({
        key: 'tools.profile',
        type: 'string',
        value: toolsProfile
      });
      items.push({
        key: 'agents.defaults.sandbox.mode',
        type: 'string',
        value: sandboxMode
      });
      items.push({
        key: 'tools.exec.host',
        type: 'string',
        value: execHost
      });
      items.push({
        key: 'tools.exec.security',
        type: 'string',
        value: execSecurity
      });
      items.push({
        key: 'tools.exec.ask',
        type: 'string',
        value: execAsk
      });

      try {
        const denyRaw = await host.readConfig('tools.deny');
        const currentDeny = toStringArray(parseJsonSafe(denyRaw, []));
        let nextDeny = removeExecDenyTokens(currentDeny);
        if (!execEnabled) {
          nextDeny = [...nextDeny, 'exec'];
        }
        items.push({
          key: 'tools.deny',
          type: 'json',
          value: JSON.stringify(nextDeny)
        });
      } catch {
        // 读取失败时，仅在需要禁用 exec 时写入最小 deny，避免误清空现有 deny 列表
        if (!execEnabled) {
          items.push({
            key: 'tools.deny',
            type: 'json',
            value: JSON.stringify(['exec'])
          });
        }
      }

      items.push({
        key: 'tools.web.search.enabled',
        type: 'bool',
        value: String(webSearchEnabled)
      });

      items.push({
        key: 'tools.web.fetch.enabled',
        type: 'bool',
        value: String(webFetchEnabled)
      });
      items.push({
        key: 'tools.elevated.enabled',
        type: 'bool',
        value: String(elevatedEnabled)
      });

      return host.applyConfig(items);
    }
  }
};
