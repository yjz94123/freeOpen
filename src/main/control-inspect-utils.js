function parseCommandLine(input) {
  const value = String(input || '').trim();
  if (!value) return [];
  const result = [];
  let current = '';
  let quote = null;

  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (/\s/.test(ch)) {
      if (current) {
        result.push(current);
        current = '';
      }
      continue;
    }

    current += ch;
  }

  if (current) result.push(current);
  return result;
}

function stripAnsi(text) {
  return String(text || '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
}

function escapeRegExp(text) {
  return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function unquoteValue(value) {
  const text = String(value || '').trim();
  if (text.length >= 2 && (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith('\'') && text.endsWith('\''))
  )) {
    return text.slice(1, -1).trim();
  }
  return text;
}

function parseConfigGetValue(output, key = '') {
  const lines = stripAnsi(output)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return '';

  const keyText = String(key || '').trim();
  if (keyText) {
    const pattern = new RegExp(`^${escapeRegExp(keyText)}\\s*[:=]\\s*(.+)$`, 'i');
    for (let i = lines.length - 1; i >= 0; i--) {
      const match = lines[i].match(pattern);
      if (match && match[1]) return unquoteValue(match[1]);
    }
  }

  for (let i = lines.length - 1; i >= 0; i--) {
    const match = lines[i].match(/^(?:value|result|output)\s*[:=]\s*(.+)$/i);
    if (match && match[1]) return unquoteValue(match[1]);
  }

  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (/^\[(?:debug|info|warn|warning|error)\]/i.test(line)) continue;
    if (/^(?:debug|info|warn|warning)\b/i.test(line)) continue;
    if (/^(?:>\s*)?openclaw\b/i.test(line)) continue;
    return unquoteValue(line);
  }

  return unquoteValue(lines[lines.length - 1]);
}

function toCommandText(args) {
  if (!Array.isArray(args) || args.length === 0) return '';
  return `openclaw ${args.join(' ')}`;
}

function detectCliSource(entry, managedRoot) {
  if (!entry) return 'none';
  if (!managedRoot) return 'system';
  const normalizedEntry = String(entry);
  return normalizedEntry.startsWith(String(managedRoot)) ? 'managed' : 'system';
}

function formatCliSource(source) {
  if (source === 'managed') return '本地托管';
  if (source === 'system') return '系统环境';
  return '未安装';
}

function resolveStartPlan(settings, commands, helpText, defaultPort) {
  const customArgs = parseCommandLine(settings && settings.startCommand);
  if (customArgs.length > 0) {
    return {
      status: 'available',
      command: customArgs.join(' '),
      detail: '使用配置中的自定义启动命令。',
      followup: ''
    };
  }

  const safeCommands = commands && typeof commands.has === 'function' ? commands : new Set();
  const safeHelp = String(helpText || '');
  const has = (name) => (
    safeCommands.size > 0
      ? safeCommands.has(name)
      : new RegExp(`\\b${name}\\b`, 'i').test(safeHelp)
  );

  if (has('gateway')) {
    const port = Number(settings && settings.gatewayPort) || Number(defaultPort) || 18789;
    const args = ['gateway', '--port', String(port)];
    if (settings && settings.allowUnconfiguredGateway) args.push('--allow-unconfigured');
    return {
      status: 'available',
      command: toCommandText(args),
      detail: '默认以独立后台模式启动 gateway。',
      followup: has('dashboard') ? 'openclaw dashboard' : ''
    };
  }

  if (has('dashboard')) {
    return {
      status: 'degraded',
      command: 'openclaw dashboard',
      detail: '可打开控制台，但无法自动拉起 gateway。',
      followup: ''
    };
  }

  return {
    status: 'unavailable',
    command: '',
    detail: '未检测到 gateway/dashboard 且未配置自定义启动命令。',
    followup: ''
  };
}

function tryParseStatusJson(output) {
  const text = String(output || '').trim();
  if (!text) return null;

  const candidates = [text, ...text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)];
  for (const candidate of candidates) {
    if (!candidate.startsWith('{') || !candidate.endsWith('}')) continue;
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      // Ignore malformed JSON fragments.
    }
  }
  return null;
}

function flattenStatusFacts(value, prefix = '', facts = []) {
  if (value == null) return facts;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      flattenStatusFacts(value[i], `${prefix}[${i}]`, facts);
    }
    return facts;
  }
  if (typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      const nextPrefix = prefix ? `${prefix}.${key}` : key;
      flattenStatusFacts(nested, nextPrefix, facts);
    }
    return facts;
  }

  facts.push({
    path: String(prefix || ''),
    value: String(value || '')
  });
  return facts;
}

function matchMissingConfig(text) {
  return (
    /\bmissing config\b/i.test(text) ||
    /\bconfig(?:uration)?\b[^.\n]{0,80}\bmissing\b/i.test(text) ||
    /\bnot configured\b/i.test(text) ||
    /\bunconfigured\b/i.test(text) ||
    /\bsetup required\b/i.test(text)
  );
}

function matchRepairSignal(text) {
  return (
    /\brecommendation\s*:\s*.*\b(?:doctor|repair|fix)\b/i.test(text) ||
    /\b(?:doctor|repair|fix)\b[^.\n]{0,80}\brecommended\b/i.test(text) ||
    /\bservice config\b[^.\n]{0,80}\b(?:issue|invalid|error|failed)\b/i.test(text) ||
    /\bconfig validation failed\b/i.test(text) ||
    /\b(?:failed to load|not loaded)\b[^.\n]{0,80}\b(?:config|service)\b/i.test(text) ||
    /\b(?:config|service)\b[^.\n]{0,80}\b(?:failed to load|not loaded)\b/i.test(text)
  );
}

function classifyGatewayStatus(output) {
  const text = String(output || '');
  const parsed = tryParseStatusJson(text);
  const facts = flattenStatusFacts(parsed);

  let missingConfig = false;
  let suggestsRepair = false;

  for (const fact of facts) {
    const path = fact.path.toLowerCase();
    const value = fact.value.toLowerCase();
    if (!value) continue;

    const pathIndicatesConfig = /config|setup/.test(path);
    const pathIndicatesAdvice = /recommend|advice|suggest/.test(path);
    const pathIndicatesHealth = /status|state|health/.test(path);

    if (
      pathIndicatesConfig &&
      /(missing|not[\s_-]*configured|unconfigured|unset|empty)/i.test(value)
    ) {
      missingConfig = true;
    }

    if (
      (pathIndicatesAdvice && /(doctor|repair|fix)/i.test(value)) ||
      (pathIndicatesHealth && /(error|failed|degraded|unhealthy|broken)/i.test(value))
    ) {
      suggestsRepair = true;
    }
  }

  const summaryText = text.trim();
  if (!missingConfig && matchMissingConfig(summaryText)) missingConfig = true;
  if (!suggestsRepair && matchRepairSignal(summaryText)) suggestsRepair = true;

  if (missingConfig) suggestsRepair = false;

  return { missingConfig, suggestsRepair };
}

function statusMissingConfig(output) {
  return classifyGatewayStatus(output).missingConfig;
}

function statusSuggestsRepair(output) {
  return classifyGatewayStatus(output).suggestsRepair;
}

module.exports = {
  parseCommandLine,
  parseConfigGetValue,
  toCommandText,
  detectCliSource,
  formatCliSource,
  resolveStartPlan,
  classifyGatewayStatus,
  statusMissingConfig,
  statusSuggestsRepair
};
