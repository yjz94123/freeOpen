import { mergeClassNames } from '../../lib/ui.js';

export default function AuthModal({
  visible,
  auth,
  intentText,
  setAuthMode,
  setAuthServerUrl,
  setAuthField,
  submitAuth,
  onClose
}) {
  if (!visible) return null;

  const authMode = auth && auth.mode === 'register' ? 'register' : 'login';
  const authForms = auth && auth.forms ? auth.forms : {};

  return (
    <div className="auth-modal-overlay">
      <div className="auth-modal">
        <div className="auth-modal-header">
          <h3 className="auth-modal-title">{authMode === 'register' ? '注册账号' : '登录账号'}</h3>
          <button type="button" className="auth-modal-close" onClick={onClose}>×</button>
        </div>
        <div className="auth-modal-subtitle">登录后可使用 openInstall 插件市场与 Skill 市场，操作和控制面板可免登录访问。</div>
        {intentText ? <div className="auth-modal-intent">{intentText}</div> : null}

        <div className="auth-gate-form">
          <input
            type="text"
            className="auth-gate-input"
            placeholder="服务端地址（例如 https://leo.aitradehk.com）"
            value={auth && auth.serverUrl ? auth.serverUrl : ''}
            onChange={(event) => setAuthServerUrl(event.target.value)}
          />
        </div>

        <div className="auth-gate-tabs">
          <button type="button" className={mergeClassNames('auth-tab-btn', authMode === 'login' && 'active')} onClick={() => setAuthMode('login')}>
            登录
          </button>
          <button type="button" className={mergeClassNames('auth-tab-btn', authMode === 'register' && 'active')} onClick={() => setAuthMode('register')}>
            注册
          </button>
        </div>

        <div className="auth-gate-form">
          {authMode === 'register' ? (
            <input
              type="text"
              className="auth-gate-input"
              placeholder="用户名"
              value={authForms.registerUsername || ''}
              onChange={(event) => setAuthField('registerUsername', event.target.value)}
            />
          ) : null}
          <input
            type="email"
            className="auth-gate-input"
            placeholder="邮箱"
            value={authMode === 'register' ? (authForms.registerEmail || '') : (authForms.loginEmail || '')}
            onChange={(event) => setAuthField(authMode === 'register' ? 'registerEmail' : 'loginEmail', event.target.value)}
          />
          <input
            type="password"
            className="auth-gate-input"
            placeholder="密码"
            value={authMode === 'register' ? (authForms.registerPassword || '') : (authForms.loginPassword || '')}
            onChange={(event) => setAuthField(authMode === 'register' ? 'registerPassword' : 'loginPassword', event.target.value)}
          />
        </div>

        {auth && auth.error ? <div className="auth-gate-error">{auth.error}</div> : null}

        <div className="auth-modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>稍后再说</button>
          <button type="button" className="btn btn-primary" disabled={Boolean(auth && auth.submitting)} onClick={submitAuth}>
            {auth && auth.submitting ? '提交中…' : authMode === 'register' ? '注册并继续' : '登录并继续'}
          </button>
        </div>
      </div>
    </div>
  );
}
