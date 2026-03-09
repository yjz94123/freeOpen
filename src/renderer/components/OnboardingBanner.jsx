import { Fragment } from 'react';
import { mergeClassNames } from '../lib/ui.js';

export default function OnboardingBanner({ onboarding, dismissOnboarding }) {
  return (
    <div className="onboarding-banner" style={{ display: onboarding.visible ? 'flex' : 'none' }}>
      <div className="onboarding-icon">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path d="M10 2L17 6V14L10 18L3 14V6L10 2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <circle cx="10" cy="10" r="2.5" fill="currentColor" opacity="0.5" />
        </svg>
      </div>
      <div className="onboarding-text">
        <div className="onboarding-title">欢迎使用 openInstall</div>
        <div className="onboarding-steps">
          {[1, 2, 3, 4].map((step) => (
            <Fragment key={`flow-${step}`}>
              <span
                className={mergeClassNames('ob-step', onboarding.step === step && 'active', onboarding.step > step && 'done')}
                data-step={String(step)}
              >
                {step === 1 ? '① 安装服务' : step === 2 ? '② 配置模型与渠道' : step === 3 ? '③ 启动服务' : '④ 就绪可用'}
              </span>
              {step < 4 ? <span className="ob-arrow">→</span> : null}
            </Fragment>
          ))}
        </div>
      </div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={dismissOnboarding}>
        知道了
      </button>
    </div>
  );
}
