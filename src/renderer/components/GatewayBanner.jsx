export default function GatewayBanner({ gateway, stopGateway }) {
  return (
    <div className="gateway-banner" style={{ display: gateway.visible ? 'flex' : 'none' }}>
      <div className="gateway-dot" />
      <div className="gateway-banner-text">
        <span className="gateway-banner-title">Gateway 运行中</span>
        <span className="gateway-url">{gateway.url}</span>
      </div>
      <div className="gateway-banner-actions">
        <button type="button" className="btn btn-outline btn-sm" onClick={() => window.appAPI.openGateway()}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M7 2h3v3M10 2L6.5 5.5M5 2H2.5A.5.5 0 0 0 2 2.5v7a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5V7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          在浏览器打开
        </button>
        <button type="button" className="btn btn-danger btn-sm" onClick={stopGateway}>
          停止
        </button>
      </div>
    </div>
  );
}
