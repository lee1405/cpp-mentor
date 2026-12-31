// Free Cloudflare Worker that stores the student's progress snapshot and lets a parent
// read it with a secret link. Stores progress numbers only (see web/js/snapshot.js).
import { insights } from '../../web/js/insights.js';

const MAX_BODY = 20_000;
const MIN_INTERVAL_MS = 30_000;
const ID_RE = /^[a-f0-9]{32}$/;
const KEY_RE = /^[a-f0-9]{32,64}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'content-type, x-write-key',
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS },
});

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function validSnapshot(s) {
  return s && s.v === 1 && Array.isArray(s.activeDays) && Array.isArray(s.last30)
    && typeof s.xp === 'number' && typeof s.today === 'string' && s.exercises;
}

async function handle(request, env) {
  const url = new URL(request.url);
  const m = url.pathname.match(/^\/api\/report\/([a-f0-9]{32})$/);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (url.pathname === '/api/health') return json({ ok: true });
  if (!m || !ID_RE.test(m[1])) return json({ error: 'not found' }, 404);
  const key = `r:${m[1]}`;
  const rec = await env.REPORTS.get(key, 'json');

  if (request.method === 'GET') {
    const k = url.searchParams.get('k') || '';
    if (!rec || !KEY_RE.test(k) || (await sha256(k)) !== rec.viewHash) return json({ error: 'not found' }, 404);
    return json({ snapshot: rec.snapshot, updatedAt: rec.updatedAt, insights: insights(rec.snapshot) });
  }

  const wk = request.headers.get('x-write-key') || '';
  if (!KEY_RE.test(wk)) return json({ error: 'bad key' }, 400);
  const writeHash = await sha256(wk);
  if (rec && rec.writeHash !== writeHash) return json({ error: 'forbidden' }, 403);

  if (request.method === 'DELETE') {
    await env.REPORTS.delete(key);
    return json({ deleted: true });
  }
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: 'too large' }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: 'bad json' }, 400); }
  if (!validSnapshot(body.snapshot)) return json({ error: 'bad snapshot' }, 400);

  const now = Date.now();
  if (rec && now - rec.updatedAt < MIN_INTERVAL_MS) return json({ error: 'slow down' }, 429);
  let viewHash = rec?.viewHash;
  if (!rec) {
    if (!KEY_RE.test(body.viewKey || '')) return json({ error: 'viewKey required on first write' }, 400);
    viewHash = await sha256(body.viewKey);
  }
  const email = body.email && EMAIL_RE.test(body.email) ? body.email : (body.email === '' ? null : rec?.email || null);
  await env.REPORTS.put(key, JSON.stringify({ writeHash, viewHash, snapshot: body.snapshot, updatedAt: now, email }));
  return json({ ok: true });
}

const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function digestHtml(s, i) {
  const rows = s.last30.slice(-7).map(([d, xp]) => `<li>${d}: ${xp ? `${xp} XP` : 'no study'}</li>`).join('');
  return `<h2>Weekly C/C++ progress: ${esc(s.name || 'your child')}</h2><p><b>${esc(i.headline)}</b></p>
<ul><li>Level ${s.level} (${esc(s.levelTitle)}), ${s.xp} XP</li><li>Streak: ${s.streak} days (best ${s.bestStreak})</li>
<li>Days completed: ${s.daysDone}/${s.totalDays}</li><li>Active days this week: ${i.thisWeek} (last week ${i.lastWeek})</li></ul>
<p>Last 7 days</p><ul>${rows}</ul>${i.notes.map((n) => `<p>${esc(n)}</p>`).join('')}`;
}

export async function sendDigests(env, fetchFn = fetch) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return { sent: 0, skipped: 'email not configured' };
  let sent = 0;
  const list = await env.REPORTS.list({ prefix: 'r:' });
  for (const { name } of list.keys) {
    const rec = await env.REPORTS.get(name, 'json');
    if (!rec?.email) continue;
    const res = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: rec.email,
        subject: `Weekly C/C++ progress for ${rec.snapshot.name || 'your child'}`,
        html: digestHtml(rec.snapshot, insights(rec.snapshot)),
      }),
    });
    if (res.ok) sent += 1;
  }
  return { sent };
}

export default {
  fetch: (request, env) => handle(request, env).catch(() => json({ error: 'server error' }, 500)),
  scheduled: (event, env, ctx) => ctx.waitUntil(sendDigests(env)),
};
