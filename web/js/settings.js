import { $, state, persist, toast, esc, content } from './ui.js';
import { REPORT_API } from './config.js';
import * as rp from './report.js';
import { buildSnapshot } from './snapshot.js';

const { curriculum } = await content();
const app = $('app');
app.className = '';
const dir = location.pathname.replace(/[^/]*$/, '');

function draw() {
  if (!REPORT_API) {
    app.innerHTML = `<div class="card"><h1>Parent report</h1>
      <p>Reports are not switched on for this site yet. Whoever hosts this site needs to deploy the free report service once (see <code>worker/README.md</code>) and put its address in <code>web/js/config.js</code>.</p></div>`;
    return;
  }
  const r = state.report;
  const snap = buildSnapshot(state, curriculum, r?.name);
  const preview = `<details><summary>Show exactly what is shared</summary><pre>${esc(JSON.stringify(snap, null, 2))}</pre></details>`;
  if (!r?.enabled) {
    app.innerHTML = `<div class="card"><h1>Share progress with a parent</h1>
      <p>Your parent gets a private link that shows your streak, XP and which days you studied, so they can see you are working. It never includes your code or anything you type. You can switch it off any time, and that deletes it.</p>
      <label for="nm">Your first name</label><input id="nm" maxlength="40">
      <label for="em">Parent's email for a weekly summary (optional)</label><input id="em" type="email" placeholder="parent@example.com">
      <p><button id="on">Turn on parent report</button></p>${preview}</div>`;
    $('on').onclick = async () => {
      rp.enable(state, { name: $('nm').value.trim(), email: $('em').value.trim() });
      persist();
      const res = await rp.sync(state, curriculum, REPORT_API, { force: true });
      toast(res.ok ? 'Parent report is on' : `Could not reach the report service (${res.status}). Try again later.`);
      if (!res.ok) state.report = { enabled: false };
      persist();
      draw();
    };
    return;
  }
  const link = rp.parentLink(state, location.origin, dir);
  const wa = `https://wa.me/?text=${encodeURIComponent(`My C++ progress dashboard: ${link}`)}`;
  app.innerHTML = `<div class="card"><h1>Parent report is on ✅</h1>
    <p>Send this private link to your parent. Anyone who has it can see your progress, so share it only with them.</p>
    <input id="lnk" readonly value="${esc(link)}">
    <p class="row"><button id="cp">Copy link</button><a class="btn alt" href="${wa}" target="_blank" rel="noopener">Share on WhatsApp</a>
      <button id="now" class="alt">Update now</button></p>
    <p class="muted">Last updated: ${r.lastSync ? new Date(r.lastSync).toLocaleString() : 'never'}</p>${preview}</div>
    <div class="card"><h2>Switch off</h2><p class="muted">This deletes your report from the server and the link stops working.</p>
    <button id="off" class="alt">Turn off and delete</button></div>`;
  $('cp').onclick = async () => { await navigator.clipboard.writeText(link); toast('Link copied'); };
  $('now').onclick = async () => {
    const res = await rp.sync(state, curriculum, REPORT_API, { force: true });
    persist();
    toast(res.ok ? 'Updated' : `Could not update (${res.status})`);
    draw();
  };
  $('off').onclick = async () => { await rp.revoke(state, REPORT_API); persist(); draw(); };
}
draw();
