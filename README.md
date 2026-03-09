# OpenClaw Installer Skeleton

## 内置 Node 资源放置
将 Node 二进制放到以下位置（与仓库根目录同级的 `resources/` 下）：

- `resources/node/darwin-arm64/node`
- `resources/node/darwin-x64/node`
- `resources/node/win32-x64/node.exe`

> macOS 需要可执行权限：`chmod +x resources/node/darwin-*/node`

## 资源检查

- 仅检查当前平台：
  - `node scripts/check-resources.js`
- 检查全部平台：
  - `CHECK_ALL=1 node scripts/check-resources.js`

## 自动下载内置 Node（mac + windows）

脚本会下载并填充以下目录：

- `resources/node/darwin-arm64/node`
- `resources/node/darwin-x64/node`
- `resources/node/win32-x64/node.exe`

使用方式（请指定版本）：

- `NODE_VERSION=22.22.0 npm run fetch:node`
- 或 `npm run fetch:node -- --version 22.22.0`

## 自动下载 openclaw 到用户电脑

安装器会在首次运行时把 openclaw 下载到用户目录：  
`~/Library/Application Support/<App>/openclaw/cli`（macOS）  
`%APPDATA%\\<App>\\openclaw\\cli`（Windows）

默认从 npm registry 获取（包名 `openclaw`，优先 `latest`）。你也可以通过环境变量或配置文件指定下载地址：

环境变量优先级最高：
- `OPENCLAW_TARBALL_URL` 或 `OPENCLAW_DOWNLOAD_URL`
- `OPENCLAW_VERSION`（可选）
- `OPENCLAW_PACKAGE_NAME`（默认 `openclaw`）

也可在 `resources/openclaw-download.json` 写入：
```json
{
  "tarballUrl": "https://example.com/openclaw-1.2.3.tgz",
  "version": "1.2.3",
  "packageName": "openclaw"
}
```

## 开发运行

1) `npm install`
2) `npm run dev`

## macOS 正式签名与公证

项目已支持基于 Apple Developer 证书和 App Store Connect API Key 的正式签名与 notarization。

所需环境变量：

- `ENABLE_MAC_SIGNING=1`
- `APPLE_API_KEY=/absolute/path/AuthKey_XXXXXXXXXX.p8`
- `APPLE_API_KEY_ID=XXXXXXXXXX`
- `APPLE_API_ISSUER=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`

可参考：

- `.env.mac-signing.example`

正式打包命令：

- `npm run dist:mac:signed`

说明：

- 默认 `npm run dist:mac` 使用 ad-hoc 签名，适合本地测试
- `npm run dist:mac:signed` 会先检查 `Developer ID Application` 证书与 API Key，再执行正式签名和 notarization

## 安装器自更新

安装器自更新已切换为 `electron-updater`（generic provider）。地址来源优先级：

- 设置页中的“安装器更新地址”
- 环境变量 `INSTALLER_UPDATE_URL`
- `resources/installer-update.json` 中的 `providerUrl`（兼容旧键 `manifestUrl`）

`resources/installer-update.json` 示例：

```json
{
  "providerUrl": "https://example.com/updates/"
}
```

地址支持域名或目录，程序会自动归一化为 provider 基础地址（例如 `https://example.com` -> `https://example.com/`）。

服务器目录需要提供 `electron-updater` 产物：

- macOS: `latest-mac.yml` + 对应 `dmg/zip`（含 blockmap）
- Windows: `latest.yml` + 对应 `exe/nsis`（含 blockmap）

当检测到新版本时，界面会提示“更新安装器”；点击后会下载更新并提示是否立即重启安装。

## 插件化架构

项目现在采用“稳定宿主 + 内置插件”的结构：

- 宿主负责安装、启动、修复、卸载、自更新和安全 IPC
- 业务扩展通过 `plugins/bundled/` 下的插件接入

当前内置插件：

- `plugins/bundled/feishu`
- `plugins/bundled/ai-providers`
- `plugins/bundled/telegram`
- `plugins/bundled/discord`
- `plugins/bundled/dingtalk`

架构设计见：

- `docs/plugin-architecture.md`

## 插件远程注册表与更新

可以通过以下方式配置插件注册表：

- 配置页里的“插件注册表 URL”
- 环境变量 `PLUGIN_REGISTRY_URL`
- 未配置时回退到 `resources/plugin-registry.json`

注册表格式：

```json
{
  "plugins": [
    {
      "id": "com.example.demo-plugin",
      "manifestUrl": "https://example.com/plugins/demo/plugin.json"
    }
  ]
}
```

远程 `plugin.json` 需包含更新信息：

```json
{
  "id": "com.example.demo-plugin",
  "name": "Demo Plugin",
  "version": "1.2.0",
  "apiVersion": "1",
  "capabilities": ["ui.panel", "action.run"],
  "permissions": ["openclaw.config.write"],
  "entry": { "main": "main.js" },
  "update": {
    "packageUrl": "https://example.com/plugins/demo/demo-plugin-1.2.0.tgz",
    "sha256": "可选，建议提供"
  },
  "contributes": { "panels": [] }
}
```

插件包要求：

- `.tgz` 格式
- 解压后根目录包含 `plugin.json`
- 推荐打包时以单一顶层目录归档（安装器会按 `strip=1` 解压）

## 发布前检查（建议）

发布前至少执行一次：

- `npm run release:check`
- `npm run dist:dir`

Windows 安装包（NSIS）需在 Windows 主机执行：

- `npm run dist:win:installer`
