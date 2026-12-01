import { sleep } from 'k6';
import { loadConfig, envInt, envStr, parseStages } from '../lib/config.js';
import { authenticate } from '../lib/auth.js';
import { sendRequest } from '../lib/http.js';
import { loadJsonFile, loadSharedData, pickRandom } from '../lib/data.js';
import { validateResponse, buildThresholds, createSummaryHandler } from '../lib/checks.js';

const config = loadConfig();
const staticPayload = loadJsonFile(config.payloadFile);
const dataItems = loadSharedData('loadData', config.dataFile);

const loadVus = envInt('LOAD_VUS', 20);
const defaultStages = `${envStr('LOAD_RAMP_UP', '1m')}:${loadVus},${envStr('LOAD_HOLD', '3m')}:${loadVus},${envStr('LOAD_RAMP_DOWN', '30s')}:0`;

export const options = {
  stages: parseStages(envStr('LOAD_STAGES', ''), defaultStages),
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
