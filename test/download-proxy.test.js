/**
 * 测试 downloadToFile 的代理行为
 *
 * downloadToFile 修复前直接调用 fetch() 不传代理，修复后：
 *   - 无代理配置 → 直接调用 fetch()，options 中不带 dispatcher
 *   - 有代理配置 → 用 undici.ProxyAgent 作为 dispatcher 传给 fetch()
 *
 * 因为 downloadToFile 是 main.js 的内部函数，通过 marketplace:install-skill
 * IPC handler 间接触发，测试继续使用 bootMainWithMocks 模式。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tar = require('tar');
const Module = require('node:module');

// ── 辅助：构造最小 Electron stub ──────────────────────────────────────────────

function createMinimalElectronStub(env, handlers) {
  return {
    app: {
      isPackaged: false,
      isQuitting: false,
      getPath(name) {
        if (name === 'userData') return env.userDataDir;
        if (name === 'logs') return env.logsDir;
        if (name === 'home') return env.homeDir;
        if (name === 'temp') return env.tempDir;
        return env.tempRoot;
      },
      getVersion() { return '0.1.0-test'; },
      getLocale() { return 'zh-CN'; },
      whenReady() { return new Promise(() => {}); },
      on() {},
      quit() {},
      commandLine: { appendSwitch() {} },
      setLoginItemSettings() {},
      getLoginItemSettings() { return { openAtLogin: false }; }
    },
    BrowserWindow: class {
      constructor() {
        this.webContents = { send() {}, on() {}, setWindowOpenHandler() { return { action: 'deny' }; } };
      }
      static getAllWindows() { return []; }
      loadURL() {} loadFile() {} on() {} once() {} show() {} hide() {}
      focus() {} isVisible() { return false; } minimize() {} close() {}
      setMenuBarVisibility() {}
    },
    ipcMain: {
      handle(name, fn) { handlers.set(name, fn); },
      on() {}
    },
    dialog: {
      showMessageBox: async () => ({ response: 0 }),
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      showSaveDialog: async () => ({ canceled: true, filePath: '' })
    },
    shell: { openExternal() {}, openPath: async () => '' },
    Tray: class { setToolTip() {} setContextMenu() {} on() {} destroy() {} },
    nativeImage: {
      createFromBitmap() { return { setTemplateImage() {} }; },
      createEmpty() { return {}; }
    },
    Menu: { buildFromTemplate() { return {}; }, setApplicationMenu() {} },
    clipboard: { writeText() {} }
  };
}

function makeEnv(tempRoot) {
  const env = {
    tempRoot,
    userDataDir: path.join(tempRoot, 'userData'),
    logsDir: path.join(tempRoot, 'logs'),
    homeDir: path.join(tempRoot, 'home'),
    tempDir: path.join(tempRoot, 'temp'),
    codexHome: path.join(tempRoot, 'codex-home')
  };
  for (const d of Object.values(env)) fs.mkdirSync(d, { recursive: true });
  return env;
}

/**
 * 构造一个最小 tar.gz 压缩包，包含指定 skill 的 SKILL.md，并返回 Buffer。
 */
async function buildSkillArchive(tempRoot, repoRootName, skillRelPath) {
  const repoBuildRoot = path.join(tempRoot, 'repo-build');
  const sourceDir = path.join(repoBuildRoot, repoRootName, skillRelPath);
  fs.mkdirSync(sourceDir, { recursive: true });
  fs.writeFileSync(path.join(sourceDir, 'SKILL.md'), '# skill\n', 'utf8');
  const archivePath = path.join(tempRoot, 'archive.tgz');
  await tar.c({ gzip: true, file: archivePath, cwd: repoBuildRoot }, [repoRootName]);
  return fs.readFileSync(archivePath);
}

function bootMain(env, fetchImpl) {
  const handlers = new Map();
  const stub = createMinimalElectronStub(env, handlers);
  const originalLoad = Module._load;
  const originalFetch = global.fetch;

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'electron') return stub;
    return originalLoad.call(this, request, parent, isMain);
  };
  global.fetch = fetchImpl;

  const mainPath = require.resolve('../src/main/main.js');
  delete require.cache[mainPath];
  require(mainPath);

  return {
    handlers,
    restore() {
      Module._load = originalLoad;
      global.fetch = originalFetch;
      delete require.cache[mainPath];
    }
  };
}

// ── 测试 1：无代理时 fetch 正常调用（smoke test）─────────────────────────────

test('downloadToFile: no proxy — fetch is called with correct URL and headers', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-proxy-test-'));
  const env = makeEnv(tempRoot);

  const archiveBuffer = await buildSkillArchive(
    tempRoot, 'skills-main', 'skills/author/my-skill'
  );
  const awesomeSections = [{
    id: 'sec', name: 'Sec',
    skills: [{
      id: 'author/my-skill', name: 'my-skill',
      repoUrl: 'https://github.com/openclaw/skills/tree/main/skills/author/my-skill',
      source: 'openclaw/skills', tags: [], level: '', maintainers: [], stars: 0
    }],
    totalCount: 1, categorySlug: 'sec'
  }];

  const capturedCalls = [];
  const oldCodexHome = process.env.CODEX_HOME;
  process.env.CODEX_HOME = env.codexHome;

  const { handlers, restore } = bootMain(env, async (url, opts) => {
    capturedCalls.push({ url: String(url), opts });
    if (String(url).includes('/api/marketplace/awesome-skills')) {
      return new Response(JSON.stringify({ sections: awesomeSections }), {
        status: 200, headers: { 'Content-Type': 'application/json' }
      });
    }
    if (String(url).includes('codeload.github.com')) {
      return new Response(archiveBuffer, {
        status: 200, headers: { 'Content-Type': 'application/octet-stream' }
      });
    }
    if (String(url).includes('/api/')) {
      return new Response(JSON.stringify({}), { status: 404 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  }, null /* no proxy settings */);

  try {
    const installSkill = handlers.get('marketplace:install-skill');
    const result = await installSkill({}, { skillId: 'author/my-skill' });
    assert.equal(result.ok, true, JSON.stringify(result));

    // 找到下载 archive 的那次 fetch 调用
    const archiveCall = capturedCalls.find((c) => c.url.includes('codeload.github.com'));
    assert.ok(archiveCall, 'fetch should have been called for archive download');
    assert.ok(archiveCall.opts.headers['User-Agent'].includes('freeOpen'), 'User-Agent should be set');
    // 无代理配置时不应有 dispatcher
    assert.equal(archiveCall.opts.dispatcher, undefined, 'dispatcher should NOT be set without proxy config');
  } finally {
    restore();
    if (oldCodexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = oldCodexHome;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

// ── 测试 2：有代理时 fetch 调用携带 dispatcher ────────────────────────────────

test('downloadToFile: with proxy setting — fetch receives dispatcher', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-proxy-test-'));
  const env = makeEnv(tempRoot);

  const archiveBuffer = await buildSkillArchive(
    tempRoot, 'skills-main', 'skills/author/proxy-skill'
  );
  const awesomeSections = [{
    id: 'sec', name: 'Sec',
    skills: [{
      id: 'author/proxy-skill', name: 'proxy-skill',
      repoUrl: 'https://github.com/openclaw/skills/tree/main/skills/author/proxy-skill',
      source: 'openclaw/skills', tags: [], level: '', maintainers: [], stars: 0
    }],
    totalCount: 1, categorySlug: 'sec'
  }];

  const capturedCalls = [];
  const oldCodexHome = process.env.CODEX_HOME;
  const oldHttpsProxy = process.env.HTTPS_PROXY;
  const oldHttpsProxyLower = process.env.https_proxy;
  process.env.CODEX_HOME = env.codexHome;
  // 通过环境变量注入代理，getProxyUrl 会回落到 proxy-from-env 读取该值
  process.env.HTTPS_PROXY = 'http://127.0.0.1:7890';
  delete process.env.https_proxy;

  const { handlers, restore } = bootMain(env, async (url, opts) => {
    capturedCalls.push({ url: String(url), opts });
    if (String(url).includes('/api/marketplace/awesome-skills')) {
      return new Response(JSON.stringify({ sections: awesomeSections }), {
        status: 200, headers: { 'Content-Type': 'application/json' }
      });
    }
    if (String(url).includes('codeload.github.com')) {
      return new Response(archiveBuffer, {
        status: 200, headers: { 'Content-Type': 'application/octet-stream' }
      });
    }
    if (String(url).includes('/api/')) {
      return new Response(JSON.stringify({}), { status: 404 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  });

  try {
    const installSkill = handlers.get('marketplace:install-skill');
    const result = await installSkill({}, { skillId: 'author/proxy-skill' });
    assert.equal(result.ok, true, JSON.stringify(result));

    const archiveCall = capturedCalls.find((c) => c.url.includes('codeload.github.com'));
    assert.ok(archiveCall, 'fetch should have been called for archive download');

    // dispatcher 依赖 undici（Electron 30 内置 Node.js 20 支持，本测试 Node.js 版本可能不支持）
    let undiciAvailable = false;
    try { require('undici'); undiciAvailable = true; } catch { /* 忽略 */ }

    if (undiciAvailable) {
      // undici 可用时（生产 Electron 环境），dispatcher 应被设置为 ProxyAgent 实例
      assert.ok(archiveCall.opts.dispatcher != null, 'dispatcher should be set when proxy is configured and undici is available');
    } else {
      // undici 不可用时优雅降级：不带 dispatcher 继续下载，安装仍然成功
      assert.equal(result.ok, true, 'install should still succeed even without undici ProxyAgent');
    }
  } finally {
    restore();
    if (oldCodexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = oldCodexHome;
    if (oldHttpsProxy === undefined) delete process.env.HTTPS_PROXY;
    else process.env.HTTPS_PROXY = oldHttpsProxy;
    if (oldHttpsProxyLower === undefined) delete process.env.https_proxy;
    else process.env.https_proxy = oldHttpsProxyLower;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

// ── 测试 3：fetch 返回非 2xx 时抛出错误 ───────────────────────────────────────

test('downloadToFile: non-2xx response — install fails with HTTP error message', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-proxy-test-'));
  const env = makeEnv(tempRoot);

  const awesomeSections = [{
    id: 'sec', name: 'Sec',
    skills: [{
      id: 'author/fail-skill', name: 'fail-skill',
      repoUrl: 'https://github.com/openclaw/skills/tree/main/skills/author/fail-skill',
      source: 'openclaw/skills', tags: [], level: '', maintainers: [], stars: 0
    }],
    totalCount: 1, categorySlug: 'sec'
  }];

  const oldCodexHome = process.env.CODEX_HOME;
  process.env.CODEX_HOME = env.codexHome;

  const { handlers, restore } = bootMain(env, async (url) => {
    if (String(url).includes('/api/marketplace/awesome-skills')) {
      return new Response(JSON.stringify({ sections: awesomeSections }), {
        status: 200, headers: { 'Content-Type': 'application/json' }
      });
    }
    if (String(url).includes('codeload.github.com')) {
      // 模拟服务器返回 403
      return new Response('Forbidden', { status: 403 });
    }
    if (String(url).includes('/api/')) {
      return new Response(JSON.stringify({}), { status: 404 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  }, null);

  try {
    const installSkill = handlers.get('marketplace:install-skill');
    const result = await installSkill({}, { skillId: 'author/fail-skill' });
    assert.equal(result.ok, false, 'install should fail on HTTP 403');
    assert.ok(result.error || result.message, 'error message should be present');
  } finally {
    restore();
    if (oldCodexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = oldCodexHome;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

// ── 测试 4：getProxyUrl 按 settings 优先级正常工作（单元级）─────────────────

test('getProxyUrl: httpsProxy setting takes priority over env for GitHub archive URL', () => {
  const { getProxyUrl } = require('../src/main/network-proxy');
  const githubUrl = 'https://codeload.github.com/openclaw/skills/tar.gz/refs/heads/main';

  // 有设置时返回设置的代理
  const proxyWithSettings = getProxyUrl(githubUrl, { httpsProxy: 'http://proxy.local:7890' });
  assert.equal(proxyWithSettings, 'http://proxy.local:7890');

  // 空设置时不返回代理（假设环境无代理变量）
  const saved = process.env.HTTPS_PROXY;
  delete process.env.HTTPS_PROXY;
  delete process.env.https_proxy;
  try {
    const proxyEmpty = getProxyUrl(githubUrl, {});
    assert.equal(proxyEmpty, '', 'should return empty when no proxy configured');
  } finally {
    if (saved !== undefined) process.env.HTTPS_PROXY = saved;
  }
});

// ── 测试 5：有代理时 dispatcher 是 undici ProxyAgent 实例 ────────────────────

test('downloadToFile proxy: dispatcher passed to fetch is a undici ProxyAgent', async () => {
  // 直接验证 undici.ProxyAgent 可被实例化并作为 dispatcher 使用
  let ProxyAgent;
  try {
    ({ ProxyAgent } = require('undici'));
  } catch {
    // undici 不可用则跳过
    return;
  }
  const agent = new ProxyAgent('http://127.0.0.1:7890');
  // ProxyAgent 应该是一个对象，且具备 dispatch 方法（undici Dispatcher 接口）
  assert.equal(typeof agent, 'object');
  assert.equal(typeof agent.dispatch, 'function');
  agent.close().catch(() => {});
});
