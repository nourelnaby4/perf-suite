import { check } from 'k6';

function getNestedValue(obj, path) {
  return path.split('.').reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

export function validateResponse(res, config, extraChecks = {}) {
  const assertions = {
    [`status is ${config.expectedStatus}`]: (r) => r.status === config.expectedStatus,
  };

  if (config.expectedBodyContains) {
    assertions[`body contains "${config.expectedBodyContains}"`] = (r) =>
      typeof r.body === 'string' && r.body.includes(config.expectedBodyContains);
  }

  if (config.expectedJsonField) {
    assertions[`json has "${config.expectedJsonField}"`] = (r) => {
      try {
        return getNestedValue(r.json(), config.expectedJsonField) !== undefined;
      } catch (_) {
        return false;
      }
    };
  }

  return check(res, { ...assertions, ...extraChecks });
}

export function buildThresholds(config) {
  const { p95Ms, p99Ms, errorRate, minRps } = config.thresholds;
  const thresholds = {
    http_req_duration: [`p(95)<${p95Ms}`, `p(99)<${p99Ms}`],
    http_req_failed: [`rate<${errorRate}`],
    checks: [`rate>${Math.max(0, 1 - errorRate)}`],
  };

  if (minRps > 0) {
    thresholds.http_reqs = [`rate>=${minRps}`];
  }

  return thresholds;
}

function formatMetricSummary(data, config) {
  const dur = (data.metrics.http_req_duration && data.metrics.http_req_duration.values) || {};
  const reqs = (data.metrics.http_reqs && data.metrics.http_reqs.values) || {};
  const failed = (data.metrics.http_req_failed && data.metrics.http_req_failed.values) || {};
  const checks = (data.metrics.checks && data.metrics.checks.values) || {};

  const lines = [
    '============================================================',
    `Project : ${config.projectName}`,
    `Target  : ${config.method} ${config.baseUrl}${config.endpoint}`,
    '------------------------------------------------------------',
    `Requests      : ${reqs.count || 0} (${(reqs.rate || 0).toFixed(2)} req/s)`,
    `Error Rate    : ${((failed.rate || 0) * 100).toFixed(2)}%`,
    `Checks Passed : ${((checks.rate || 0) * 100).toFixed(2)}%`,
    `Latency avg   : ${(dur.avg || 0).toFixed(2)} ms`,
    `Latency p95   : ${(dur['p(95)'] || 0).toFixed(2)} ms (threshold < ${config.thresholds.p95Ms} ms)`,
    `Latency p99   : ${(dur['p(99)'] || 0).toFixed(2)} ms (threshold < ${config.thresholds.p99Ms} ms)`,
    `Latency max   : ${(dur.max || 0).toFixed(2)} ms`,
    '============================================================',
  ];

  return `${lines.join('\n')}\n`;
}

export function createSummaryHandler(config) {
  return function handleSummary(data) {
    const text = formatMetricSummary(data, config);
    const outputs = { stdout: text };

    if (config.summaryDir) {
      outputs[`${config.summaryDir}/summary.txt`] = text;
      outputs[`${config.summaryDir}/summary.json`] = JSON.stringify(data, null, 2);
    }

    return outputs;
  };
}
