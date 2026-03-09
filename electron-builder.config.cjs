const fs = require('fs');
const path = require('path');

const buildResourcesDir = path.join(__dirname, '.packaging', 'build-resources');
const macIcon = path.join(buildResourcesDir, 'icon.icns');
const macIconPng = path.join(buildResourcesDir, 'icon.png');
const winIcon = path.join(buildResourcesDir, 'icon.ico');
const enableMacSigning = process.env.ENABLE_MAC_SIGNING === '1';
const enableMacNotarize = enableMacSigning && process.env.SKIP_NOTARIZE !== '1';
// 多证书环境下可通过 MAC_SIGNING_IDENTITY 显式指定，如：
// "Developer ID Application: Your Company (TEAMID)"
const macSigningIdentity = process.env.MAC_SIGNING_IDENTITY || undefined;
const isWindowsHost = process.platform === 'win32' || process.env.FORCE_WIN_NSIS === '1';
const entitlementsPath = path.join(__dirname, 'packaging', 'entitlements.mac.plist');
const entitlementsInheritPath = path.join(__dirname, 'packaging', 'entitlements.mac.inherit.plist');
const publishUrl = process.env.INSTALLER_UPDATE_URL || 'https://down.aitradehk.com/';

const config = {
  appId: 'com.farmmaster.FarmMaster',
  productName: 'openInstall',
  directories: {
    output: 'dist',
    buildResources: buildResourcesDir
  },
  asar: true,
  npmRebuild: false,
  artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
  files: [
    'src/**/*',
    'build/renderer/**/*',
    'package.json'
  ],
  extraResources: [
    {
      from: '.packaging/resources',
      to: '.',
      filter: ['**/*']
    },
    {
      from: '.packaging/plugins',
      to: 'plugins',
      filter: ['**/*']
    }
  ],
  mac: {
    category: 'public.app-category.utilities',
    target: ['dmg', 'zip'],
    identity: enableMacSigning ? macSigningIdentity : '-',
    // hardenedRuntime requires consistent Team IDs across all helpers and frameworks.
    // For unsigned (ad-hoc) builds on macOS 15+, the Electron Framework retains its
    // original Team ID while helpers get none, causing a fatal Team ID mismatch at launch.
    hardenedRuntime: enableMacSigning,
    gatekeeperAssess: false,
    notarize: enableMacNotarize,
    entitlements: enableMacSigning ? entitlementsPath : undefined,
    entitlementsInherit: enableMacSigning ? entitlementsInheritPath : undefined,
    // Skip signing non-Mach-O files in bundled cmake resources (e.g. .in, .cmake text files)
    signIgnore: ['cmake/']
  },
  win: {
    target: isWindowsHost ? ['nsis', 'zip'] : ['zip']
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true
  },
  publish: [
    {
      provider: 'generic',
      url: publishUrl
    }
  ]
};

if (fs.existsSync(macIcon)) {
  config.mac.icon = macIcon;
} else if (fs.existsSync(macIconPng)) {
  config.mac.icon = macIconPng;
}
if (fs.existsSync(winIcon)) {
  config.win.icon = winIcon;
}
module.exports = config;
