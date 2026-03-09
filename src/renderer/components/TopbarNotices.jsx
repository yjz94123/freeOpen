export default function TopbarNotices({
  updateNotice,
  isButtonDisabled,
  confirmUpdate,
}) {
  return (
    <header className="topbar">
      <div className="topbar-notices">
        {updateNotice.visible ? (
          <div className="update-notice">
            <span>{updateNotice.text}</span>
            <button
              id="openclawUpdateBtn"
              type="button"
              className="btn btn-outline btn-sm"
              disabled={isButtonDisabled('openclawUpdateBtn')}
              onClick={confirmUpdate}
            >
              更新 openClaw
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
