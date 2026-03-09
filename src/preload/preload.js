const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('appAPI', {
  startAction: (action) => ipcRenderer.send('renderer:action', action),
  onLog: (cb) => ipcRenderer.on('install:log', (_, msg) => cb(msg)),
  onState: (cb) => ipcRenderer.on('install:state', (_, payload) => cb(payload)),
  onStep: (cb) => ipcRenderer.on('install:step', (_, payload) => cb(payload)),
  onProgress: (cb) => ipcRenderer.on('install:progress', (_, payload) => cb(payload)),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  sendInput: (text) => ipcRenderer.send('renderer:stdin', text),
  applyConfig: (items) => ipcRenderer.invoke('config:apply', items),
  // 状态
  getStatus: () => ipcRenderer.invoke('openclaw:status'),
  getControlInfo: () => ipcRenderer.invoke('control:inspect'),
  // 对话框
  confirm: (opts) => ipcRenderer.invoke('dialog:confirm', opts),
  // 日志
  openLogsDir: () => ipcRenderer.invoke('logs:open'),
  // 诊断
  diagnose: () => ipcRenderer.invoke('system:diagnose'),
  // 配置导入导出
  exportSettings: () => ipcRenderer.invoke('settings:export'),
  importSettings: () => ipcRenderer.invoke('settings:import'),
  // 安装器自更新
  getInstallerUpdateStatus: () => ipcRenderer.invoke('installer:update-status'),
  downloadInstallerUpdate: () => ipcRenderer.invoke('installer:update-download'),
  onInstallerUpdateProgress: (cb) => ipcRenderer.on('installer:update-progress', (_, payload) => cb(payload)),
  // ── 新增 API ──────────────────────────────────────────────────────────────
  // Gateway 管理
  stopGateway: () => ipcRenderer.invoke('gateway:stop'),
  openGateway: () => ipcRenderer.invoke('gateway:open'),
  checkGateway: () => ipcRenderer.invoke('gateway:status-check'),
  onGatewayReady: (cb) => ipcRenderer.on('gateway:ready', (_, payload) => cb(payload)),
  onGatewayStopped: (cb) => ipcRenderer.on('gateway:stopped', (_, payload) => cb(payload)),
  // 开机自启
  getAutostartEnabled: () => ipcRenderer.invoke('app:autostart-get'),
  setAutostartEnabled: (enabled) => ipcRenderer.invoke('app:autostart-set', enabled),
  // 外部链接
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  copyText: (text) => ipcRenderer.invoke('clipboard:copy', text),
  // 版本
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  // 托盘设置
  setMinimizeToTray: (enabled) => ipcRenderer.invoke('app:minimize-to-tray-set', enabled),
  // 用户认证
  auth: {
    getToken: () => ipcRenderer.invoke('auth:getToken'),
    setToken: (token) => ipcRenderer.invoke('auth:setToken', token),
    clearToken: () => ipcRenderer.invoke('auth:clearToken'),
    login: (payload) => ipcRenderer.invoke('auth:login', payload),
    register: (payload) => ipcRenderer.invoke('auth:register', payload),
    me: () => ipcRenderer.invoke('auth:me'),
    getServerUrl: () => ipcRenderer.invoke('auth:getServerUrl'),
    setServerUrl: (url) => ipcRenderer.invoke('auth:setServerUrl', url)
  }
});

contextBridge.exposeInMainWorld('pluginHost', {
  listPanels: () => ipcRenderer.invoke('plugins:list-panels'),
  listLocalPlugins: () => ipcRenderer.invoke('plugins:list-local'),
  getCatalog: () => ipcRenderer.invoke('plugins:catalog'),
  listDiagnostics: () => ipcRenderer.invoke('plugins:list-diagnostics'),
  runPluginAction: (pluginId, actionId, payload) => ipcRenderer.invoke('plugins:run-action', {
    pluginId,
    actionId,
    payload
  }),
  installPlugin: (pluginId) => ipcRenderer.invoke('plugins:install', { pluginId }),
  runDiagnosticPlugin: (pluginId, diagnosticId) => ipcRenderer.invoke('plugins:run-diagnostic', {
    pluginId,
    diagnosticId
  }),
  applyConfig: (items) => ipcRenderer.invoke('config:apply', items),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  getOpenClawStatus: () => ipcRenderer.invoke('openclaw:status'),
  getMarketplace: () => ipcRenderer.invoke('marketplace:get'),
  installCommunityPlugin: (npmPackage, pluginId) =>
    ipcRenderer.invoke('marketplace:install-community', { npmPackage, pluginId }),
  installMarketplaceSkill: (skillId, name, repoUrl) =>
    ipcRenderer.invoke('marketplace:install-skill', { skillId, name, repoUrl })
});
