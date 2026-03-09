const fs = require('fs');
const path = require('path');
const { validateManifest, validatePanelSchema } = require('./plugin-validator');
const { loadPluginState, savePluginState, getPluginRecord } = require('./plugin-store');

class PluginManager {
  constructor(options = {}) {
    this.pluginDirs = Array.isArray(options.pluginDirs) ? options.pluginDirs : [];
    this.stateDir = options.stateDir || '';
    this.plugins = [];
    this.state = {};
  }

  refresh() {
    const state = this.stateDir ? loadPluginState(this.stateDir) : {};
    this.state = state;
    const discovered = [];

    for (const pluginDir of this.pluginDirs) {
      const descriptor = pluginDir && typeof pluginDir === 'object'
        ? pluginDir
        : { path: pluginDir, source: 'installed' };
      const root = String(descriptor.path || '').trim();
      const source = String(descriptor.source || 'installed').trim() || 'installed';
      if (!root || !fs.existsSync(root)) continue;

      const entries = fs.readdirSync(root, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const pluginRoot = path.join(root, entry.name);
        const manifestPath = path.join(pluginRoot, 'plugin.json');
        if (!fs.existsSync(manifestPath)) continue;

        try {
          const manifest = validateManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
          const pluginState = getPluginRecord(state, manifest.id);
          const enabled = typeof pluginState.enabled === 'boolean' ? pluginState.enabled : true;

          const panels = manifest.contributes.panels.map((panel) => {
            const schemaPath = panel.schema ? path.join(pluginRoot, panel.schema) : '';
            const schema = schemaPath
              ? validatePanelSchema(JSON.parse(fs.readFileSync(schemaPath, 'utf8')), manifest.id)
              : { fields: [] };

            return {
              ...panel,
              pluginId: manifest.id,
              pluginName: manifest.name,
              fields: schema.fields
            };
          });

          discovered.push({
            ...manifest,
            enabled,
            diagnostics: manifest.contributes.diagnostics || [],
            source,
            root: pluginRoot,
            manifestPath,
            mainEntryPath: manifest.entry.main ? path.join(pluginRoot, manifest.entry.main) : '',
            panels
          });
        } catch (err) {
          discovered.push({
            id: entry.name,
            name: entry.name,
            version: '0.0.0',
            apiVersion: '0',
            capabilities: [],
            permissions: [],
            enabled: false,
            panels: [],
            diagnostics: [],
            source,
            root: pluginRoot,
            manifestPath,
            loadError: err.message,
            mainEntryPath: ''
          });
        }
      }
    }

    this.plugins = discovered.sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'));
    return this.plugins;
  }

  getPlugins() {
    return this.plugins;
  }

  getPluginSummaries() {
    return this.plugins.map((plugin) => ({
      id: plugin.id,
      name: plugin.name,
      version: plugin.version,
      enabled: plugin.enabled,
      source: plugin.source,
      loadError: plugin.loadError || '',
      panels: plugin.panels.length,
      diagnostics: (plugin.diagnostics || []).length
    }));
  }

  getPanels(slot = 'config.panel') {
    return this.plugins
      .filter((plugin) => plugin.enabled && !plugin.loadError)
      .flatMap((plugin) => plugin.panels.filter((panel) => panel.slot === slot));
  }

  getDiagnostics() {
    return this.plugins
      .filter((plugin) => plugin.enabled && !plugin.loadError)
      .flatMap((plugin) => (plugin.diagnostics || []).map((diagnostic) => ({
        ...diagnostic,
        pluginId: plugin.id,
        pluginName: plugin.name
      })));
  }

  getPlugin(pluginId) {
    return this.plugins.find((plugin) => plugin.id === pluginId) || null;
  }

  getPluginState(pluginId) {
    return getPluginRecord(this.state, pluginId);
  }

  updatePluginState(pluginId, patch) {
    const current = this.getPluginState(pluginId);
    const next = {
      ...current,
      ...(patch && typeof patch === 'object' ? patch : {})
    };
    this.state = {
      ...this.state,
      [pluginId]: next
    };
    if (this.stateDir) savePluginState(this.stateDir, this.state);
    return next;
  }

  loadPluginModule(plugin) {
    if (!plugin || !plugin.mainEntryPath || !fs.existsSync(plugin.mainEntryPath)) {
      throw new Error(`插件 ${plugin && plugin.id ? plugin.id : 'unknown'} 缺少主入口。`);
    }

    delete require.cache[require.resolve(plugin.mainEntryPath)];
    return require(plugin.mainEntryPath);
  }

  async runAction(pluginId, actionId, payload, host) {
    const plugin = this.getPlugin(pluginId);
    if (!plugin || !plugin.enabled || plugin.loadError) {
      throw new Error('插件不可用。');
    }

    const mod = this.loadPluginModule(plugin);
    const actions = mod && mod.actions && typeof mod.actions === 'object' ? mod.actions : {};
    const handler = actions[actionId];

    if (typeof handler !== 'function') {
      throw new Error(`插件 ${pluginId} 不支持动作 ${actionId}。`);
    }

    return handler({
      payload: payload && typeof payload === 'object' ? payload : {},
      host,
      plugin
    });
  }

  async runDiagnostic(pluginId, checkId, host) {
    const plugin = this.getPlugin(pluginId);
    if (!plugin || !plugin.enabled || plugin.loadError) {
      throw new Error('插件不可用。');
    }

    const mod = this.loadPluginModule(plugin);
    const diagnostics = mod && mod.diagnostics && typeof mod.diagnostics === 'object' ? mod.diagnostics : {};
    const handler = diagnostics[checkId];

    if (typeof handler !== 'function') {
      throw new Error(`插件 ${pluginId} 不支持诊断 ${checkId}。`);
    }

    return handler({
      host,
      plugin
    });
  }
}

module.exports = {
  PluginManager
};
