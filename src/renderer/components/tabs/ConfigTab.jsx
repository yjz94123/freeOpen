import { useState } from 'react';
import PluginPanels from '../PluginPanels.jsx';
import { mergeClassNames } from '../../lib/ui.js';

const INSTALLER_SECTIONS = [
  { id: 'download', label: '下载' },
  { id: 'service', label: '服务' },
  { id: 'network', label: '网络' },
  { id: 'system', label: '系统' },
];

// 消息渠道排序（靠前的优先显示）
const CHANNEL_ORDER = [
  'com.openclaw.qq',
  'com.openclaw.feishu',
  'com.openclaw.telegram',
  'com.openclaw.dingtalk',
  'com.openclaw.discord',
];

// 高级设置插件 ID 集合（不归入消息渠道）
const ADVANCED_PLUGIN_IDS = new Set([
  'com.openclaw.agents',
  'com.openclaw.gateway-auth',
  'com.openclaw.tool-permissions',
]);

// 高级设置排序
const ADVANCED_ORDER = [
  'com.openclaw.agents',
  'com.openclaw.gateway-auth',
  'com.openclaw.tool-permissions',
];

// 每个渠道/插件的缩写标签和主色（用于头像圆角徽标）
const CHANNEL_META = {
  'com.openclaw.ai-providers':   { abbr: 'AI', color: '#7c3aed' },
  'com.openclaw.qq':             { abbr: 'QQ', color: '#12B7F5' },
  'com.openclaw.telegram':       { abbr: 'TG', color: '#229ED9' },
  'com.openclaw.discord':        { abbr: 'DC', color: '#5865F2' },
  'com.openclaw.feishu':         { abbr: 'FS', color: '#1456F0' },
  'com.openclaw.dingtalk':       { abbr: 'DT', color: '#FF6A00' },
  'com.openclaw.whatsapp':       { abbr: 'WA', color: '#25D366' },
  'com.openclaw.slack':          { abbr: 'SK', color: '#4A154B' },
  'com.openclaw.msteams':        { abbr: 'MS', color: '#6264A7' },
  'com.openclaw.mattermost':     { abbr: 'MM', color: '#0058CC' },
  'com.openclaw.synology-chat':  { abbr: 'SY', color: '#B6002B' },
  'com.openclaw.zalo':           { abbr: 'ZL', color: '#0068FF' },
  'com.openclaw.irc':            { abbr: 'IR', color: '#6B7280' },
  'com.openclaw.nostr':          { abbr: 'NS', color: '#8B5CF6' },
  'com.openclaw.bluebubbles':    { abbr: 'BB', color: '#2196F3' },
  'com.openclaw.line':           { abbr: 'LN', color: '#06C755' },
  'com.openclaw.matrix':         { abbr: 'MX', color: '#0DBD8B' },
  'com.openclaw.nextcloud-talk': { abbr: 'NC', color: '#0082C9' },
  'com.openclaw.agents':         { abbr: 'AG', color: '#059669' },
  'com.openclaw.gateway-auth':   { abbr: 'GW', color: '#d97706' },
  'com.openclaw.tool-permissions': { abbr: 'TP', color: '#0f766e' },
};

function ChannelAvatar({ pluginId }) {
  const meta = CHANNEL_META[pluginId] || { abbr: pluginId.split('.').pop().slice(0, 2).toUpperCase(), color: '#52525b' };
  return (
    <span className="channel-avatar" style={{ background: meta.color }}>
      {meta.abbr}
    </span>
  );
}

// 从面板列表动态提取插件导航（每个 pluginId 对应一个导航项），按 order 优先排序
function buildPluginSections(panels, order = []) {
  const seen = new Set();
  const sections = [];
  for (const panel of (panels || [])) {
    if (!seen.has(panel.pluginId)) {
      seen.add(panel.pluginId);
      sections.push({ id: panel.pluginId, label: panel.pluginName, pluginId: panel.pluginId });
    }
  }
  if (order.length === 0) return sections;
  return sections.sort((a, b) => {
    const ia = order.indexOf(a.pluginId);
    const ib = order.indexOf(b.pluginId);
    if (ia === -1 && ib === -1) return 0;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

export default function ConfigTab({
  active,
  settingsForm,
  setSettingsForm,
  autoStartEnabled,
  setAutostartEnabled,
  isButtonDisabled,
  saveSettings,
  exportSettings,
  importSettings,
  pluginPanels,
  uiRunning,
  runPluginPanelAction,
}) {
  const [installerSection, setInstallerSection] = useState('download');
  const [configTab, setConfigTab] = useState('ai');
  const [channelSection, setChannelSection] = useState('');
  const [advancedSection, setAdvancedSection] = useState('');

  const allPanels = pluginPanels && pluginPanels.panels || [];
  const aiPanels = allPanels.filter((p) => p.pluginId === 'com.openclaw.ai-providers');
  const advancedPanels = allPanels.filter((p) => ADVANCED_PLUGIN_IDS.has(p.pluginId));
  const channelPanels = allPanels.filter((p) => p.pluginId !== 'com.openclaw.ai-providers' && !ADVANCED_PLUGIN_IDS.has(p.pluginId));
  const channelSections = buildPluginSections(channelPanels, CHANNEL_ORDER);
  const advancedSections = buildPluginSections(advancedPanels, ADVANCED_ORDER);

  // Auto-select first available channel section
  const activeChannelSection = channelSection || (channelSections[0] && channelSections[0].id) || '';
  const activeChannelDef = channelSections.find((s) => s.id === activeChannelSection);

  // Auto-select first available advanced section
  const activeAdvancedSection = advancedSection || (advancedSections[0] && advancedSections[0].id) || '';
  const activeAdvancedDef = advancedSections.find((s) => s.id === activeAdvancedSection);

  const hasAi = aiPanels.length > 0;
  const hasChannels = channelSections.length > 0;
  const hasAdvanced = advancedSections.length > 0;
  const showConfigCard = hasAi || hasChannels || hasAdvanced;

  return (
    <div className={mergeClassNames('tab-panel', active && 'active')}>
      <div className="panel-grid">

        {/* ── openInstall 设置 ── */}
        {showConfigCard && (
          <section className="card card-full">
            <div className="card-header">
              <h2 className="card-title">openInstall 设置</h2>
            </div>

            <div className="config-subnav">
              {hasAi && (
                <button type="button" className={mergeClassNames('config-nav-btn', configTab === 'ai' && 'active')} onClick={() => setConfigTab('ai')}>
                  AI 大模型
                </button>
              )}
              {hasChannels && (
                <button type="button" className={mergeClassNames('config-nav-btn', configTab === 'channels' && 'active')} onClick={() => setConfigTab('channels')}>
                  消息渠道
                </button>
              )}
              {hasAdvanced && (
                <button type="button" className={mergeClassNames('config-nav-btn', configTab === 'advanced' && 'active')} onClick={() => setConfigTab('advanced')}>
                  高级设置
                </button>
              )}
            </div>

            {configTab === 'ai' && hasAi && (
              <div className="channel-form">
                <PluginPanels
                  panels={aiPanels}
                  error={pluginPanels && pluginPanels.error}
                  running={uiRunning}
                  onSubmit={runPluginPanelAction}
                />
              </div>
            )}

            {configTab === 'channels' && hasChannels && (
              <div className="channel-layout">
                <div className="channel-list">
                  {channelSections.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={mergeClassNames('channel-item', activeChannelSection === s.id && 'active')}
                      onClick={() => setChannelSection(s.id)}
                    >
                      <ChannelAvatar pluginId={s.pluginId} />
                      <span className="channel-item-label">{s.label}</span>
                    </button>
                  ))}
                </div>

                <div className="channel-form">
                  {activeChannelDef && (
                    <PluginPanels
                      panels={channelPanels.filter((p) => p.pluginId === activeChannelDef.pluginId)}
                      error={pluginPanels && pluginPanels.error}
                      running={uiRunning}
                      onSubmit={runPluginPanelAction}
                    />
                  )}
                </div>
              </div>
            )}

            {configTab === 'advanced' && hasAdvanced && (
              <div className="channel-layout">
                <div className="channel-list">
                  {advancedSections.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={mergeClassNames('channel-item', activeAdvancedSection === s.id && 'active')}
                      onClick={() => setAdvancedSection(s.id)}
                    >
                      <ChannelAvatar pluginId={s.pluginId} />
                      <span className="channel-item-label">{s.label}</span>
                    </button>
                  ))}
                </div>

                <div className="channel-form">
                  {activeAdvancedDef && (
                    <PluginPanels
                      panels={advancedPanels.filter((p) => p.pluginId === activeAdvancedDef.pluginId)}
                      error={pluginPanels && pluginPanels.error}
                      running={uiRunning}
                      onSubmit={runPluginPanelAction}
                    />
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* ── 安装器设置（暂时隐藏）── */}
        {false && (<section className="card">
          <div className="card-header">
            <h2 className="card-title">安装器设置</h2>
            <div className="card-actions">
              <button id="exportSettingsBtn" type="button" className="btn btn-outline btn-sm" disabled={isButtonDisabled('exportSettingsBtn')} onClick={exportSettings}>导出</button>
              <button id="importSettingsBtn" type="button" className="btn btn-outline btn-sm" disabled={isButtonDisabled('importSettingsBtn')} onClick={importSettings}>导入</button>
            </div>
          </div>

          <div className="config-subnav">
            {INSTALLER_SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={mergeClassNames('config-nav-btn', installerSection === s.id && 'active')}
                onClick={() => setInstallerSection(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="card-body">
            <div className="form">
              {installerSection === 'download' && (
                <>
                  <div className="field">
                    <label className="field-label" htmlFor="downloadUrl">下载地址（可选）</label>
                    <input id="downloadUrl" type="text" className="field-input" placeholder="https://example.com/openclaw.tgz" value={settingsForm.downloadUrl} onChange={(e) => setSettingsForm((prev) => ({ ...prev, downloadUrl: e.target.value }))} />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="installerUpdateUrl">安装器更新地址</label>
                    <input id="installerUpdateUrl" type="text" className="field-input" placeholder="https://example.com/updates/" value={settingsForm.installerUpdateUrl} onChange={(e) => setSettingsForm((prev) => ({ ...prev, installerUpdateUrl: e.target.value }))} />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="pluginRegistryUrl">插件注册表 URL</label>
                    <input id="pluginRegistryUrl" type="text" className="field-input" placeholder="https://example.com/plugin-registry.json" value={settingsForm.pluginRegistryUrl} onChange={(e) => setSettingsForm((prev) => ({ ...prev, pluginRegistryUrl: e.target.value }))} />
                  </div>
                  <div className="field-row">
                    <div className="field">
                      <label className="field-label" htmlFor="version">版本</label>
                      <input id="version" type="text" className="field-input" placeholder="latest 或 1.2.3" value={settingsForm.version} onChange={(e) => setSettingsForm((prev) => ({ ...prev, version: e.target.value }))} />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="packageName">包名</label>
                      <input id="packageName" type="text" className="field-input" placeholder="openclaw" value={settingsForm.packageName} onChange={(e) => setSettingsForm((prev) => ({ ...prev, packageName: e.target.value }))} />
                    </div>
                  </div>
                </>
              )}

              {installerSection === 'service' && (
                <>
                  <div className="field">
                    <label className="field-label" htmlFor="startCommand">启动命令（可选）</label>
                    <input id="startCommand" type="text" className="field-input" placeholder="start 或 run --mode=server" value={settingsForm.startCommand} onChange={(e) => setSettingsForm((prev) => ({ ...prev, startCommand: e.target.value }))} />
                  </div>
                  <div className="field-row">
                    <div className="field">
                      <label className="field-label" htmlFor="gatewayHost">Gateway Host</label>
                      <input id="gatewayHost" type="text" className="field-input" placeholder="127.0.0.1" value={settingsForm.gatewayHost} onChange={(e) => setSettingsForm((prev) => ({ ...prev, gatewayHost: e.target.value }))} />
                    </div>
                    <div className="field">
                      <label className="field-label" htmlFor="gatewayPort">Gateway Port</label>
                      <input id="gatewayPort" type="text" className="field-input" placeholder="18789" value={settingsForm.gatewayPort} onChange={(e) => setSettingsForm((prev) => ({ ...prev, gatewayPort: e.target.value }))} />
                    </div>
                  </div>
                  <div className="toggle-group">
                    <label className="toggle">
                      <input type="checkbox" checked={Boolean(settingsForm.allowUnconfiguredGateway)} onChange={(e) => setSettingsForm((prev) => ({ ...prev, allowUnconfiguredGateway: e.target.checked }))} />
                      <span className="toggle-label">允许无配置启动 Gateway</span>
                    </label>
                  </div>
                </>
              )}

              {installerSection === 'network' && (
                <div className="field-row">
                  <div className="field">
                    <label className="field-label" htmlFor="httpProxy">HTTP Proxy</label>
                    <input id="httpProxy" type="text" className="field-input" placeholder="http://proxy.corp.com:8080" value={settingsForm.httpProxy} onChange={(e) => setSettingsForm((prev) => ({ ...prev, httpProxy: e.target.value }))} />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="httpsProxy">HTTPS Proxy</label>
                    <input id="httpsProxy" type="text" className="field-input" placeholder="http://proxy.corp.com:8080" value={settingsForm.httpsProxy} onChange={(e) => setSettingsForm((prev) => ({ ...prev, httpsProxy: e.target.value }))} />
                  </div>
                </div>
              )}

              {installerSection === 'system' && (
                <div className="toggle-group">
                  <div className="toggle-row">
                    <label className="toggle">
                      <input type="checkbox" checked={Boolean(settingsForm.skipDepInstall)} onChange={(e) => setSettingsForm((prev) => ({ ...prev, skipDepInstall: e.target.checked }))} />
                      <span className="toggle-label">跳过依赖安装</span>
                    </label>
                    <label className="toggle">
                      <input type="checkbox" checked={Boolean(settingsForm.forceDepInstall)} onChange={(e) => setSettingsForm((prev) => ({ ...prev, forceDepInstall: e.target.checked }))} />
                      <span className="toggle-label">强制重装依赖</span>
                    </label>
                  </div>
                  <label className="toggle">
                    <input type="checkbox" checked={Boolean(settingsForm.showRawErrors)} onChange={(e) => setSettingsForm((prev) => ({ ...prev, showRawErrors: e.target.checked }))} />
                    <span className="toggle-label">显示详细错误日志</span>
                  </label>
                  <div className="toggle-row">
                    <label className="toggle">
                      <input type="checkbox" checked={Boolean(autoStartEnabled)} onChange={(e) => setAutostartEnabled(e.target.checked)} />
                      <span className="toggle-label">开机自启</span>
                    </label>
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={Boolean(settingsForm.minimizeToTray)}
                        onChange={async (e) => {
                          const enabled = e.target.checked;
                          setSettingsForm((prev) => ({ ...prev, minimizeToTray: enabled }));
                          await window.appAPI.setMinimizeToTray(enabled);
                        }}
                      />
                      <span className="toggle-label">关闭窗口时最小化到托盘</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
            <button id="saveSettingsBtn" type="button" className="btn btn-primary" style={{ width: '100%', marginTop: '14px' }} disabled={isButtonDisabled('saveSettingsBtn')} onClick={saveSettings}>保存配置</button>
          </div>
        </section>)}

      </div>
    </div>
  );
}
