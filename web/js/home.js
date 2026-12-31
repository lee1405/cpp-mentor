import { $, state, persist, toast, esc, content } from './ui.js';
import * as gm from './gamify.js';
import * as store from './store.js';
import * as pg from './progress.js';

const { curriculum, bank } = await content();
const g = gm.game(state);
const lv = gm.levelInfo(g.xp);
const day = pg.currentDay(state, curriculum);
const today = pg.getDay(curriculum, day);
const next = pg.nextExercise(state, curriculum, bank);
const done = curriculum.days.filter((d) => pg.dayStatus(state, curriculum, d.day) === 'done').length;

const days = curriculum.days.map((d) => {
  const st = pg.dayStatus(state, curriculum, d.day);
  return `<a class="${st}" href="learn.html?day=${d.day}" title="${esc(d.phase)}">${d.day}</a>`;
}).join('');

const quests = gm.questBoard(state)
  .map((q) => `<li>${q.done ? '✅' : '⬜'} ${esc(q.label)}</li>`).join('');

const badges = Object.entries(gm.BADGES)
  .map(([k, [name, desc]]) => `<span class="${g.badges[k] ? '' : 'off'}" title="${esc(desc)}">${g.badges[k] ? '🏅' : '🔒'} ${esc(name)}</span>`)
  .join('');

$('app').className = '';
$('app').innerHTML = `
  <div class="card">
    <h1>Level ${lv.level}: ${esc(lv.title)}</h1>
    <div class="bar"><i style="width:${Math.round(lv.progress * 100)}%"></i></div>
    <p class="muted">${g.xp} XP${lv.nextAt ? ` · ${lv.nextAt - g.xp} to next level` : ''}</p>
    <div class="row">
      <div class="stat"><b>🔥 ${g.streak}</b>day streak</div>
      <div class="stat"><b>🧊 ${g.freezes}</b>streak freezes</div>
      <div class="stat"><b>${done}/${curriculum.days.length}</b>days done</div>
    </div>
  </div>
  <div class="card">
    <h2>Today: Day ${day} · ${esc(today.phase)}</h2>
    <ul>${today.topics.map((t) => `<li>${pg.topicDone(state, t) ? '✅' : '⬜'} ${esc(t.title)}</li>`).join('')}</ul>
    ${next ? `<a class="btn" href="learn.html?ex=${next.exercise.id}">Start: ${esc(next.exercise.title)}</a>`
           : '<p class="muted">No exercise left for today - mark topics done on the Practice page.</p>'}
  </div>
  <div class="card"><h2>Daily quests</h2><ul>${quests}</ul></div>
  <div class="card"><h2>Badges</h2><div class="badges">${badges}</div></div>
  <div class="card"><h2>90-day map</h2><div class="map">${days}</div></div>
  <div class="card">
    <h2>Backup</h2>
    <p class="muted">Your progress lives in this browser only. Download a backup now and then (and before clearing browser data).</p>
    <button id="exp">Download backup</button>
    <button id="imp" class="alt">Restore from file</button>
    <input type="file" id="file" accept="application/json" hidden>
  </div>`;

$('exp').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([store.exportJson(state)], { type: 'application/json' }));
  a.download = `cpp-mentor-backup-${gm.today()}.json`;
  a.click();
};
$('imp').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  try {
    const restored = store.parseImport(await e.target.files[0].text());
    store.save(restored);
    location.reload();
  } catch (err) {
    toast(err.message);
  }
};
persist();
