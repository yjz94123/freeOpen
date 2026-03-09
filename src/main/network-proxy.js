const { HttpProxyAgent } = require('http-proxy-agent');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { getProxyForUrl } = require('proxy-from-env');

const agentCache = new Map();

function normalizeString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeProxyUrl(value) {
  const text = normalizeString(value);
  if (!text) return '';
  if (/^[a-z]+:\/\//i.test(text)) return text;
  return `http://${text}`;
}

function getProxyFromSettings(url, settings) {
  let protocol = '';
  try {
    protocol = new URL(url).protocol;
  } catch {
    return '';
  }

  const httpProxy = normalizeProxyUrl(settings && settings.httpProxy);
  const httpsProxy = normalizeProxyUrl(settings && settings.httpsProxy);
  if (protocol === 'https:') return httpsProxy || httpProxy;
  if (protocol === 'http:') return httpProxy || httpsProxy;
  return '';
}

function getProxyUrl(url, settings) {
  const fromSettings = getProxyFromSettings(url, settings);
  if (fromSettings) return fromSettings;
  return normalizeProxyUrl(getProxyForUrl(url));
}

function buildProxyAgent(url, settings) {
  const proxyUrl = getProxyUrl(url, settings);
  if (!proxyUrl) return null;

  let protocol = '';
  try {
    protocol = new URL(url).protocol;
  } catch {
    return null;
  }
  if (protocol !== 'http:' && protocol !== 'https:') return null;

  const cacheKey = `${protocol}|${proxyUrl}`;
  if (agentCache.has(cacheKey)) return agentCache.get(cacheKey);

  const agent = protocol === 'http:'
    ? new HttpProxyAgent(proxyUrl)
    : new HttpsProxyAgent(proxyUrl);
  agentCache.set(cacheKey, agent);
  return agent;
}

function getRequestOptions(url, settings, options = {}) {
  const requestOptions = { ...options };
  const agent = buildProxyAgent(url, settings);
  if (agent) requestOptions.agent = agent;
  return requestOptions;
}

module.exports = {
  getRequestOptions,
  getProxyUrl
};
