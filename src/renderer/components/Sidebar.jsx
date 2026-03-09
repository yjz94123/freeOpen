import LogoMark from './LogoMark.jsx';
import { mergeClassNames } from '../lib/ui.js';

const NAV_BUTTONS = [
  {
    id: 'actions',
    label: '操作',
    requiresAuth: false,
    icon: (
      <svg className="nav-icon" width="15" height="15" viewBox="0 0 15 15" fill="none">
        <path d="M7.5 1.5L13 4.5V10.5L7.5 13.5L2 10.5V4.5L7.5 1.5Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        <circle cx="7.5" cy="7.5" r="1.5" fill="currentColor" />
      </svg>
    )
  },
  {
    id: 'control',
    label: '控制面板',
    requiresAuth: false,
    icon: (
      <svg className="nav-icon" width="15" height="15" viewBox="0 0 15 15" fill="none">
        <rect x="2.2" y="2.4" width="10.6" height="10.2" rx="2" stroke="currentColor" strokeWidth="1.2" />
        <path d="M5.1 5.4h4.8M5.1 7.5h4.8M5.1 9.6h3.1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    )
  },
  {
    id: 'config',
    label: '配置',
    requiresAuth: false,
    icon: (
      <svg className="nav-icon" width="15" height="15" viewBox="0 0 15 15" fill="none">
        <circle cx="7.5" cy="7.5" r="2" stroke="currentColor" strokeWidth="1.3" />
        <path d="M7.5 1v1.5M7.5 12.5V14M1 7.5h1.5M12.5 7.5H14M2.93 2.93l1.06 1.06M11.01 11.01l1.06 1.06M2.93 12.07l1.06-1.06M11.01 3.99l1.06-1.06" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    )
  },
  {
    id: 'marketplace',
    label: '市场',
    requiresAuth: false,
    icon: (
      <svg className="nav-icon" width="15" height="15" viewBox="0 0 15 15" fill="none">
        <path d="M2.2 4.8h10.6l-.8 7.2H3l-.8-7.2Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M5.2 4.8a2.3 2.3 0 1 1 4.6 0" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    )
  },
  {
    id: 'logs',
    label: '日志',
    requiresAuth: false,
    icon: (
      <svg className="nav-icon" width="15" height="15" viewBox="0 0 15 15" fill="none">
        <rect x="1.5" y="2.5" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
        <path d="M4 5.5h7M4 7.5h7M4 9.5h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    )
  }
];

export default function Sidebar({
  activeTab,
  setActiveTab,
  actionNote,
  installStatus,
  appState,
  appVersion,
}) {
  return (
    <aside className="sidebar">
      <div className="sidebar-logo">
        <div className="logo-mark">
          <LogoMark />
        </div>
        <div className="sidebar-logo-text">
          <span className="logo-name">openInstall</span>
          <span className="logo-tag">{appVersion ? `v${appVersion}` : 'Control Center'}</span>
        </div>
      </div>

      <nav className="sidebar-nav">
        {NAV_BUTTONS.map((button) => (
          <button
            key={button.id}
            type="button"
            className={mergeClassNames('tab-btn', activeTab === button.id && 'active')}
            onClick={() => setActiveTab(button.id)}
          >
            {button.icon}
            <span className="tab-btn-label">{button.label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-action-note">{actionNote}</div>

      <div className="sidebar-footer">
        <div className="sidebar-status">
          <div className={installStatus.className || 'install-status'}>{installStatus.text}</div>
          <div className={mergeClassNames('state-pill', appState.running && 'running')}>{appState.text}</div>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm sidebar-help"
          title="文档与帮助"
          onClick={() => window.appAPI.openExternal('https://github.com/openclaw/openclaw')}
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <circle cx="6.5" cy="6.5" r="5.5" stroke="currentColor" strokeWidth="1.2" />
            <path d="M6.5 9V8.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <path d="M4.5 5a2 2 0 0 1 4 0c0 1-1 1.5-2 2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          帮助
        </button>
      </div>
    </aside>
  );
}
