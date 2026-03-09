import { mergeClassNames } from '../../lib/ui.js';

function deriveHealth(controlData, warnings, { loading = false, error = '' } = {}) {
  if (!controlData) {
    if (loading) {
      return { level: 'warning', label: '探测中', detail: '正在获取控制面板状态，数据将自动刷新。' };
    }
    if (error) {
      return { level: 'critical', label: '探测失败', detail: `探测失败：${error}` };
    }
    return { level: 'warning', label: '待探测', detail: '尚未获取控制面板状态，请点击刷新探测。' };
  }

  if (!controlData || !controlData.installed) {
    return { level: 'critical', label: '未安装', detail: '当前未检测到 openInstall 运行服务，控制能力不可用。' };
  }
  const gateway = controlData.gateway || {};

  if (warnings.length > 0 || !gateway.running) {
    return {
      level: 'warning',
      label: '需关注',
      detail: '存在风险提示或 Gateway 未运行，建议检查配置。'
    };
  }

  return { level: 'healthy', label: '健康', detail: '控制面板运行稳定，Gateway 已就绪。' };
}

export default function ControlTab({
  active,
  isButtonDisabled,
  controlInfo,
  refreshControlInfo,
  copyControlInfo
}) {
  const isLoading = Boolean(controlInfo && controlInfo.loading);
  const errorText = controlInfo && controlInfo.error ? controlInfo.error : '';
  const controlData = controlInfo && controlInfo.data ? controlInfo.data : null;
  const hasControlData = Boolean(controlData);
  const warnings = Array.isArray(controlData && controlData.warnings) ? controlData.warnings : [];
  const gateway = controlData && controlData.gateway ? controlData.gateway : null;
  const configuredModels = Array.isArray(controlData && controlData.configuredModels) ? controlData.configuredModels : [];
  const configuredChannels = Array.isArray(controlData && controlData.configuredChannels) ? controlData.configuredChannels : [];
  const health = deriveHealth(controlData, warnings, { loading: isLoading, error: errorText });

  const installedText = hasControlData ? (controlData.installed ? '已安装' : '未安装') : (isLoading ? '探测中…' : '未知');
  const versionText = hasControlData ? (controlData.version || '-') : (isLoading ? '探测中…' : '-');
  const cliSourceText = hasControlData ? (controlData.cliSourceText || '-') : (isLoading ? '探测中…' : '-');
  const gatewayText = hasControlData ? (gateway && gateway.running ? '运行中' : '未运行') : (isLoading ? '探测中…' : '未知');
  const modelsText = hasControlData ? (configuredModels.length > 0 ? configuredModels.join('、') : '暂无') : (isLoading ? '探测中…' : '暂无');
  const channelsText = hasControlData ? (configuredChannels.length > 0 ? configuredChannels.join('、') : '暂无') : (isLoading ? '探测中…' : '暂无');

  return (
    <div className={mergeClassNames('tab-panel', active && 'active')}>
      <div className="control-page">
        <section className="control-hero">
          <div className="control-hero-inner">
            <div className="control-hero-main">
              <div className="control-eyebrow">openInstall Control Plane</div>
              <h2 className="control-title">控制面板</h2>
              <p className="control-subtitle">集中查看控制状态与风险信息，快速确认 AI 大模型与消息渠道配置。</p>
              {isLoading ? <div className="control-inline-tip">控制面板探测中，数据将自动刷新。</div> : null}
              {!isLoading && errorText ? <div className="control-inline-tip control-error">探测失败：{errorText}</div> : null}
              <div className="control-kpis">
                <div className="control-kpi">
                  <span className="control-kpi-label">安装状态</span>
                  <span className="control-kpi-value">{installedText}</span>
                </div>
                <div className="control-kpi">
                  <span className="control-kpi-label">当前版本</span>
                  <span className="control-kpi-value">{versionText}</span>
                </div>
                <div className="control-kpi">
                  <span className="control-kpi-label">CLI 来源</span>
                  <span className="control-kpi-value">{cliSourceText}</span>
                </div>
                <div className="control-kpi">
                  <span className="control-kpi-label">Gateway</span>
                  <span className="control-kpi-value">{gatewayText}</span>
                </div>
                <div className="control-kpi">
                  <span className="control-kpi-label">已配置模型</span>
                  <span className="control-kpi-value">{modelsText}</span>
                </div>
                <div className="control-kpi">
                  <span className="control-kpi-label">已配置渠道</span>
                  <span className="control-kpi-value">{channelsText}</span>
                </div>
              </div>
            </div>
            <div className="control-hero-side">
              <div className={mergeClassNames('control-health-pill', health.level)}>
                <span className="control-health-dot" />
                {health.label}
              </div>
              <div className="control-health-detail">{health.detail}</div>
              <div className="control-head-actions">
                <button
                  id="controlRefreshBtn"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={isButtonDisabled('controlRefreshBtn') || isLoading}
                  onClick={refreshControlInfo}
                >
                  刷新探测
                </button>
                <button
                  id="controlCopyBtn"
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={!hasControlData}
                  onClick={copyControlInfo}
                >
                  复制诊断信息
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
