const SUPPORTED_PLUGIN_API_VERSION = '1';

function ensureString(value, name) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Invalid plugin ${name}`);
  }
  return value.trim();
}

function ensureLooseString(value, name) {
  if (typeof value !== 'string') {
    throw new Error(`Invalid plugin ${name}`);
  }
  return value;
}

function ensureStringArray(value, name) {
  if (!Array.isArray(value)) {
    throw new Error(`Invalid plugin ${name}`);
  }
  return value.map((item) => ensureString(item, `${name} item`));
}

function validateField(field, pluginId) {
  if (!field || typeof field !== 'object') {
    throw new Error(`Invalid plugin field in ${pluginId}`);
  }

  const name = ensureString(field.name, 'field.name');
  const type = ensureString(field.type, 'field.type');
  const label = ensureString(field.label, 'field.label');

  const allowedTypes = new Set(['text', 'password', 'select', 'checkbox']);
  if (!allowedTypes.has(type)) {
    throw new Error(`Unsupported field type "${type}" in ${pluginId}`);
  }

  let options = [];
  if (type === 'select') {
    if (!Array.isArray(field.options) || field.options.length === 0) {
      throw new Error(`Select field "${name}" in ${pluginId} must define options`);
    }
    options = field.options.map((option) => {
      if (!option || typeof option !== 'object') {
        throw new Error(`Invalid select option in ${pluginId}`);
      }
      return {
        label: ensureString(option.label, 'option.label'),
        value: ensureLooseString(option.value, 'option.value')
      };
    });
  }

  const normalized = {
    name,
    type,
    label,
    placeholder: typeof field.placeholder === 'string' ? field.placeholder : '',
    description: typeof field.description === 'string' ? field.description : '',
    required: Boolean(field.required),
    defaultValue: field.defaultValue,
    options
  };

  if (field.showWhen && typeof field.showWhen === 'object') {
    normalized.showWhen = {};
    if (typeof field.showWhen.field === 'string') {
      normalized.showWhen.field = field.showWhen.field.trim();
    }
    if (typeof field.showWhen.equals === 'string') {
      normalized.showWhen.equals = field.showWhen.equals;
    }
    if (Array.isArray(field.showWhen.oneOf)) {
      normalized.showWhen.oneOf = field.showWhen.oneOf.map((item) => String(item));
    }
  }

  return normalized;
}

function validatePanelSchema(schema, pluginId) {
  if (!schema || typeof schema !== 'object') {
    throw new Error(`Invalid panel schema for ${pluginId}`);
  }

  if (!Array.isArray(schema.fields)) {
    throw new Error(`Panel schema for ${pluginId} must define fields`);
  }

  return {
    fields: schema.fields.map((field) => validateField(field, pluginId))
  };
}

function validatePanel(panel, pluginId) {
  if (!panel || typeof panel !== 'object') {
    throw new Error(`Invalid panel contribution in ${pluginId}`);
  }

  return {
    id: ensureString(panel.id, 'panel.id'),
    title: ensureString(panel.title, 'panel.title'),
    slot: ensureString(panel.slot, 'panel.slot'),
    action: ensureString(panel.action, 'panel.action'),
    submitLabel: typeof panel.submitLabel === 'string' ? panel.submitLabel.trim() : '执行',
    note: typeof panel.note === 'string' ? panel.note.trim() : '',
    schema: typeof panel.schema === 'string' ? panel.schema.trim() : '',
    preloadAction: typeof panel.preloadAction === 'string' ? panel.preloadAction.trim() : ''
  };
}

function validateDiagnostic(diagnostic, pluginId) {
  if (!diagnostic || typeof diagnostic !== 'object') {
    throw new Error(`Invalid diagnostic contribution in ${pluginId}`);
  }

  return {
    id: ensureString(diagnostic.id, 'diagnostic.id'),
    title: ensureString(diagnostic.title, 'diagnostic.title')
  };
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('Invalid plugin manifest');
  }

  const id = ensureString(manifest.id, 'id');
  const apiVersion = ensureString(manifest.apiVersion, 'apiVersion');
  if (apiVersion !== SUPPORTED_PLUGIN_API_VERSION) {
    throw new Error(`Unsupported plugin apiVersion for ${id}`);
  }

  const contributes = manifest.contributes && typeof manifest.contributes === 'object'
    ? manifest.contributes
    : {};

  return {
    id,
    name: ensureString(manifest.name, 'name'),
    version: ensureString(manifest.version, 'version'),
    apiVersion,
    capabilities: ensureStringArray(manifest.capabilities || [], 'capabilities'),
    permissions: ensureStringArray(manifest.permissions || [], 'permissions'),
    minInstallerVersion: typeof manifest.minInstallerVersion === 'string'
      ? manifest.minInstallerVersion.trim()
      : '',
    entry: {
      main: manifest.entry && typeof manifest.entry.main === 'string' ? manifest.entry.main.trim() : '',
      renderer: manifest.entry && typeof manifest.entry.renderer === 'string' ? manifest.entry.renderer.trim() : ''
    },
    update: {
      packageUrl: manifest.update && typeof manifest.update.packageUrl === 'string'
        ? manifest.update.packageUrl.trim()
        : '',
      sha256: manifest.update && typeof manifest.update.sha256 === 'string'
        ? manifest.update.sha256.trim().toLowerCase()
        : ''
    },
    contributes: {
      panels: Array.isArray(contributes.panels)
        ? contributes.panels.map((panel) => validatePanel(panel, id))
        : [],
      diagnostics: Array.isArray(contributes.diagnostics)
        ? contributes.diagnostics.map((diagnostic) => validateDiagnostic(diagnostic, id))
        : []
    }
  };
}

module.exports = {
  SUPPORTED_PLUGIN_API_VERSION,
  validateManifest,
  validatePanelSchema
};
