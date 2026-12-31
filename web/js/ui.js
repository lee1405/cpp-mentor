// Shared page plumbing: state, toasts, lazy compiler client.
import * as store from './store.js';
import * as gm from './gamify.js';
import { loadContent } from './progress.js';
import * as rp from './report.js';
import { REPORT_API } from './config.js';

export const $ = (id) => document.getElementById(id);

export const state = store.load();
export const persist = () => {
  store.save(state);
  autoSync();
};

// Push a parent-report snapshot at most every 5 minutes, only when the student opted in.
let contentCache = null;
function autoSync() {
  if (!REPORT_API || !state.report?.enabled) return;
  contentCache ||= loadContent('./content/');
  contentCache
    .then(({ curriculum }) => rp.sync(state, curriculum, REPORT_API))
    .then((r) => { if (r.ok) store.save(state); })
    .catch(() => {});
}

export function toast(messages) {
  const box = $('toasts');
  for (const m of [].concat(messages)) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = m;
    box.append(el);
    setTimeout(() => el.remove(), 5000);
  }
}

export function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export const content = () => loadContent('./content/');

let client = null;
export async function getClient() {
  if (!client) {
    const { createCompileClient } = await import('../engine/compile-client.js');
    client = createCompileClient({ hostWrite: () => {} });
  }
  return client;
}

// Touch the streak only on verified actions, so opening the page earns nothing.
export function verifiedAction() {
  const msgs = gm.touchStreak(state);
  persist();
  return msgs;
}
