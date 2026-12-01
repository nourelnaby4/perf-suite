import http from 'k6/http';

function getNestedValue(obj, path) {
  return path.split('.').reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

export function authenticate(config) {
  const { auth, baseUrl, timeout } = config;

  if (auth.token) {
    return auth.token;
  }

  if (!auth.url) {
    return null;
  }

  const fullUrl = auth.url.startsWith('http://') || auth.url.startsWith('https://')
    ? auth.url
    : `${baseUrl}${auth.url.startsWith('/') ? auth.url : `/${auth.url}`}`;

  const payload = auth.payload ? JSON.stringify(auth.payload) : null;
  const res = http.request(auth.method, fullUrl, payload, {
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    timeout,
    tags: { name: 'auth_login' },
  });

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Authentication failed (${res.status}): ${res.body}`);
  }

  const parsed = res.json();
  const token = getNestedValue(parsed, auth.tokenField);
  if (!token) {
    throw new Error(`Token field "${auth.tokenField}" not found in auth response.`);
  }

  return String(token);
}

export function buildAuthHeaders(config, token) {
  if (!token) return {};
  const value = config.auth.prefix ? `${config.auth.prefix} ${token}` : token;
  return { [config.auth.header]: value };
}
