const XCODE_RE = /xcode-select|xcodebuild|No Xcode or CLT|gyp ERR.*build|xcrun/i;

function summarizeDetail(err) {
  const LOG_PATH_RE = /^A complete log of this run can be found in:/i;
  const lines = String(err && (err.detail || err.stderr || err.message) || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    // Support both legacy "npm ERR!" and modern "npm error" prefixes
    .map((line) => line.replace(/^npm (ERR!|error)\s*/i, ''))
    .filter((line) => !LOG_PATH_RE.test(line));
  if (lines.length === 0) return '';

  const detail = lines[lines.length - 1];
  return detail.length > 160 ? `${detail.slice(0, 157)}...` : detail;
}

function toHumanError(err) {
  const code = err && (err.code || err.errno || err.exitCode);
  const detail = summarizeDetail(err);

  let msg = '安装失败：发生未知错误，请重试。';

  if (code === 'ENOENT') {
    msg = '安装失败：安装器内部文件缺失，请重新下载安装包。';
  } else if (code === 'UNSUPPORTED_PLATFORM') {
    msg = '安装失败：当前系统暂不支持，请联系技术支持。';
  } else if (code === 'OPENCLAW_NOT_FOUND') {
    msg = '安装失败：缺少 openclaw 文件，请重新下载安装包。';
  } else if (code === 'OPENCLAW_DOWNLOAD_FAILED') {
    msg = '安装失败：无法下载 openclaw，请检查网络后重试。';
  } else if (code === 'OPENCLAW_DOWNLOAD_NOT_FOUND') {
    msg = '安装失败：未找到 openclaw 的下载地址，请联系技术支持。';
  } else if (code === 'OPENCLAW_EXTRACT_FAILED') {
    msg = '安装失败：解压 openclaw 失败，请重试。';
  } else if (code === 'OPENCLAW_INVALID_PACKAGE') {
    msg = '安装失败：openclaw 包结构异常，请重新下载。';
  } else if (code === 'OPENCLAW_INTEGRITY_MISMATCH') {
    msg = '安装失败：下载文件校验失败，请重试或检查网络。';
  } else if (code === 'OPENCLAW_WIN_BUILD_TOOLS_MISSING') {
    msg = '安装失败：Windows 缺少构建工具（Visual Studio Build Tools + Python 3），且未检测到 winget。'
      + '请从 https://aka.ms/vs/17/release/vs_buildtools.exe 手动下载安装，并确保已安装 Python 3，完成后重试。';
  } else if (code === 'OPENCLAW_PM_NOT_FOUND') {
    msg = err && err.bundled
      ? '安装失败：安装器缺少内置 npm 运行时，请重新下载安装包。'
      : '安装失败：未找到 npm，请安装 Node.js 或使用预打包的 openclaw。';
  } else if (code === 'OPENCLAW_DEP_INSTALL_FAILED') {
    msg = '安装失败：openclaw 依赖安装失败，请检查网络或稍后重试。';
    const rawOutput = String(err && (err.stderr || err.stdout || '') || '');
    if (XCODE_RE.test(detail) || XCODE_RE.test(rawOutput)) {
      msg = '安装失败：macOS 缺少 Xcode 命令行工具，导致原生依赖编译失败。请在终端执行：xcode-select --install，安装完成后重试。';
    } else if (/\bENOENT\b|spawn\s+\S+\s+ENOENT|gyp ERR! find VS|gyp ERR! find Python/i.test(detail) || /\bENOENT\b|spawn\s+\S+\s+ENOENT|gyp ERR! find VS|gyp ERR! find Python/i.test(rawOutput)) {
      msg = '安装失败：openclaw 依赖安装时缺少系统构建工具（ENOENT）。Windows 请安装 Visual Studio Build Tools（含 C++）、Python 3，并确保 cmake 可用后重试。';
    } else if (/EAI_AGAIN|ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(detail)) {
      msg = '安装失败：openclaw 依赖下载失败，请检查网络或代理设置后重试。';
    } else if (/EACCES|EPERM/i.test(detail)) {
      msg = '安装失败：openclaw 依赖安装时权限不足，请先关闭占用进程后重试；仍失败请以管理员身份运行。';
    } else if (/ENOSPC/i.test(detail)) {
      msg = '安装失败：openclaw 依赖安装时磁盘空间不足，请清理空间后重试。';
    }
    if (detail && !XCODE_RE.test(detail)) msg = `${msg} 详情：${detail}`;
  } else if (code === 'ENOTFOUND' || code === 'ECONNREFUSED' || code === 'ECONNRESET') {
    msg = '安装失败：网络连接失败，请检查网络后重试。如使用代理，可在高级设置中填写自定义下载地址。';
  } else if (code === 'EACCES' || code === 'EPERM') {
    msg = '安装失败：权限不足，请先关闭占用进程后重试；仍失败请以管理员身份运行。';
  } else if (code === 'ENOSPC') {
    msg = '安装失败：磁盘空间不足，请清理空间后重试。';
  } else if (code === 'EBUSY') {
    msg = '安装失败：文件被占用，请关闭相关程序后重试。';
  } else if (code === 'ETIMEDOUT') {
    msg = '安装失败：下载超时，请检查网络或在高级设置中配置自定义下载地址后重试。';
  } else if (code === 'EISDIR' || code === 'ENOTDIR') {
    msg = '安装失败：安装路径异常，请重新下载安装包。';
  } else if (typeof code === 'number') {
    if (/enableCompileCache|The requested module 'node:module' does not provide an export named 'enableCompileCache'/i.test(detail)) {
      msg = '安装失败：安装器内置 Node.js 版本过低，无法运行当前 openclaw，请更新安装器后重试。';
    } else {
      msg = `安装失败：运行错误（错误码 ${code}），请重试。`;
      if (detail) msg = `${msg} 详情：${detail}`;
    }
  }

  const e = new Error(msg);
  e.humanMessage = msg;
  return e;
}

function isXcodeError(err) {
  if (!err || err.code !== 'OPENCLAW_DEP_INSTALL_FAILED') return false;
  const rawOutput = String(err.stderr || err.stdout || '');
  const detail = summarizeDetail(err);
  return XCODE_RE.test(detail) || XCODE_RE.test(rawOutput);
}

module.exports = { toHumanError, isXcodeError };
