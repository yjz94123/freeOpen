const test = require('node:test');
const assert = require('node:assert/strict');

const { getProxyUrl, getRequestOptions } = require('../src/main/network-proxy');

function withProxyEnv(overrides, fn) {
  const keys = [
    'HTTP_PROXY',
    'http_proxy',
    'HTTPS_PROXY',
    'https_proxy',
    'NO_PROXY',
    'no_proxy'
  ];
  const snapshot = {};
  for (const key of keys) {
    snapshot[key] = process.env[key];
    if (Object.prototype.hasOwnProperty.call(overrides, key)) {
      const value = overrides[key];
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }

  try {
    fn();
  } finally {
    for (const key of keys) {
      const value = snapshot[key];
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('network proxy prefers settings over env', () => {
  withProxyEnv({ HTTPS_PROXY: 'http://env-proxy:8080' }, () => {
    const proxy = getProxyUrl('https://example.com/api', { httpsProxy: 'http://setting-proxy:7890' });
    assert.equal(proxy, 'http://setting-proxy:7890');
  });
});

test('network proxy falls back to env when settings are empty', () => {
  withProxyEnv({ HTTPS_PROXY: 'http://env-proxy:8080', NO_PROXY: null }, () => {
    const proxy = getProxyUrl('https://example.com/api', {});
    assert.equal(proxy, 'http://env-proxy:8080');
  });
});

test('network proxy respects NO_PROXY when using env fallback', () => {
  withProxyEnv({
    HTTPS_PROXY: 'http://env-proxy:8080',
    NO_PROXY: 'example.com'
  }, () => {
    const proxy = getProxyUrl('https://example.com/api', null);
    assert.equal(proxy, '');
  });
});

test('request options include proxy agent when proxy is configured', () => {
  const options = getRequestOptions('https://example.com', {
    httpsProxy: 'http://setting-proxy:7890'
  });
  assert.equal(Boolean(options.agent), true);
});
