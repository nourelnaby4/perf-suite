import { sleep } from 'k6';
import { loadConfig, envInt, envStr, parseStages } from '../lib/config.js';
import { authenticate } from '../lib/auth.js';
import { sendRequest } from '../lib/http.js';
import { loadJsonFile, loadSharedData, pickRandom } from '../lib/data.js';
import { validateResponse, buildThresholds, createSummaryHandler } from '../lib/checks.js';

const config = loadConfig();
const staticPayload = loadJsonFile(config.payloadFile);
const dataItems = loadSharedData('spikeData', config.dataFile);

const baseVus = envInt('SPIKE_BASE_VUS', 10);
const peakVus = envInt('SPIKE_PEAK_VUS', 150);
const defaultStages = [
  `${envStr('SPIKE_WARMUP', '30s')}:${baseVus}`,
  `${envStr('SPIKE_RAMP_UP', '10s')}:${peakVus}`,
  `${envStr('SPIKE_HOLD', '1m')}:${peakVus}`,
  `${envStr('SPIKE_RAMP_DOWN', '15s')}:${baseVus}`,
  `${envStr('SPIKE_RECOVERY', '1m')}:${baseVus}`,
  '10s:0',
].join(',');

export const options = {
  stages: parseStages(envStr('SPIKE_STAGES', ''), defaultStages),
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
