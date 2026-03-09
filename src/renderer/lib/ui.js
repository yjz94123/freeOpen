export const CONFIG_TYPES = ['string', 'number', 'bool', 'json'];
export const MKT_ICONS = {
  'com.openclaw.feishu': { bg: '#1665D8', label: '飞' },
  'com.openclaw.dingtalk': { bg: '#1677FF', label: '钉' },
  'com.openclaw.wecom': { bg: '#07C160', label: '微' },
  'com.openclaw.slack': { bg: '#4A154B', label: 'S' },
  'com.openclaw.telegram': { bg: '#2AABEE', label: 'T' },
  'com.openclaw.ai-providers': { bg: '#6366f1', label: 'AI' },
  'com.openclaw.ollama': { bg: '#374151', label: 'Ol' },
  'com.openclaw.knowledge-base': { bg: '#0891b2', label: 'KB' },
  'com.openclaw.image-gen': { bg: '#7c3aed', label: 'Img' },
  'com.openclaw.github': { bg: '#24292e', label: '' },
  'com.openclaw.gitlab': { bg: '#E24329', label: 'GL' },
  'com.openclaw.jira': { bg: '#0052CC', label: 'J' },
  'com.openclaw.notion': { bg: '#191919', label: 'N' },
  'com.openclaw.confluence': { bg: '#0052CC', label: 'C' },
  'com.openclaw.webhook': { bg: '#0f766e', label: '<>' },
  'com.openclaw.scheduler': { bg: '#b45309', label: 'Sc' },
  'com.openclaw.monitor': { bg: '#dc2626', label: 'Mo' }
};
export const ACTION_LABELS = {
  install: '安装',
  update: '更新',
  start: '启动',
  uninstall: '卸载',
  repair: '修复',
  reinstall: '重新安装'
};
export const STATUS_TEXT = {
  pending: '等待',
  running: '进行中',
  done: '完成',
  skipped: '跳过',
  error: '失败'
};
export const RUNNING_DISABLED_BUTTON_IDS = new Set([
  'installBtn',
  'updateBtn',
  'startBtn',
  'repairBtn',
  'reinstallBtn',
  'uninstallBtn',
  'saveSettingsBtn',
  'applyConfigBtn',
  'addConfigBtn',
  'diagnoseBtn',
  'exportSettingsBtn',
  'importSettingsBtn',
  'installerUpdateBtn',
  'openclawUpdateBtn',
  'refreshPluginCatalogBtn',
  'refreshLocalPluginsBtn',
  'mktRefreshBtn',
  'controlRefreshBtn'
]);
export const DEFAULT_SETTINGS_FORM = {
  downloadUrl: '',
  installerUpdateUrl: '',
  pluginRegistryUrl: '',
  version: '',
  packageName: '',
  startCommand: '',
  gatewayHost: '',
  gatewayPort: '',
  allowUnconfiguredGateway: false,
  skipDepInstall: false,
  forceDepInstall: false,
  showRawErrors: false,
  httpProxy: '',
  httpsProxy: '',
  minimizeToTray: true
};

export function mergeClassNames(...names) {
  return names.filter(Boolean).join(' ');
}

export function formatTime() {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function getLogLineClass(raw) {
  if (/失败|错误|error/i.test(raw)) return 'log-line log-error';
  if (/警告|warn/i.test(raw)) return 'log-line log-warn';
  if (/完成|就绪|成功|ready|done/i.test(raw)) return 'log-line log-success';
  return 'log-line';
}

export function normalizeConfigType(type) {
  return CONFIG_TYPES.includes(type) ? type : 'string';
}

export function normalizeConfigRow(row = {}) {
  return {
    key: row && row.key != null ? String(row.key) : '',
    type: normalizeConfigType(row && row.type != null ? String(row.type) : 'string'),
    value: row && row.value != null ? String(row.value) : ''
  };
}

export function normalizeDiagnoseState(next = {}) {
  return {
    visible: Boolean(next.visible),
    loading: Boolean(next.loading),
    items: Array.isArray(next.items)
      ? next.items.map((item) => ({
          ok: Boolean(item && item.ok),
          name: item && item.name != null ? String(item.name) : '',
          message: item && item.message != null ? String(item.message) : ''
        }))
      : [],
    error: next.error != null ? String(next.error) : ''
  };
}

export function normalizeSettings(next = {}) {
  return {
    ...DEFAULT_SETTINGS_FORM,
    ...next,
    allowUnconfiguredGateway: Boolean(next.allowUnconfiguredGateway),
    skipDepInstall: Boolean(next.skipDepInstall),
    forceDepInstall: Boolean(next.forceDepInstall),
    showRawErrors: Boolean(next.showRawErrors),
    minimizeToTray: next.minimizeToTray !== false
  };
}

export function getMarketplaceBadge(plugin) {
  if (plugin.source === 'community') return { className: 'mkt-badge mkt-badge-community', text: '开源' };
  if (plugin.bundled && plugin.installed) return { className: 'mkt-badge mkt-badge-installed', text: '内置已装' };
  if (plugin.installed) return { className: 'mkt-badge mkt-badge-installed', text: '已安装' };
  if (plugin.comingSoon) return { className: 'mkt-badge mkt-badge-soon', text: '即将推出' };
  return { className: 'mkt-badge mkt-badge-available', text: '可安装' };
}

export function buildPluginCatalogItems(remoteList, localList, busyIds, running) {
  const localMap = new Map((Array.isArray(localList) ? localList : []).map((plugin) => [plugin.id, plugin]));
  const items = [];

  for (const plugin of Array.isArray(remoteList) ? remoteList : []) {
    const local = localMap.get(plugin.id) || null;
    const parts = [];
    if (plugin.version) parts.push(`远端 ${plugin.version}`);
    if (local && local.version) parts.push(`本地 ${local.version}`);
    if (!local && plugin.installedVersion) parts.push(`本地 ${plugin.installedVersion}`);
    if (plugin.bundled || (local && local.source === 'bundled')) parts.push('内置');
    if (parts.length === 0) parts.push('未安装');

    let action = null;
    if (!plugin.error) {
      if (plugin.bundled || (local && local.source === 'bundled')) {
        action = { type: 'none', disabled: true, label: '内置', className: 'btn btn-outline btn-sm plugin-install-btn' };
      } else if (!plugin.installable) {
        action = { type: 'none', disabled: true, label: '不可安装', className: 'btn btn-outline btn-sm plugin-install-btn' };
      } else if (!plugin.installed && !local) {
        action = {
          type: 'install',
          disabled: Boolean(running || busyIds[plugin.id]),
          label: busyIds[plugin.id] ? '安装中…' : '安装',
          className: 'btn btn-outline btn-sm plugin-install-btn'
        };
      } else if (plugin.hasUpdate) {
        action = {
          type: 'install',
          disabled: Boolean(running || busyIds[plugin.id]),
          label: busyIds[plugin.id] ? '更新中…' : `更新到 ${plugin.version}`,
          className: 'btn btn-outline btn-sm plugin-install-btn'
        };
      } else {
        action = { type: 'none', disabled: true, label: '已最新', className: 'btn btn-outline btn-sm plugin-install-btn' };
      }
    }

    items.push({
      id: plugin.id,
      name: plugin.name || plugin.id,
      meta: parts.join(' · '),
      error: plugin.error || '',
      action
    });
    localMap.delete(plugin.id);
  }

  for (const plugin of localMap.values()) {
    items.push({
      id: plugin.id,
      name: plugin.name || plugin.id,
      meta: `本地 ${plugin.version} · ${plugin.source === 'bundled' ? '内置' : '已安装'}`,
      error: plugin.loadError || '',
      action: null
    });
  }

  return items;
}

export function getInitialFieldValue(field) {
  if (field.type === 'checkbox') return Boolean(field.defaultValue);
  if (field.defaultValue == null) return '';
  return String(field.defaultValue);
}

export function matchesShowWhen(rule, values) {
  if (!rule || typeof rule !== 'object') return true;
  const current = values[rule.field];
  if (rule.equals != null) return String(current) === String(rule.equals);
  if (Array.isArray(rule.oneOf)) {
    return rule.oneOf.map(String).includes(String(current));
  }
  return true;
}
