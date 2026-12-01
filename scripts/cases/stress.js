import { sleep } from 'k6';
import { loadConfig, envStr, parseStages } from '../lib/config.js';
import { authenticate } from '../lib/auth.js';
import { sendRequest } from '../lib/http.js';
import { loadJsonFile, loadSharedData, pickRandom } from '../lib/data.js';
import { validateResponse, buildThresholds, createSummaryHandler } from '../lib/checks.js';

const config = loadConfig();
const staticPayload = loadJsonFile(config.payloadFile);
const dataItems = loadSharedData('stressData', config.dataFile);

export const options = {
  stages: parseStages(
    envStr('STRESS_STAGES', ''),
    '1m:20,2m:50,2m:100,2m:150,2m:200,1m:0'
  ),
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
