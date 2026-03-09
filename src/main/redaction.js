function isSensitiveKey(key) {
  return /api[-_]?key|secret|token|password/i.test(String(key || ''));
}

function maskValue(value) {
  const raw = String(value || '');
  if (raw.length <= 4) return '****';
  return `${raw.slice(0, 2)}****${raw.slice(-2)}`;
}

module.exports = {
  isSensitiveKey,
  maskValue
};
