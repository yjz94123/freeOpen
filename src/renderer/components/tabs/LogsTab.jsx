import { mergeClassNames } from '../../lib/ui.js';

export default function LogsTab({ active, logContainerRef, visibleLogs, logPlaceholder, logFilter, setLogFilter, resetLog, inputEnabled, stdinValue, setStdinValue, sendStdin }) {
  return (
    <div className={mergeClassNames('tab-panel', active && 'active')}>
      <section className="card card-full">
        <div className="card-header">
          <h2 className="card-title">运行日志</h2>
          <div className="card-actions">
            <div className="log-search-wrap">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <circle cx="5" cy="5" r="3.5" stroke="currentColor" strokeWidth="1.2" />
                <path d="M8 8l2 2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
              <input type="text" className="log-search-input" placeholder="过滤日志…" value={logFilter} onChange={(event) => setLogFilter(event.target.value)} />
            </div>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => resetLog('日志已清空。')}>清空</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => window.appAPI.openLogsDir()}>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M7 2h3v3M10 2L6.5 5.5M5 2H2.5A.5.5 0 0 0 2 2.5v7a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5V7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              打开目录
            </button>
          </div>
        </div>
        <div className="card-body">
          <div className="log" ref={logContainerRef}>
            {visibleLogs.length > 0 ? (
              visibleLogs.map((line, index) => (
                <div key={`${index}-${line.text}`} className={line.className} data-raw={line.raw}>
                  {line.text}
                </div>
              ))
            ) : (
              <div className="log-empty">{logPlaceholder}</div>
            )}
          </div>
          <div className="input-section" style={{ display: inputEnabled ? '' : 'none' }}>
            <div className="input-row">
              <input
                type="text"
                className="field-input"
                placeholder="输入内容并按回车发送…"
                disabled={!inputEnabled}
                value={stdinValue}
                onChange={(event) => setStdinValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    sendStdin();
                  }
                }}
              />
              <button type="button" className="btn btn-outline" disabled={!inputEnabled} onClick={sendStdin}>发送</button>
            </div>
            <p className="input-hint">初始化过程中需要您输入时才会显示此区域。</p>
          </div>
        </div>
      </section>
    </div>
  );
}
