export default function UpdateModal({
  installerUpdateModal,
  installerUpdateProgress,
  onStart,
  onDismiss,
}) {
  if (!installerUpdateModal.visible) return null;

  const { latestVersion, currentVersion } = installerUpdateModal;
  const { downloading, downloaded, percent, error } = installerUpdateProgress;

  const isActive = downloading || downloaded || Boolean(error);

  return (
    <div className="update-modal-overlay">
      <div className="update-modal">
        <div className="update-modal-header">
          <span className="update-modal-badge">NEW</span>
          <h3 className="update-modal-title">发现 openInstall 新版本</h3>
        </div>

        <div className="update-modal-versions">
          {currentVersion && <span className="update-modal-ver current">v{currentVersion}</span>}
          {currentVersion && latestVersion && <span className="update-modal-arrow">→</span>}
          {latestVersion && <span className="update-modal-ver latest">v{latestVersion}</span>}
        </div>

        {downloading && (
          <div className="update-modal-progress">
            <div className="update-modal-progress-track">
              <div className="update-modal-progress-bar" style={{ width: `${percent}%` }} />
            </div>
            <span className="update-modal-progress-label">{percent}%</span>
          </div>
        )}

        {downloaded && !error && (
          <p className="update-modal-status ok">下载完成，等待重启安装…</p>
        )}

        {Boolean(error) && (
          <p className="update-modal-status err">更新失败：{error}</p>
        )}

        <div className="update-modal-actions">
          {!isActive && (
            <>
              <button type="button" className="btn btn-outline" onClick={onDismiss}>稍后提醒</button>
              <button type="button" className="btn btn-primary" onClick={onStart}>立即更新</button>
            </>
          )}
          {downloading && (
            <button type="button" className="btn btn-outline" disabled>下载中…</button>
          )}
          {(downloaded || Boolean(error)) && (
            <button type="button" className="btn btn-outline" onClick={onDismiss}>关闭</button>
          )}
        </div>
      </div>
    </div>
  );
}
