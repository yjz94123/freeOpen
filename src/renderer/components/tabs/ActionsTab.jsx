import { mergeClassNames } from '../../lib/ui.js';

export default function ActionsTab({
  active,
  isButtonDisabled,
  isInstalled,
  startAction,
  confirmUpdate,
  confirmReinstall,
  confirmUninstall,
  runDiagnose,
  diagnose,
  progress,
  steps
}) {
  return (
    <div className={mergeClassNames('tab-panel', active && 'active')}>
      <div className="panel-grid">

        {/* ── 快速操作 ── */}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">快速操作</h2>
          </div>
          <div className="card-body">

            {/* Install CTA — 未安装时显示 */}
            {!isInstalled ? (
              <div className="actions-install-wrap">
                <button
                  id="installBtn"
                  type="button"
                  className="btn btn-primary actions-install-btn"
                  disabled={isButtonDisabled('installBtn')}
                  onClick={() => startAction('install')}
                >
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <path d="M7 1v8M4 6.5L7 9.5l3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M1.5 11.5h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  安装 openInstall 服务
                </button>
              </div>
            ) : null}

            {/* Secondary actions — horizontal equal row */}
            <div className="actions-row">
              <button
                id="startBtn"
                type="button"
                className="btn btn-primary actions-row-btn"
                disabled={isButtonDisabled('startBtn')}
                onClick={() => startAction('start')}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M3 2l7 4-7 4V2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
                </svg>
                启动
              </button>
              <button
                id="updateBtn"
                type="button"
                className="btn btn-success actions-row-btn"
                disabled={isButtonDisabled('updateBtn')}
                onClick={confirmUpdate}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M2 6A4 4 0 0 1 9.5 3.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                  <path d="M10 6A4 4 0 0 1 2.5 8.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                  <path d="M8 2l1.5 1.5L8 5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                更新
              </button>
              <button
                id="repairBtn"
                type="button"
                className="btn btn-ghost actions-row-btn"
                disabled={isButtonDisabled('repairBtn')}
                onClick={() => startAction('repair')}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M10 3L7.5 5.5l-1-1L9 2M10 3l.5.5-2.5 2.5-1.5-.5.5-1.5 3-1.5z" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M2 10l4.5-4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                </svg>
                修复
              </button>
              <button
                id="reinstallBtn"
                type="button"
                className="btn btn-warning actions-row-btn"
                disabled={isButtonDisabled('reinstallBtn')}
                onClick={confirmReinstall}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M2 6A4 4 0 0 1 9.5 3.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                  <path d="M10 6A4 4 0 0 1 2.5 8.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                  <path d="M8 2l1.5 1.5L8 5M4 7.5l-1.5 1.5L4 10.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                重装
              </button>
            </div>

            {/* Utilities */}
            <div className="actions-util-row">
              <button
                id="diagnoseBtn"
                type="button"
                className="btn btn-outline btn-sm"
                disabled={isButtonDisabled('diagnoseBtn')}
                onClick={runDiagnose}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M6 4v2.5M6 8h.01" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                </svg>
                系统诊断
              </button>
              <button
                id="uninstallBtn"
                type="button"
                className="btn btn-danger btn-sm"
                disabled={isButtonDisabled('uninstallBtn')}
                onClick={confirmUninstall}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path d="M2 3h8M5 3V2h2v1M4.5 3l.5 6M7.5 3l-.5 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                卸载
              </button>
            </div>

            {/* Diagnose results */}
            <div className="diagnose-result" style={{ display: diagnose.visible ? '' : 'none' }}>
              {diagnose.loading ? (
                <div className="check-item" style={{ color: 'var(--text-3)' }}>诊断中…</div>
              ) : diagnose.error ? (
                <div className="check-item fail">
                  <span className="check-icon">✗</span>
                  <span className="check-name">诊断失败</span>
                  <span className="check-message">{diagnose.error}</span>
                </div>
              ) : (
                diagnose.items.map((check, index) => (
                  <div key={`diagnose-${index}-${check.name}`} className={mergeClassNames('check-item', check.ok ? 'ok' : 'fail')}>
                    <span className="check-icon">{check.ok ? '✓' : '✗'}</span>
                    <span className="check-name">{check.name}</span>
                    <span className="check-message">{check.message || ''}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {/* ── 安装进度 ── */}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">安装进度</h2>
          </div>
          <div className="card-body">
            <div className="progress-wrap">
              <div className="progress">
                <div className="progress-bar" style={{ width: `${Math.min(100, Math.max(0, Number(progress.value) || 0))}%` }} />
              </div>
              <div className="progress-label">{progress.label}</div>
            </div>
            <ul className="steps">
              {steps.map((step) => (
                <li key={step.id} data-step={step.id} data-status={step.status}>
                  <span>{step.label}</span>
                  <span className="step-status">{step.statusLabel}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

      </div>
    </div>
  );
}
