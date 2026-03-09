import { mergeClassNames } from '../../lib/ui.js';

export default function AuthGate({ active, moduleName, onLogin, onGoActions }) {
  return (
    <div className={mergeClassNames('tab-panel', active && 'active')}>
      <div className="auth-gate auth-gate-panel">
        <div className="auth-gate-card">
          <div className="auth-gate-title">{moduleName}需登录后使用</div>
          <div className="auth-gate-subtitle">登录后可安装官方插件、社区插件和 Skills。</div>
          <div className="auth-gate-actions">
            <button type="button" className="btn btn-primary" onClick={onLogin}>登录后继续</button>
            <button type="button" className="btn btn-outline" onClick={onGoActions}>先去操作模块</button>
          </div>
        </div>
      </div>
    </div>
  );
}
