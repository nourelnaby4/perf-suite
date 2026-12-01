import { sleep } from 'k6';
import { loadConfig, envInt, envStr } from '../lib/config.js';
import { authenticate } from '../lib/auth.js';
import { sendRequest } from '../lib/http.js';
import { loadJsonFile, loadSharedData, pickRandom } from '../lib/data.js';
import { validateResponse, buildThresholds, createSummaryHandler } from '../lib/checks.js';

const config = loadConfig();
const staticPayload = loadJsonFile(config.payloadFile);
const dataItems = loadSharedData('smokeData', config.dataFile);

export const options = {
  vus: envInt('SMOKE_VUS', 2),
  duration: envStr('SMOKE_DURATION', '30s'),
  thresholds: buildThresholds(config),
};

export function setup() {
  return { token: authenticate(config) };
}

export default function (data) {
  const body = dataItems.length > 0 ? pickRandom(dataItems) : (staticPayload ?? config.body);
  const res = sendRequest(config, { token: data.token, body });
  validateResponse(res, config);

  if (config.thinkTimeSec > 0) {
    sleep(config.thinkTimeSec);
  }
}

export const handleSummary = createSummaryHandler(config);
