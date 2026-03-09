# OpenClaw Installer Plugin Architecture

## Goal

This installer should stay small, stable, and security-focused.
Frequently changing capabilities should move out of the core app and into plugins.

Core app responsibilities:

- Installer self update
- Bundled Node runtime management
- OpenClaw download, install, repair, uninstall orchestration
- Secure IPC boundary
- Plugin discovery, validation, loading, and isolation

Plugin responsibilities:

- Provider-specific configuration forms
- Config templates and guided setup flows
- Extra diagnostics checks
- Post-install tasks that only use approved host APIs
- UI sections that render inside predefined extension points

## Non-goals

- Plugins do not patch Electron main process internals at runtime
- Plugins do not replace preload security boundaries
- Plugins do not modify installer self-update logic
- Plugins do not ship arbitrary native binaries in v1
- Plugins do not get unrestricted filesystem or network access in v1

## Why this fits the current project

Current volatile areas in this repo:

- Feishu configuration flow in [renderer.js](/Users/zhuyingjie/code/freeOpen/src/renderer/renderer.js)
- AI provider configuration flow in [renderer.js](/Users/zhuyingjie/code/freeOpen/src/renderer/renderer.js)
- Diagnostic checks in [main.js](/Users/zhuyingjie/code/freeOpen/src/main/main.js)
- OpenClaw config write actions in [main.js](/Users/zhuyingjie/code/freeOpen/src/main/main.js)

These are strong plugin candidates because they are business-specific, likely to expand, and already follow structured inputs.

## Architecture Overview

### Layers

1. Host Core

- Electron main process
- Preload bridge
- Static shell UI
- Plugin manager
- Trusted host services

2. Plugin Runtime

- Loads plugin manifests
- Validates permissions
- Exposes a restricted host API
- Registers plugin contributions

3. Plugin Contributions

- UI panels
- Config presets
- Diagnostics
- Actions
- Optional update metadata for the plugin itself

### High-level flow

1. Host starts
2. Plugin manager scans local plugin directories
3. Each plugin manifest is validated
4. Allowed contributions are registered
5. Renderer requests the merged plugin contribution model
6. UI renders extension slots based on registered contributions
7. User triggers plugin action
8. Host executes action through whitelisted APIs

## Proposed Directory Layout

```text
src/
  main/
    plugin-manager.js
    plugin-registry.js
    plugin-host-api.js
    plugin-validator.js
    plugin-store.js
    plugin-actions.js
  preload/
    preload.js
  renderer/
    plugin-renderer.js
    plugin-components.js
plugins/
  bundled/
    feishu/
      plugin.json
      renderer.js
      schema.json
    ai-providers/
      plugin.json
      renderer.js
      schema.json
  installed/
    ...
resources/
  plugin-registry.json
docs/
  plugin-architecture.md
```

## Plugin Types

### 1. UI Form Plugin

Used for provider setup such as Feishu or AI keys.

Contributions:

- New config tab panel
- Form schema
- Form submit handler name
- Validation rules

### 2. Config Preset Plugin

Used for one-click config bundles.

Contributions:

- Named presets
- Key-value mappings
- Optional prerequisite checks

### 3. Diagnostic Plugin

Used to extend "系统诊断".

Contributions:

- Check ID
- Label
- Host API call sequence
- Success and failure messages

### 4. Action Plugin

Used for safe post-install flows.

Examples:

- Bootstrap a channel
- Run OpenClaw config set commands
- Verify gateway reachability

## Manifest Design

Each plugin ships a `plugin.json`.

Example:

```json
{
  "id": "com.openclaw.feishu",
  "name": "Feishu Setup",
  "version": "1.0.0",
  "apiVersion": "1",
  "entry": {
    "renderer": "renderer.js"
  },
  "capabilities": [
    "ui.panel",
    "config.apply",
    "diagnose.check"
  ],
  "permissions": [
    "openclaw.config.write"
  ],
  "contributes": {
    "panels": [
      {
        "id": "feishu",
        "title": "飞书配置",
        "slot": "config"
      }
    ],
    "diagnostics": [
      {
        "id": "feishu-config",
        "title": "飞书配置完整性检查"
      }
    ]
  }
}
```

Required fields:

- `id`
- `name`
- `version`
- `apiVersion`
- `capabilities`
- `permissions`
- `contributes`

Optional fields:

- `entry.renderer`
- `minInstallerVersion`
- `update`
- `schema`

## Extension Points

The renderer should expose stable slots instead of hardcoding every provider section.

### Current hardcoded sections to migrate

- Feishu config panel
- AI key config panel
- Config preset area
- Extra diagnose result groups

### Proposed slots

- `header.notice`
- `actions.secondary`
- `config.panel`
- `config.preset`
- `logs.tools`
- `diagnostics.extra`

## Host API Contract

Plugins do not get direct Node or Electron access.
They call host APIs through preload.

### Renderer-side plugin API

```js
window.pluginHost = {
  listPanels(),
  runPluginAction(pluginId, actionId, payload),
  applyConfig(items),
  getSettings(),
  saveSettings(next),
  runDiagnosticPlugin(pluginId, checkId),
  getOpenClawStatus()
};
```

### Main-side trusted actions

The main process should provide a narrow command set:

- `config.apply`
- `settings.read`
- `settings.write`
- `status.read`
- `diagnose.run`
- `log.write`

Anything outside these contracts is denied.

## Security Model

### Trust levels

v1 should support only trusted plugins:

- Bundled plugins from `plugins/bundled`
- Installed signed plugins from `plugins/installed`

### Hard rules

- No `require('electron')` inside plugin renderer bundle
- No direct filesystem writes from plugin code
- No arbitrary shell execution from plugins
- No unrestricted network from plugins
- No dynamic preload injection per plugin

### Permission gating

Each plugin declares permissions.
Host validates permission use before each action.

Example permissions:

- `openclaw.config.write`
- `openclaw.config.read`
- `diagnostics.run`
- `ui.panel.render`

## Storage Model

### Plugin installation paths

- Bundled: `plugins/bundled/<plugin-id>`
- User-installed: `<userData>/plugins/<plugin-id>`

### Plugin state

Per-plugin state file:

- `<userData>/plugin-state/<plugin-id>.json`

Store:

- enabled or disabled
- installed version
- plugin-specific UI state
- last update check time

## Plugin Update Model

Plugin updates are different from installer updates.

### Installer update

- Updates Electron shell
- Updates main process code
- Updates preload layer
- Must stay in host core

### Plugin update

- Updates business logic or provider integrations
- Can use manifest-driven download
- Can be faster and more frequent

### Plugin registry format

`resources/plugin-registry.json`

```json
{
  "plugins": [
    {
      "id": "com.openclaw.feishu",
      "version": "1.0.0",
      "manifestUrl": "https://example.com/plugins/feishu/plugin.json"
    }
  ]
}
```

## Plugin Lifecycle

1. Discover
2. Validate manifest
3. Check compatibility
4. Register contributions
5. Render extension points
6. Handle action requests
7. Persist plugin state
8. Disable or remove on validation failure

## Migration Plan For This Repo

### Phase 1

Create plugin infrastructure without changing behavior.

Work items:

- Add plugin manager in main process
- Add `pluginHost` preload API
- Add renderer extension slots
- Add support for bundled plugins only

### Phase 2

Move current hardcoded providers into bundled plugins.

First migrations:

- Feishu panel from [renderer.js](/Users/zhuyingjie/code/freeOpen/src/renderer/renderer.js)
- AI provider panel from [renderer.js](/Users/zhuyingjie/code/freeOpen/src/renderer/renderer.js)
- Extra diagnostics from [main.js](/Users/zhuyingjie/code/freeOpen/src/main/main.js)

### Phase 3

Add plugin installation and update support.

Work items:

- Signed plugin manifest support
- Plugin registry sync
- Enable or disable UI
- Plugin update checks

### Phase 4

Add schema-driven rendering.

Work items:

- JSON schema forms
- Declarative validation
- Declarative config mappings
- Minimal custom renderer hooks

## Concrete Mapping From Current Features

### Feishu plugin

Moves out:

- Form inputs
- Validation rules
- Config key mapping

Keeps in host:

- `config.apply`
- masking and logging rules
- secure persistence

### AI providers plugin

Moves out:

- Provider selector
- field presets
- key mapping

Keeps in host:

- sensitive key redaction
- config writes

### Diagnostics plugins

Moves out:

- optional checks
- provider-specific guidance

Keeps in host:

- network probe
- bundled node checks
- core installation status checks

## Recommended First Interfaces

### Plugin discovery result

```js
{
  id: "com.openclaw.feishu",
  version: "1.0.0",
  enabled: true,
  panels: [{ id: "feishu", title: "飞书配置", slot: "config" }],
  diagnostics: [{ id: "feishu-config", title: "飞书配置完整性检查" }]
}
```

### Plugin action request

```js
{
  pluginId: "com.openclaw.feishu",
  actionId: "apply",
  payload: {
    account: "main",
    appId: "cli_xxx"
  }
}
```

### Plugin action response

```js
{
  ok: true,
  logs: ["飞书配置已应用。"]
}
```

## Recommended Implementation Order

1. Build plugin manifest validator
2. Build main-process registry and discovery
3. Add preload `pluginHost`
4. Add renderer extension slots
5. Convert Feishu panel into first bundled plugin
6. Convert AI provider panel into second bundled plugin
7. Add plugin registry and update flow

## Tradeoffs

Benefits:

- Faster business iteration
- Smaller installer releases
- Clearer ownership boundaries
- Easier provider-specific maintenance

Costs:

- More moving parts
- Need strict plugin validation
- Need extension point discipline
- More testing layers

## Recommendation

For this project, the best design is:

- Keep installer self-update in host core
- Pluginize Feishu, AI provider setup, config presets, and optional diagnostics
- Use bundled plugins first
- Add remote plugin updates only after local plugin runtime is stable

That gives you faster iteration where it matters, without weakening the installer shell.
