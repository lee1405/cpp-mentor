// Read-only parent view. Needs no login: the secret is in the link's # part.
import { REPORT_API } from './config.js';
import { parseParentHash } from './report.js';

const app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const creds = parseParentHash(location.hash);

async function main() {
  if (!creds || !REPORT_API) { app.textContent = 'This link is not valid.'; return; }
  const res = await fetch(`${REPORT_API}/api/report/${creds.id}?k=${creds.key}`);
  if (!res.ok) { app.textContent = 'This report was not found. The link may be wrong, or the student switched it off.'; return; }
  const { snapshot: s, insights: i, updatedAt } = await res.json();
  app.className = '';
  const colour = { 'on-track': 'pass', slipping: 'warn', inactive: 'fail', 'not-started': 'muted' }[i.status];
  const max = Math.max(1, ...s.last30.map(([, xp]) => xp));
  const bars = s.last30.map(([d, xp]) => `<i title="${d}: ${xp} XP" style="height:${xp ? 8 + Math.round((xp / max) * 52) : 4}px;${xp ? '' : 'opacity:.3'}"></i>`).join('');
  const pace = i.pace ? `<p>Plan check: ${i.pace.done} of ${s.totalDays} days finished (about ${i.pace.expected} expected at 5 study days a week).</p>` : '';
  app.innerHTML = `
    <div class="card"><h1>${esc(s.name || 'Student')}</h1><p class="${colour}"><b>${esc(i.headline)}</b></p>
      <div class="row">
        <div class="stat"><b>🔥 ${s.streak}</b>day streak (best ${s.bestStreak})</div>
        <div class="stat"><b>${i.thisWeek}/7</b>active days this week</div>
        <div class="stat"><b>${s.daysDone}/${s.totalDays}</b>course days done</div>
        <div class="stat"><b>Lv ${s.level}</b>${esc(s.levelTitle)} · ${s.xp} XP</div>
      </div></div>
    <div class="card"><h2>Last 30 days (XP earned per day)</h2><div class="spark">${bars}</div>
      <p class="muted">Taller means more learning that day. Tiny bars are days off.</p></div>
    <div class="card"><h2>What to know</h2>${pace}
      <p>Up next: ${esc(s.upNext || 'course complete')}</p>
      <p>Exercises passed: ${s.exercises.passed} (${s.exercises.withSolution} needed the solution) · ${s.exercises.attempts} attempts in total</p>
      ${i.notes.map((n) => `<p>• ${esc(n)}</p>`).join('')}
      <p class="muted">Badges: ${s.badges.length ? esc(s.badges.join(', ')) : 'none yet'}</p></div>
    <p class="muted">Last updated ${new Date(updatedAt).toLocaleString()}. This page shows progress numbers only. It never shows code or messages.</p>`;
}
main().catch(() => { app.textContent = 'Could not load the report right now. Please try again later.'; });
