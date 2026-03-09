function createRedirectDownloadArgs(nextUrl, dest, onLog, integrity, onProgress, redirectCount) {
  return [nextUrl, dest, onLog, integrity, onProgress, redirectCount + 1];
}

module.exports = {
  createRedirectDownloadArgs
};
