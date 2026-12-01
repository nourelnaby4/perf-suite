import http from 'k6/http';
import { buildAuthHeaders } from './auth.js';

export function buildUrl(baseUrl, endpoint, queryParams = null) {
  const path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  let url = `${baseUrl}${path}`;

  if (queryParams && Object.keys(queryParams).length > 0) {
    const qs = Object.entries(queryParams)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&');
    url += (url.includes('?') ? '&' : '?') + qs;
  }
  return url;
}

export function sendRequest(config, options = {}) {
  const method = (options.method || config.method || 'GET').toUpperCase();
  const endpoint = options.endpoint || config.endpoint;
  const url = options.url || buildUrl(config.baseUrl, endpoint, options.query);
  const bodyObj = options.body !== undefined ? options.body : config.body;

  const headers = {
    Accept: 'application/json',
    ...config.headers,
    ...buildAuthHeaders(config, options.token),
    ...(options.headers || {}),
  };

  let payload = null;
  if (bodyObj !== null && bodyObj !== undefined && method !== 'GET' && method !== 'HEAD') {
    if (typeof bodyObj === 'string') {
      payload = bodyObj;
    } else {
      payload = JSON.stringify(bodyObj);
      if (!headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json';
      }
    }
  }

  return http.request(method, url, payload, {
    headers,
    timeout: options.timeout || config.timeout,
    tags: {
      name: options.tagName || `${method} ${endpoint}`,
      ...(options.tags || {}),
    },
  });
}
