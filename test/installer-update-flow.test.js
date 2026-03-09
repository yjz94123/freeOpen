const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const Module = require('node:module');

function loadInstallerUpdateWithMocks(options = {}) {
  const availableVersion = options.availableVersion || '0.1.3';
  const currentVersion = options.currentVersion || '0.1.2';
  const dialogResponses = Array.isArray(options.dialogResponses)
    ? [...options.dialogResponses]
    : [1];

  const state = {
    checkCount: 0,
    downloadCount: 0,
    quitAndInstallCount: 0,
    quitAndInstallArgs: [],
    prepareQuitCount: 0,
    relaunchCount: 0,
    quitCount: 0,
    dialogCalls: 0
  };

  const updater = new EventEmitter();
  updater.setFeedURL = () => {};
  updater.checkForUpdates = async () => {
    state.checkCount += 1;
    updater.emit('checking-for-update');
    updater.emit('update-available', { version: availableVersion });
    return { updateInfo: { version: availableVersion } };
  };
  updater.downloadUpdate = async () => {
    state.downloadCount += 1;
    updater.emit('download-progress', { percent: 100 });
    updater.emit('update-downloaded', { version: availableVersion });
    return [];
  };
  updater.quitAndInstall = (...args) => {
    state.quitAndInstallCount += 1;
    state.quitAndInstallArgs.push(args);
  };

  const mockApp = {
    isPackaged: true,
    getVersion: () => currentVersion,
    getPath: () => '/tmp',
    relaunch: () => {
      state.relaunchCount += 1;
    },
    quit: () => {
      state.quitCount += 1;
    }
  };

  const mockDialog = {
    showMessageBox: async () => {
      state.dialogCalls += 1;
      return { response: dialogResponses.shift() ?? 1 };
    }
  };

  const originalLoad = Module._load;
  const originalSetTimeout = global.setTimeout;
  const originalResourcesPath = process.resourcesPath;
  const originalDateNow = Date.now;

  let now = 1_700_000_000_000;
  Date.now = () => now;
  global.setTimeout = () => 0;
  process.resourcesPath = '/tmp';

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'electron') return { app: mockApp, dialog: mockDialog };
    if (request === 'electron-updater') return { autoUpdater: updater };
    return originalLoad.call(this, request, parent, isMain);
  };

  const updaterModulePath = require.resolve('../src/main/installer-update');
  const openclawModulePath = require.resolve('../src/main/openclaw');
  delete require.cache[updaterModulePath];
  delete require.cache[openclawModulePath];
  const updaterModule = require('../src/main/installer-update');
  updaterModule.initializeInstallerUpdater({
    log: () => {},
    onBeforeQuitForInstall: () => {
      state.prepareQuitCount += 1;
    }
  });

  return {
    updaterModule,
    state,
    advanceTime(ms) {
      now += ms;
    },
    restore() {
      Module._load = originalLoad;
      global.setTimeout = originalSetTimeout;
      Date.now = originalDateNow;
      process.resourcesPath = originalResourcesPath;
      delete require.cache[updaterModulePath];
      delete require.cache[openclawModulePath];
    }
  };
}

test('installer update does not redownload after user chooses restart later', async (t) => {
  const ctx = loadInstallerUpdateWithMocks({ dialogResponses: [1, 0] });
  t.after(() => ctx.restore());

  const settings = { installerUpdateUrl: 'https://example.com/updates/' };

  const first = await ctx.updaterModule.downloadAndOpenInstallerUpdate(settings);
  const second = await ctx.updaterModule.downloadAndOpenInstallerUpdate(settings);

  assert.equal(first.ok, true);
  assert.equal(first.restartNow, false);
  assert.equal(second.ok, true);
  assert.equal(second.restartNow, true);
  assert.equal(ctx.state.downloadCount, 1);
  assert.equal(ctx.state.quitAndInstallCount, 1);
  assert.deepEqual(ctx.state.quitAndInstallArgs, [[true, true]]);
  assert.equal(ctx.state.prepareQuitCount, 1);
});

test('installer update keeps downloaded state after same-version recheck', async (t) => {
  const ctx = loadInstallerUpdateWithMocks({ dialogResponses: [1, 0] });
  t.after(() => ctx.restore());

  const settings = { installerUpdateUrl: 'https://example.com/updates/' };

  const first = await ctx.updaterModule.downloadAndOpenInstallerUpdate(settings);
  assert.equal(first.ok, true);
  assert.equal(first.restartNow, false);

  ctx.advanceTime(61_000);
  const status = await ctx.updaterModule.getInstallerUpdateStatus(settings, '0.1.2');
  assert.equal(status.hasUpdate, true);
  assert.equal(status.latestVersion, '0.1.3');

  const second = await ctx.updaterModule.downloadAndOpenInstallerUpdate(settings);
  assert.equal(second.ok, true);
  assert.equal(second.restartNow, true);
  assert.equal(ctx.state.downloadCount, 1);
  assert.equal(ctx.state.quitAndInstallCount, 1);
  assert.deepEqual(ctx.state.quitAndInstallArgs, [[true, true]]);
  assert.equal(ctx.state.prepareQuitCount, 1);
});
