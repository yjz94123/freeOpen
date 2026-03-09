const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tar = require('tar');
const Module = require('node:module');

function createElectronStub(env, handlers) {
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
      getVersion() { return '0.1.2-test'; },
      getLocale() { return 'zh-CN'; },
      whenReady() { return new Promise(() => {}); },
      on() {},
      quit() {},
      commandLine: { appendSwitch() {} },
      setLoginItemSettings() {},
      getLoginItemSettings() { return { openAtLogin: false }; }
    },
    BrowserWindow: class BrowserWindow {
      constructor() {
        this.webContents = {
          send() {},
          on() {},
          setWindowOpenHandler() { return { action: 'deny' }; }
        };
      }
      static getAllWindows() { return []; }
      loadURL() {}
      loadFile() {}
      on() {}
      once() {}
      show() {}
      hide() {}
      focus() {}
      isVisible() { return false; }
      minimize() {}
      close() {}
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
    Tray: class Tray { setToolTip() {} setContextMenu() {} on() {} destroy() {} },
    nativeImage: {
      createFromBitmap() { return { setTemplateImage() {} }; },
      createEmpty() { return {}; }
    },
    Menu: { buildFromTemplate() { return {}; }, setApplicationMenu() {} },
    clipboard: { writeText() {} }
  };
}

function bootMainWithMocks(env, fetchImpl) {
  const handlers = new Map();
  const electronStub = createElectronStub(env, handlers);
  const originalLoad = Module._load;
  const originalFetch = global.fetch;

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'electron') return electronStub;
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

test('marketplace:install-skill falls back to awesome skills when only skillId is provided', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'openinstall-awesome-fallback-test-'));
  const env = {
    tempRoot,
    userDataDir: path.join(tempRoot, 'userData'),
    logsDir: path.join(tempRoot, 'logs'),
    homeDir: path.join(tempRoot, 'home'),
    tempDir: path.join(tempRoot, 'temp'),
    codexHome: path.join(tempRoot, 'codex-home')
  };
  fs.mkdirSync(env.userDataDir, { recursive: true });
  fs.mkdirSync(env.logsDir, { recursive: true });
  fs.mkdirSync(env.homeDir, { recursive: true });
  fs.mkdirSync(env.tempDir, { recursive: true });
  fs.mkdirSync(env.codexHome, { recursive: true });

  const oldCodexHome = process.env.CODEX_HOME;
  process.env.CODEX_HOME = env.codexHome;

  const repoBuildRoot = path.join(tempRoot, 'repo-build');
  const repoRootName = 'skills-main';
  const sourceSkillDir = path.join(repoBuildRoot, repoRootName, 'skills', 'test-author', 'test-skill');
  fs.mkdirSync(sourceSkillDir, { recursive: true });
  fs.writeFileSync(path.join(sourceSkillDir, 'SKILL.md'), '# test skill\n', 'utf8');

  const archivePath = path.join(tempRoot, 'skills-main.tgz');
  await tar.c({ gzip: true, file: archivePath, cwd: repoBuildRoot }, [repoRootName]);
  const archiveBuffer = fs.readFileSync(archivePath);

  // awesome-skills sections served by freeopen-server (what the server would return)
  const awesomeSections = [
    {
      id: 'awesome-coding-agents-and-ides',
      name: '编码助手与 IDE',
      skills: [
        {
          id: 'test-author/test-skill',
          name: 'Test Skill',
          description: 'test desc',
          repoUrl: 'https://github.com/openclaw/skills/tree/main/skills/test-author/test-skill',
          source: 'openclaw/skills',
          tags: [],
          level: '',
          maintainers: ['test-author'],
          stars: 0
        }
      ],
      totalCount: 1,
      categorySlug: 'coding-agents-and-ides'
    }
  ];

  const { handlers, restore } = bootMainWithMocks(env, async (url) => {
    const textUrl = String(url);
    if (textUrl.includes('/api/marketplace/awesome-skills')) {
      return new Response(JSON.stringify({ sections: awesomeSections }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (textUrl.includes('codeload.github.com/openclaw/skills/tar.gz/refs/heads/main')) {
      return new Response(archiveBuffer, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
    }
    // Allow other server API calls to fail gracefully (no token, no server)
    if (textUrl.includes('/api/')) {
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Unexpected URL: ${textUrl}`);
  });

  try {
    const installSkill = handlers.get('marketplace:install-skill');
    assert.equal(typeof installSkill, 'function');

    const first = await installSkill({}, { skillId: 'test-author/test-skill' });
    assert.equal(first.ok, true, JSON.stringify(first));

    const installedSkillFile = path.join(env.codexHome, 'skills', 'test-skill', 'SKILL.md');
    assert.equal(fs.existsSync(installedSkillFile), true);

    const second = await installSkill({}, { skillId: 'test-author/test-skill' });
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(second.alreadyInstalled, true);
  } finally {
    restore();
    if (oldCodexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = oldCodexHome;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
