import test from 'node:test';
import assert from 'node:assert/strict';

import worker, { sendDigests } from '../src/index.js';
import * as gm from '../../web/js/gamify.js';
import * as store from '../../web/js/store.js';
import * as rp from '../../web/js/report.js';
import { buildSnapshot } from '../../web/js/snapshot.js';
import { insights } from '../../web/js/insights.js';

const curriculum = {
  days: [
    { day: 1, phase: 'C Fundamentals', topics: [{ id: 't1', title: 'Hello', exercise_ids: [] }] },
    { day: 2, phase: 'C Fundamentals', topics: [{ id: 't2', title: 'Vars', exercise_ids: [] }] },
  ],
};

class FakeKV {
  constructor() { this.m = new Map(); }
  async get(k, type) { const v = this.m.get(k); return v === undefined ? null : type === 'json' ? JSON.parse(v) : v; }
  async put(k, v) { this.m.set(k, v); }
  async delete(k) { this.m.delete(k); }
  async list({ prefix }) { return { keys: [...this.m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }; }
}

const hex = (n) => 'ab'.repeat(n / 2);
const ID = hex(32);
const WK = hex(48);
const VK = 'cd'.repeat(24);

function stateWithActivity(today = '2026-03-10') {
  gm.setToday(() => today);
  const s = store.defaultState();
  s.game.activeDays = ['2026-03-04', '2026-03-08', '2026-03-09', '2026-03-10'];
  s.game.lastActive = today;
  s.game.streak = 3;
  gm.addXp(s, 'topic_done');
  return s;
}

const call = (env, method, path, { body, key, headers = {} } = {}) => worker.fetch(
  new Request(`https://w.test${path}`, { method, body: body && JSON.stringify(body), headers: { ...(key ? { 'x-write-key': key } : {}), ...headers } }),
  env,
);

test('snapshot contains progress numbers only (no code, no free text besides the name)', () => {
  const s = stateWithActivity();
  s.drafts = { x: 'int secret_code;' };
  s.exercises.e1 = { status: 'passed', attempts: [{ compiled: true }] };
  const snap = buildSnapshot(s, curriculum, 'Asha');
  const text = JSON.stringify(snap);
  assert.ok(!text.includes('secret_code'));
  assert.equal(snap.name, 'Asha');
  assert.equal(snap.last30.length, 30);
  assert.equal(snap.last30.at(-1)[1], 20);
  assert.equal(snap.exercises.passed, 1);
  assert.equal(snap.totalDays, 2);
});

test('insights: status follows days since last study', () => {
  const base = buildSnapshot(stateWithActivity('2026-03-10'), curriculum, 'Asha');
  assert.equal(insights(base).status, 'on-track');
  assert.equal(insights({ ...base, today: '2026-03-13' }).status, 'slipping');
  assert.equal(insights({ ...base, today: '2026-03-20' }).status, 'inactive');
  assert.equal(insights({ ...base, lastActive: null }).status, 'not-started');
  assert.equal(insights(base).thisWeek, 4);
});

test('worker: register, read with the right key only, update, revoke', async () => {
  const env = { REPORTS: new FakeKV() };
  const snapshot = buildSnapshot(stateWithActivity(), curriculum, 'Asha');

  assert.equal((await call(env, 'POST', `/api/report/${ID}`, { body: { snapshot }, key: WK })).status, 400);
  assert.equal((await call(env, 'POST', `/api/report/${ID}`, { body: { snapshot, viewKey: VK }, key: WK })).status, 200);

  const ok = await call(env, 'GET', `/api/report/${ID}?k=${VK}`);
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.snapshot.name, 'Asha');
  assert.equal(data.insights.status, 'on-track');
  assert.equal((await call(env, 'GET', `/api/report/${ID}?k=${hex(48)}`)).status, 404);
  assert.equal((await call(env, 'GET', `/api/report/${ID}`)).status, 404);
  assert.equal((await call(env, 'GET', `/api/report/${hex(32).replace(/a/g, 'c')}?k=${VK}`)).status, 404);

  // The view key must not allow writing; a different write key is refused.
  assert.equal((await call(env, 'POST', `/api/report/${ID}`, { body: { snapshot }, key: VK })).status, 403);
  // Rate limit on rapid updates.
  assert.equal((await call(env, 'POST', `/api/report/${ID}`, { body: { snapshot }, key: WK })).status, 429);

  assert.equal((await call(env, 'DELETE', `/api/report/${ID}`, { key: VK })).status, 403);
  assert.equal((await call(env, 'DELETE', `/api/report/${ID}`, { key: WK })).status, 200);
  assert.equal((await call(env, 'GET', `/api/report/${ID}?k=${VK}`)).status, 404);
});

test('worker: rejects junk and oversized bodies; stored record has hashes, not raw keys', async () => {
  const env = { REPORTS: new FakeKV() };
  assert.equal((await call(env, 'POST', `/api/report/${ID}`, { body: { snapshot: { v: 2 }, viewKey: VK }, key: WK })).status, 400);
  const big = { snapshot: { ...buildSnapshot(stateWithActivity(), curriculum), pad: 'x'.repeat(30000) }, viewKey: VK };
  assert.equal((await call(env, 'POST', `/api/report/${ID}`, { body: big, key: WK })).status, 413);
  const snapshot = buildSnapshot(stateWithActivity(), curriculum);
  await call(env, 'POST', `/api/report/${ID}`, { body: { snapshot, viewKey: VK }, key: WK });
  const raw = env.REPORTS.m.get(`r:${ID}`);
  assert.ok(!raw.includes(WK) && !raw.includes(VK));
});

test('worker: weekly digest emails only records with an email, escaping names', async () => {
  const env = { REPORTS: new FakeKV(), RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.co' };
  assert.deepEqual(await sendDigests({ REPORTS: env.REPORTS }), { sent: 0, skipped: 'email not configured' });
  const snapshot = buildSnapshot(stateWithActivity(), curriculum, '<b>Asha</b>');
  await call(env, 'POST', `/api/report/${ID}`, { body: { snapshot, viewKey: VK, email: 'mum@example.com' }, key: WK });
  await call(env, 'POST', `/api/report/${hex(32).replace(/a/g, 'e')}`, { body: { snapshot, viewKey: VK }, key: WK });
  const sent = [];
  const res = await sendDigests(env, async (url, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; });
  assert.equal(res.sent, 1);
  assert.equal(sent[0].to, 'mum@example.com');
  assert.ok(!sent[0].html.includes('<b>Asha'));
});

test('client: enable, link round-trip, throttle, revoke', async () => {
  const s = stateWithActivity();
  rp.enable(s, { name: 'Asha', email: '' });
  const link = rp.parentLink(s, 'https://site.test', '/app/');
  const hash = link.slice(link.indexOf('#'));
  assert.deepEqual(rp.parseParentHash(hash), { id: s.report.id, key: s.report.viewKey });
  assert.equal(rp.parseParentHash('#nonsense'), null);

  const calls = [];
  const fakeFetch = async (u, o) => { calls.push([u, o.method]); return { ok: true, status: 200 }; };
  assert.equal((await rp.sync(s, curriculum, 'https://w.test', { force: true, now: 1000, fetchImpl: fakeFetch })).ok, true);
  assert.equal((await rp.sync(s, curriculum, 'https://w.test', { now: 2000, fetchImpl: fakeFetch })).status, 'throttled');
  assert.equal((await rp.sync(s, curriculum, 'https://w.test', { now: 1000 + 6 * 60000, fetchImpl: fakeFetch })).ok, true);
  assert.equal(calls.length, 2);
  assert.equal((await rp.sync(s, curriculum, '', { force: true })).status, 'off');
});
