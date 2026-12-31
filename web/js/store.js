// Persistence in the browser (localStorage) with export/import backup so progress
// survives cleared browser data or a new laptop.
import { game } from './gamify.js';

const KEY = 'cppmentor.v1';
const VERSION = 1;

export function defaultState() {
  const state = { version: VERSION, learner: { name: '' }, currentDay: 1, topics: {}, exercises: {} };
  game(state);
  return state;
}

export function load(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return defaultState();
    return normalize(JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

export function save(state, storage = globalThis.localStorage) {
  storage.setItem(KEY, JSON.stringify(state));
}

// Fill in anything missing so older or hand-edited saves keep working.
function normalize(obj) {
  const state = { ...defaultState(), ...obj, version: VERSION };
  game(state);
  return state;
}

export function exportJson(state) {
  return JSON.stringify({ app: 'cpp-mentor-web', exportedAt: new Date().toISOString(), state }, null, 2);
}

// Returns a validated state or throws an Error with a student-friendly message.
export function parseImport(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
  if (data?.app !== 'cpp-mentor-web' || typeof data.state !== 'object' || data.state === null) {
    throw new Error('That does not look like a cpp-mentor backup file.');
  }
  return normalize(data.state);
}
