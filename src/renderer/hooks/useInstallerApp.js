import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useMarketplace from './useMarketplace.js';
import usePluginCatalog from './usePluginCatalog.js';
import useAuth from './useAuth.js';
import {
  ACTION_LABELS,
  DEFAULT_SETTINGS_FORM,
  RUNNING_DISABLED_BUTTON_IDS,
  STATUS_TEXT,
  formatTime,
  getLogLineClass,
  normalizeConfigRow,
  normalizeDiagnoseState,
  normalizeSettings
} from '../lib/ui.js';

const FREE_ACCESS_TABS = new Set(['actions', 'control', 'config', 'logs', 'marketplace']);

const TAB_LABELS = {
  actions: '操作模块',
  control: '控制面板',
  config: '配置模块',
  marketplace: '市场',
  logs: '日志模块'
};

export default function useInstallerApp() {
  const onboardingDismissedRef = useRef(false);
  const logContainerRef = useRef(null);
  const afterPluginChangeRef = useRef(async () => {});

  const [activeTab, setActiveTabState] = useState('actions');
  const [logs, setLogs] = useState([]);
  const [logFilter, setLogFilter] = useState('');
  const [logPlaceholder, setLogPlaceholder] = useState('等待操作…');
  const [installStatus, setInstallStatus] = useState({ text: '检测中…', className: 'install-status' });
  const [updateNotice, setUpdateNotice] = useState({ visible: false, text: '' });
  const [installerUpdateModal, setInstallerUpdateModal] = useState({ visible: false, latestVersion: '', currentVersion: '' });
  const [installerUpdateProgress, setInstallerUpdateProgress] = useState({
    visible: false,
    downloading: false,
    downloaded: false,
    percent: 0,
    bytesPerSecond: 0,
    transferred: 0,
    total: 0,
    error: ''
  });
  const [onboarding, setOnboarding] = useState({ visible: false, step: 1 });
  const [gateway, setGateway] = useState({ visible: false, url: '' });
  const [diagnose, setDiagnose] = useState(() => normalizeDiagnoseState());
  const [settingsForm, setSettingsForm] = useState(DEFAULT_SETTINGS_FORM);
  const [autoStartEnabled, setAutoStartEnabledState] = useState(false);
  const [steps, setSteps] = useState([]);
  const [progress, setProgress] = useState({ value: 0, label: '等待操作…' });
  const [appState, setAppState] = useState({ text: '空闲', running: false });
  const [actionNote, setActionNote] = useState('等待操作…');
  const [inputEnabled, setInputEnabled] = useState(false);
  const [configRows, setConfigRows] = useState([]);
  const [stdinValue, setStdinValue] = useState('');
  const [buttonDisabled, setButtonDisabled] = useState({});
  const [uiRunning, setUiRunning] = useState(false);
  const [pluginPanels, setPluginPanels] = useState({ panels: [], error: '' });
  const [controlInfo, setControlInfo] = useState({ loading: false, error: '', data: null });
  const [authModal, setAuthModal] = useState({ visible: false, returnTab: '', intentText: '' });
  const [appVersion, setAppVersion] = useState('');

  const visibleLogs = useMemo(() => {
    const normalizedFilter = String(logFilter || '').trim().toLowerCase();
    if (!normalizedFilter) return logs;
    return logs.filter((line) => line.raw.toLowerCase().includes(normalizedFilter));
  }, [logFilter, logs]);

  useEffect(() => {
    if (!logContainerRef.current) return;
    logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
  }, [visibleLogs.length]);

  const appendLog = useCallback((msg) => {
    const raw = String(msg || '');
    if (!raw) return;
    setLogs((prev) => [
      ...prev,
      {
        raw,
        text: `[${formatTime()}] ${raw}`,
        className: getLogLineClass(raw)
      }
    ]);
    setLogPlaceholder('等待操作…');
  }, []);

  const resetLog = useCallback((placeholder = '等待操作…') => {
    setLogs([]);
    setLogPlaceholder(String(placeholder || '等待操作…'));
  }, []);

  const setSingleButtonDisabled = useCallback((id, disabled) => {
    if (!id) return;
    setButtonDisabled((prev) => ({ ...prev, [id]: Boolean(disabled) }));
  }, []);

  const isButtonDisabled = useCallback(
    (id) => Boolean(buttonDisabled[id] || (uiRunning && RUNNING_DISABLED_BUTTON_IDS.has(id))),
    [buttonDisabled, uiRunning]
  );

  const markOnboardingStep = useCallback((step) => {
    if (onboardingDismissedRef.current) return;
    setOnboarding({ visible: true, step });
  }, []);

  const refreshStatus = useCallback(async () => {
    setInstallStatus({ text: '检测中…', className: 'install-status' });
    try {
      const status = await window.appAPI.getStatus();
      if (status.installed) {
        const ver = status.currentVersion ? `v${status.currentVersion}` : '已安装';
        setInstallStatus({ text: ver, className: 'install-status installed' });
        if (!onboardingDismissedRef.current) {
          setOnboarding({ visible: true, step: 2 });
        } else {
          setOnboarding({ visible: false, step: 1 });
        }
      } else {
        setInstallStatus({ text: '未安装', className: 'install-status not-installed' });
        if (!onboardingDismissedRef.current) {
          setOnboarding({ visible: true, step: 1 });
        }
      }
      if (status.hasUpdate && status.latestVersion) {
        setUpdateNotice({
          visible: true,
          text: `发现新版本 v${status.latestVersion}（当前 v${status.currentVersion}）。`
        });
      } else {
        setUpdateNotice({ visible: false, text: '' });
      }
    } catch {
      setInstallStatus({ text: '检测失败', className: 'install-status not-installed' });
    }
  }, []);

  const refreshInstallerUpdate = useCallback(async () => {
    try {
      const status = await window.appAPI.getInstallerUpdateStatus();
      if (!status || !status.hasUpdate || !status.latestVersion) return;
      setInstallerUpdateModal({ visible: true, latestVersion: status.latestVersion, currentVersion: status.currentVersion || '' });
    } catch {
      // silently ignore — modal stays hidden
    }
  }, []);

  const syncAutostartUI = useCallback(async () => {
    try {
      const result = await window.appAPI.getAutostartEnabled();
      setAutoStartEnabledState(Boolean(result && result.enabled));
    } catch {
      setAutoStartEnabledState(false);
    }
  }, []);

  const checkGatewayOnStartup = useCallback(async () => {
    try {
      const result = await window.appAPI.checkGateway();
      if (result && result.running) {
        setGateway({ visible: true, url: result.url || '' });
        markOnboardingStep(4);
      }
    } catch {}
  }, [markOnboardingStep]);

  const loadPluginPanels = useCallback(async () => {
    if (!window.pluginHost) return;
    try {
      const panels = await window.pluginHost.listPanels();
      const normalized = Array.isArray(panels) ? panels : [];
      setPluginPanels({ panels: normalized, error: '' });
      return normalized;
    } catch (err) {
      setPluginPanels({ panels: [], error: err.message || '未知错误' });
      return [];
    }
  }, []);

  const refreshControlInfo = useCallback(async () => {
    setControlInfo((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      if (!window.appAPI || !window.appAPI.getControlInfo) {
        throw new Error('控制面板探测服务不可用。');
      }
      const result = await window.appAPI.getControlInfo();
      if (result && result.error) {
        setControlInfo({ loading: false, error: result.error, data: result });
        return;
      }
      setControlInfo({ loading: false, error: '', data: result || null });
    } catch (err) {
      setControlInfo((prev) => ({ ...prev, loading: false, error: err.message || '控制面板探测失败。' }));
    }
  }, []);

  const copyControlInfo = useCallback(async () => {
    const data = controlInfo.data;
    if (!data) return;
    const gateway = data.gateway || {};
    const capabilities = Array.isArray(data.capabilities) ? data.capabilities : [];
    const configuredModels = Array.isArray(data.configuredModels) ? data.configuredModels : [];
    const configuredChannels = Array.isArray(data.configuredChannels) ? data.configuredChannels : [];
    const mappedCommands = data.mappedCommands && typeof data.mappedCommands === 'object' ? data.mappedCommands : {};
    const warnings = Array.isArray(data.warnings) ? data.warnings : [];

    const lines = [
      '[openInstall 控制面板诊断信息]',
      `检查时间: ${data.checkedAt || ''}`,
      `安装状态: ${data.installed ? '已安装' : '未安装'}`,
      `CLI 来源: ${data.cliSourceText || ''}`,
      `版本: ${data.version || '-'}`,
      `入口路径: ${data.entryPath || '-'}`,
      `二进制路径: ${data.binPath || '-'}`,
      `Gateway: ${gateway.status || 'unknown'} ${gateway.url || ''}`.trim(),
      `已配置大模型: ${configuredModels.length > 0 ? configuredModels.join('、') : '-'}`,
      `已配置消息渠道: ${configuredChannels.length > 0 ? configuredChannels.join('、') : '-'}`,
      ''
    ];

    lines.push('[能力状态]');
    for (const item of capabilities) {
      lines.push(`- ${item.label || item.id}: ${item.status || '-'} | ${item.command || '-'} | ${item.detail || ''}`.trim());
    }
    lines.push('');
    lines.push('[命令映射]');
    for (const [key, value] of Object.entries(mappedCommands)) {
      lines.push(`- ${key}: ${value || '-'}`);
    }
    if (warnings.length > 0) {
      lines.push('');
      lines.push('[告警]');
      for (const warning of warnings) lines.push(`- ${warning}`);
    }
    if (data.error) {
      lines.push('');
      lines.push(`[错误] ${data.error}`);
    }

    await window.appAPI.copyText(lines.join('\n'));
    appendLog('控制面板诊断信息已复制到剪贴板。');
  }, [appendLog, controlInfo.data]);

  const auth = useAuth({ appendLog });

  const pluginCatalog = usePluginCatalog({
    uiRunning,
    appendLog,
    onPluginsChanged: () => afterPluginChangeRef.current()
  });

  const marketplace = useMarketplace({
    uiRunning,
    appendLog,
    onPluginsChanged: () => afterPluginChangeRef.current(),
    auth: {
      loading: auth.auth.loading,
      required: auth.auth.required,
      refreshAuthState: auth.refreshAuthState
    }
  });

  const handlePluginsChanged = useCallback(async () => {
    await loadPluginPanels();
    await Promise.all([pluginCatalog.refreshPluginCatalog(), marketplace.loadMarketplace()]);
  }, [loadPluginPanels, marketplace.loadMarketplace, pluginCatalog.refreshPluginCatalog]);

  useEffect(() => {
    afterPluginChangeRef.current = handlePluginsChanged;
  }, [handlePluginsChanged]);

  const setActiveTab = useCallback((nextTab) => {
    const tabId = TAB_LABELS[nextTab] ? nextTab : 'actions';
    setActiveTabState(tabId);
    if (!FREE_ACCESS_TABS.has(tabId)) {
      void auth.refreshAuthState();
    }
    if (tabId === 'marketplace') {
      void marketplace.loadMarketplace();
    }
  }, [auth.refreshAuthState, marketplace.loadMarketplace]);

  const openAuthModal = useCallback((options = {}) => {
    const payload = typeof options === 'string' ? { returnTab: options } : options;
    const requestedTab = payload && payload.returnTab ? payload.returnTab : activeTab;
    const returnTab = FREE_ACCESS_TABS.has(requestedTab) ? 'marketplace' : requestedTab;
    const tabLabel = TAB_LABELS[returnTab] || '当前模块';
    const defaultIntent = `登录后继续访问${tabLabel}。`;
    const intentText = payload && payload.intentText ? payload.intentText : defaultIntent;
    setAuthModal({ visible: true, returnTab, intentText });
  }, [activeTab]);

  const closeAuthModal = useCallback(() => {
    setAuthModal((prev) => ({ ...prev, visible: false }));
  }, []);

  const submitAuthModal = useCallback(async () => {
    const result = await auth.submitAuth();
    if (!result || !result.ok) return;
    const nextTab = authModal.returnTab || activeTab;
    setAuthModal({ visible: false, returnTab: '', intentText: '' });
    setActiveTabState(nextTab);
    if (nextTab === 'marketplace') await marketplace.loadMarketplace();
  }, [activeTab, auth.submitAuth, authModal.returnTab, marketplace.loadMarketplace]);

  const logoutAuth = useCallback(async () => {
    await auth.logout();
    marketplace.clearMarketplace();
    if (!FREE_ACCESS_TABS.has(activeTab)) setActiveTabState('actions');
  }, [activeTab, auth.logout, marketplace.clearMarketplace]);

  const requiresAuthForTab = useCallback((tabId) => !FREE_ACCESS_TABS.has(tabId), []);
  const goToActionsTab = useCallback(() => setActiveTabState('actions'), []);

  const activeTabRequiresAuth = requiresAuthForTab(activeTab);
  const activeTabBlocked = activeTabRequiresAuth && !auth.auth.isLoggedIn;
  const activeTabLabel = TAB_LABELS[activeTab] || '当前模块';

  const startAction = useCallback((action) => {
    resetLog();
    setProgress({ value: 0, label: '准备中…' });
    if (action === 'start') {
      setGateway({ visible: false, url: '' });
    }
    window.appAPI.startAction(action);
  }, [resetLog]);

  const runPluginPanelAction = useCallback(async (panel, payload) => {
    if (!panel || !panel.pluginId || !panel.action) return { ok: false, message: '参数无效' };
    const result = await window.pluginHost.runPluginAction(panel.pluginId, panel.action, payload);
    if (!result) return { ok: true };
    if (!result.ok && result.message && !result.logged) appendLog(result.message);
    return result;
  }, [appendLog]);

  useEffect(() => {
    const load = async () => {
      const version = await window.appAPI.getAppVersion().catch(() => '');
      setAppVersion(String(version || ''));
      const settings = await window.appAPI.getSettings();
      setSettingsForm(normalizeSettings(settings || {}));
      setConfigRows((prev) => (prev.length === 0 ? [normalizeConfigRow({ key: 'gateway.mode', value: 'local', type: 'string' })] : prev));
      await loadPluginPanels();
      const authContext = await auth.refreshAuthState();
      await Promise.all([
        pluginCatalog.refreshPluginCatalog(),
        refreshStatus(),
        refreshInstallerUpdate(),
        syncAutostartUI(),
        checkGatewayOnStartup(),
        refreshControlInfo()
      ]);
      await marketplace.loadMarketplace();
    };

    load().catch((err) => {
      appendLog(err.message || '初始化失败');
    });

    window.appAPI.onLog((msg) => appendLog(msg));
    window.appAPI.onStep((payload) => {
      if (!payload || !payload.id) return;
      setSteps((prev) => prev.map((item) => (item.id !== payload.id ? item : { ...item, status: payload.status, statusLabel: STATUS_TEXT[payload.status] || payload.status })));
    });
    window.appAPI.onProgress((payload) => {
      const value = typeof payload.value === 'number' ? payload.value : 0;
      const label = payload.label ? payload.label : value > 0 ? `进度 ${value}%` : '等待操作…';
      setProgress({ value, label });
    });
    window.appAPI.onState((payload) => {
      if (payload.status === 'running') {
        setUiRunning(true);
        setAppState({ text: '进行中', running: true });
        setActionNote(`当前：${ACTION_LABELS[payload.action] || payload.action}`);
        setSteps(Array.isArray(payload.steps) ? payload.steps.map((step) => ({ id: step.id, label: step.label, status: 'pending', statusLabel: STATUS_TEXT.pending })) : []);
        setProgress({ value: 0, label: '准备中…' });
        setInputEnabled(payload.action === 'start');
        if (payload.action === 'start') {
          setGateway({ visible: false, url: '' });
        }
        setActiveTabState('actions');
        return;
      }

      setUiRunning(false);
      setAppState({ text: '空闲', running: false });
      setActionNote('等待操作…');
      setInputEnabled(false);
      setStdinValue('');
      void refreshStatus();
      void refreshInstallerUpdate();
      void refreshControlInfo();
    });
    window.appAPI.onGatewayReady((payload) => {
      if (payload && payload.url) {
        setGateway({ visible: true, url: payload.url });
        markOnboardingStep(4);
      }
    });
    window.appAPI.onGatewayStopped(() => {
      setGateway({ visible: false, url: '' });
    });
    window.appAPI.onInstallerUpdateProgress((payload) => {
      const safePayload = payload && typeof payload === 'object' ? payload : {};
      const percent = Math.max(0, Math.min(100, Number(safePayload.percent) || 0));
      setInstallerUpdateProgress({
        visible: true,
        downloading: Boolean(safePayload.downloading),
        downloaded: Boolean(safePayload.downloaded),
        percent,
        bytesPerSecond: Number(safePayload.bytesPerSecond) || 0,
        transferred: Number(safePayload.transferred) || 0,
        total: Number(safePayload.total) || 0,
        error: safePayload.error ? String(safePayload.error) : ''
      });
      if (safePayload.error) {
        appendLog(`openInstall 更新失败：${safePayload.error}`);
      }
    });
  }, [appendLog, auth.refreshAuthState, checkGatewayOnStartup, loadPluginPanels, marketplace.clearMarketplace, marketplace.loadMarketplace, markOnboardingStep, pluginCatalog.refreshPluginCatalog, refreshControlInfo, refreshInstallerUpdate, refreshStatus, syncAutostartUI]);

  const dismissOnboarding = useCallback(() => {
    onboardingDismissedRef.current = true;
    setOnboarding({ visible: false, step: 1 });
  }, []);

  const confirmReinstall = useCallback(async () => {
    const result = await window.appAPI.confirm({
      title: '确认重新安装',
      message: '确定要重新安装吗？',
      detail: '这将删除当前版本并重新下载安装，过程中 openInstall 将不可用。'
    });
    if (result.response !== 0) return;
    setGateway({ visible: false, url: '' });
    startAction('reinstall');
  }, [startAction]);

  const confirmUpdate = useCallback(async () => {
    const result = await window.appAPI.confirm({
      title: '确认更新',
      message: '确定要更新 openClaw 吗？',
      detail: '将下载并安装最新版本，通常不影响现有配置。'
    });
    if (result.response !== 0) return;
    setGateway({ visible: false, url: '' });
    startAction('update');
  }, [startAction]);

  const confirmUninstall = useCallback(async () => {
    const result = await window.appAPI.confirm({
      title: '确认卸载',
      message: '确定要卸载 openclaw 吗？',
      detail: '这将删除所有已安装文件，配置数据不受影响。'
    });
    if (result.response !== 0) return;
    startAction('uninstall');
  }, [startAction]);

  const runDiagnose = useCallback(async () => {
    setSingleButtonDisabled('diagnoseBtn', true);
    setDiagnose({ visible: true, loading: true, items: [], error: '' });
    try {
      const result = await window.appAPI.diagnose();
      if (!result || !result.checks) {
        setDiagnose({ visible: true, loading: false, items: [], error: '诊断失败' });
        return;
      }
      setDiagnose({ visible: true, loading: false, items: result.checks, error: '' });
    } catch (err) {
      setDiagnose({ visible: true, loading: false, items: [], error: err.message || '诊断失败' });
    } finally {
      setSingleButtonDisabled('diagnoseBtn', false);
    }
  }, [setSingleButtonDisabled]);

  const applyConfigAction = useCallback(async () => {
    const items = configRows.filter((row) => row.key);
    if (items.length === 0) {
      appendLog('请先添加至少一个配置项。');
      return;
    }
    setSingleButtonDisabled('applyConfigBtn', true);
    appendLog('开始应用配置…');
    try {
      const result = await window.appAPI.applyConfig(items);
      if (!result.ok && result.message) appendLog(result.message);
      if (result.ok) markOnboardingStep(3);
    } finally {
      setSingleButtonDisabled('applyConfigBtn', false);
    }
  }, [appendLog, configRows, markOnboardingStep, setSingleButtonDisabled]);

  const sendStdin = useCallback(() => {
    const text = stdinValue.trim();
    if (!text) return;
    window.appAPI.sendInput(text);
    setStdinValue('');
  }, [stdinValue]);

  const dismissInstallerUpdateModal = useCallback(() => {
    setInstallerUpdateModal({ visible: false, latestVersion: '', currentVersion: '' });
    setInstallerUpdateProgress({ visible: false, downloading: false, downloaded: false, percent: 0, bytesPerSecond: 0, transferred: 0, total: 0, error: '' });
  }, []);

  const startInstallerDownload = useCallback(async () => {
    setInstallerUpdateProgress({
      visible: true,
      downloading: true,
      downloaded: false,
      percent: 0,
      bytesPerSecond: 0,
      transferred: 0,
      total: 0,
      error: ''
    });
    appendLog('开始下载 openInstall 更新包…');
    try {
      const result = await window.appAPI.downloadInstallerUpdate();
      if (!result.ok) {
        const message = result.message || 'openInstall 更新失败';
        setInstallerUpdateProgress((prev) => ({ ...prev, downloading: false, error: message }));
        appendLog(message);
      }
    } catch (err) {
      const message = err.message || 'openInstall 更新失败';
      setInstallerUpdateProgress((prev) => ({ ...prev, downloading: false, error: message }));
      appendLog(message);
    }
  }, [appendLog]);

  const saveSettings = useCallback(async () => {
    setSingleButtonDisabled('saveSettingsBtn', true);
    try {
      const payload = {
        downloadUrl: String(settingsForm.downloadUrl || '').trim(),
        installerUpdateUrl: String(settingsForm.installerUpdateUrl || '').trim(),
        pluginRegistryUrl: String(settingsForm.pluginRegistryUrl || '').trim(),
        version: String(settingsForm.version || '').trim(),
        packageName: String(settingsForm.packageName || '').trim(),
        startCommand: String(settingsForm.startCommand || '').trim(),
        gatewayHost: String(settingsForm.gatewayHost || '').trim(),
        gatewayPort: String(settingsForm.gatewayPort || '').trim(),
        allowUnconfiguredGateway: Boolean(settingsForm.allowUnconfiguredGateway),
        skipDepInstall: Boolean(settingsForm.skipDepInstall),
        forceDepInstall: Boolean(settingsForm.forceDepInstall),
        showRawErrors: Boolean(settingsForm.showRawErrors),
        httpProxy: String(settingsForm.httpProxy || '').trim(),
        httpsProxy: String(settingsForm.httpsProxy || '').trim(),
        minimizeToTray: settingsForm.minimizeToTray !== false
      };
      const saved = await window.appAPI.saveSettings(payload);
      setSettingsForm(normalizeSettings(saved || payload));
      await window.appAPI.setMinimizeToTray(payload.minimizeToTray);
      appendLog('配置已保存，将在下一次操作中生效。');
      await Promise.all([refreshInstallerUpdate(), pluginCatalog.refreshPluginCatalog()]);
    } finally {
      setSingleButtonDisabled('saveSettingsBtn', false);
    }
  }, [appendLog, pluginCatalog, refreshInstallerUpdate, setSingleButtonDisabled, settingsForm]);

  const exportSettings = useCallback(async () => {
    setSingleButtonDisabled('exportSettingsBtn', true);
    try {
      const result = await window.appAPI.exportSettings();
      if (result && result.ok) appendLog('配置已成功导出。');
      else if (result && result.message) appendLog(`导出失败：${result.message}`);
    } finally {
      setSingleButtonDisabled('exportSettingsBtn', false);
    }
  }, [appendLog, setSingleButtonDisabled]);

  const importSettings = useCallback(async () => {
    setSingleButtonDisabled('importSettingsBtn', true);
    try {
      const result = await window.appAPI.importSettings();
      if (result && result.ok && result.settings) {
        setSettingsForm(normalizeSettings(result.settings));
        appendLog('配置已导入，请检查后点击“保存配置”生效。');
      } else if (result && result.message) {
        appendLog(`导入失败：${result.message}`);
      }
    } finally {
      setSingleButtonDisabled('importSettingsBtn', false);
    }
  }, [appendLog, setSingleButtonDisabled]);

  const setAutostartEnabled = useCallback(async (enabled) => {
    setAutoStartEnabledState(enabled);
    await window.appAPI.setAutostartEnabled(enabled);
  }, []);

  const stopGateway = useCallback(async () => {
    appendLog('正在停止 Gateway…');
    await window.appAPI.stopGateway();
    setGateway({ visible: false, url: '' });
  }, [appendLog]);

  return {
    activeTab,
    setActiveTab,
    appVersion,
    activeTabBlocked,
    activeTabLabel,
    goToActionsTab,
    actionNote,
    installStatus,
    appState,
    installerUpdateModal,
    installerUpdateProgress,
    updateNotice,
    dismissInstallerUpdateModal,
    startInstallerDownload,
    onboarding,
    dismissOnboarding,
    gateway,
    stopGateway,
    isButtonDisabled,
    startAction,
    confirmUpdate,
    confirmReinstall,
    confirmUninstall,
    runDiagnose,
    diagnose,
    controlInfo,
    refreshControlInfo,
    copyControlInfo,
    progress,
    steps,
    settingsForm,
    setSettingsForm,
    autoStartEnabled,
    setAutostartEnabled,
    saveSettings,
    exportSettings,
    importSettings,
    configRows,
    setConfigRows,
    applyConfigAction,
    pluginCatalog: {
      status: pluginCatalog.status,
      items: pluginCatalog.items,
      refreshing: pluginCatalog.refreshing,
      install: pluginCatalog.installPluginFromCatalog
    },
    refreshPluginCatalog: pluginCatalog.refreshPluginCatalog,
    pluginPanels,
    uiRunning,
    runPluginPanelAction,
    authState: auth.auth,
    authModal,
    openAuthModal,
    closeAuthModal,
    submitAuthModal,
    setAuthMode: auth.setAuthMode,
    setAuthServerUrl: auth.setAuthServerUrl,
    setAuthField: auth.setAuthField,
    logoutAuth,
    marketplaceView: marketplace.marketplace,
    loadMarketplace: marketplace.loadMarketplace,
    setMarketplaceQuery: marketplace.setQuery,
    setMarketplaceCategory: marketplace.setActiveCategory,
    installCommunityMarketplacePlugin: marketplace.installCommunityMarketplacePlugin,
    installOfficialMarketplacePlugin: marketplace.installOfficialMarketplacePlugin,
    installCommunityMarketplacePlugins: marketplace.installCommunityMarketplacePlugins,
    installMarketplaceSkill: marketplace.installMarketplaceSkill,
    installSkillSection: marketplace.installSkillSection,
    logContainerRef,
    visibleLogs,
    logPlaceholder,
    logFilter,
    setLogFilter,
    resetLog,
    inputEnabled,
    stdinValue,
    setStdinValue,
    sendStdin
  };
}
