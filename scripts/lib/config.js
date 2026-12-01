function stripQuotes(value) {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function envStr(key, fallback = '') {
  const raw = __ENV[key];
  if (raw === undefined || raw === null || raw === '') return fallback;
  return stripQuotes(raw);
}

export function envInt(key, fallback) {
  const raw = envStr(key, '');
  if (raw === '') return fallback;
  const parsed = parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid integer for env var ${key}: "${raw}"`);
  }
  return parsed;
}

export function envFloat(key, fallback) {
  const raw = envStr(key, '');
  if (raw === '') return fallback;
  const parsed = parseFloat(raw);
  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid float for env var ${key}: "${raw}"`);
  }
  return parsed;
}

export function envBool(key, fallback = false) {
  const raw = envStr(key, '').toLowerCase();
  if (raw === '') return fallback;
  return raw === 'true' || raw === '1' || raw === 'yes';
}

export function envJson(key, fallback = null) {
  const raw = envStr(key, '');
  if (raw === '') return fallback;
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON for env var ${key}: ${err.message}`);
  }
}

export function parseStages(raw, fallbackRaw) {
  const source = raw && raw.trim() !== '' ? raw : fallbackRaw;
  return source
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [duration, targetStr] = entry.split(':').map((s) => s.trim());
      const target = parseInt(targetStr, 10);
      if (!duration || Number.isNaN(target)) {
        throw new Error(`Invalid stage format "${entry}". Expected "duration:target", e.g. "1m:50".`);
      }
      return { duration, target };
    });
}

export function loadConfig() {
  const baseUrl = envStr('BASE_URL', '').replace(/\/+$/, '');
  const endpoint = envStr('ENDPOINT', '/');
  if (!baseUrl) {
    throw new Error('BASE_URL is required.');
  }

  return {
    projectName: envStr('PROJECT_NAME', 'unknown-project'),
    baseUrl,
    endpoint: endpoint.startsWith('/') ? endpoint : `/${endpoint}`,
    method: envStr('METHOD', 'GET').toUpperCase(),
    headers: envJson('REQUEST_HEADERS', {}),
    body: envJson('REQUEST_BODY', null),
    payloadFile: envStr('PAYLOAD_FILE', ''),
    dataFile: envStr('DATA_FILE', ''),
    expectedStatus: envInt('EXPECTED_STATUS', 200),
    expectedBodyContains: envStr('EXPECTED_BODY_CONTAINS', ''),
    expectedJsonField: envStr('EXPECTED_JSON_FIELD', ''),
    thinkTimeSec: envFloat('THINK_TIME_SEC', 1),
    timeout: envStr('REQUEST_TIMEOUT', '30s'),
    summaryDir: envStr('K6_SUMMARY_DIR', ''),
    auth: {
      token: envStr('AUTH_TOKEN', ''),
      url: envStr('AUTH_URL', ''),
      method: envStr('AUTH_METHOD', 'POST').toUpperCase(),
      payload: envJson('AUTH_PAYLOAD', null),
      tokenField: envStr('AUTH_TOKEN_FIELD', 'access_token'),
      header: envStr('AUTH_HEADER', 'Authorization'),
      prefix: envStr('AUTH_PREFIX', 'Bearer'),
    },
    thresholds: {
      p95Ms: envInt('THRESHOLD_P95_MS', 500),
      p99Ms: envInt('THRESHOLD_P99_MS', 1000),
      errorRate: envFloat('THRESHOLD_ERROR_RATE', 0.01),
      minRps: envFloat('THRESHOLD_MIN_RPS', 0),
    },
  };
}
