import { SharedArray } from 'k6/data';

export function loadJsonFile(filePath) {
  if (!filePath) return null;
  return JSON.parse(open(filePath));
}

export function loadSharedData(name, filePath) {
  if (!filePath) return [];
  return new SharedArray(name, () => {
    const raw = open(filePath).trim();
    if (filePath.endsWith('.json')) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [parsed];
    }
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  });
}

export function pickRandom(items) {
  if (!items || items.length === 0) return null;
  return items[Math.floor(Math.random() * items.length)];
}

export function pickRoundRobin(items, index) {
  if (!items || items.length === 0) return null;
  return items[index % items.length];
}
