const fs = require('fs');
const path = require('path');

function getPluginStatePath(baseDir) {
  return path.join(baseDir, 'plugin-state.json');
}

function loadPluginState(baseDir) {
  const statePath = getPluginStatePath(baseDir);
  try {
    const raw = fs.readFileSync(statePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function savePluginState(baseDir, state) {
  fs.mkdirSync(baseDir, { recursive: true });
  fs.writeFileSync(getPluginStatePath(baseDir), JSON.stringify(state || {}, null, 2));
}

function getPluginRecord(state, pluginId) {
  const source = state && typeof state === 'object' ? state : {};
  const current = source[pluginId];
  return current && typeof current === 'object' ? current : {};
}

module.exports = {
  loadPluginState,
  savePluginState,
  getPluginRecord
};
