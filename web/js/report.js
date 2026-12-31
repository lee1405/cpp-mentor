// Student side of the parent report: opt-in, shows exactly what is shared, syncs a
// snapshot to the free Cloudflare Worker, and can revoke everything.
import { buildSnapshot } from './snapshot.js';

const SYNC_EVERY_MS = 5 * 60 * 1000;

export const randomHex = (bytes) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function enable(state, { name, email }) {
  state.report = {
    enabled: true,
    id: randomHex(16),
    writeKey: randomHex(24),
    viewKey: randomHex(24),
    name: name || '',
    email: email || '',
    lastSync: 0,
  };
  return state.report;
}

export const isEnabled = (state, api) => !!(api && state.report?.enabled);

// The secret link for parents. The key sits after # so it is never sent to any server logs.
export function parentLink(state, origin, dir = '/') {
  const r = state.report;
  return `${origin}${dir}parent.html#${r.id}.${r.viewKey}`;
}

export function parseParentHash(hash) {
  const m = /^#?([a-f0-9]{32})\.([a-f0-9]{32,64})$/.exec(hash || '');
  return m ? { id: m[1], key: m[2] } : null;
}

const headers = (r) => ({ 'content-type': 'application/json', 'x-write-key': r.writeKey });

// Returns { ok, status }. Safe to call often: `force` bypasses the 5 minute throttle.
export async function sync(state, curriculum, api, { force = false, now = Date.now(), fetchImpl } = {}) {
  if (!isEnabled(state, api)) return { ok: false, status: 'off' };
  const r = state.report;
  if (!force && now - r.lastSync < SYNC_EVERY_MS) return { ok: false, status: 'throttled' };
  const body = { snapshot: buildSnapshot(state, curriculum, r.name), email: r.email, viewKey: r.viewKey };
  try {
    const res = await (fetchImpl || fetch)(`${api}/api/report/${r.id}`, { method: 'POST', headers: headers(r), body: JSON.stringify(body) });
    if (res.ok) r.lastSync = now;
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 'offline' };
  }
}

export async function revoke(state, api) {
  if (!state.report) return;
  try { await fetch(`${api}/api/report/${state.report.id}`, { method: 'DELETE', headers: headers(state.report) }); } catch { /* offline: local keys are dropped anyway */ }
  state.report = { enabled: false };
}
