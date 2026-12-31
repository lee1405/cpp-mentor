import { $, state, persist, toast, esc, content, getClient, verifiedAction } from './ui.js';
import * as gm from './gamify.js';
import * as pg from './progress.js';
import { runOnce, runTests } from './runner.js';

const { curriculum, bank } = await content();
const params = new URLSearchParams(location.search);
const app = $('app');
app.className = '';

const STARTER = {
  c: '#include <stdio.h>\n\nint main() {\n    \n    return 0;\n}\n',
  cpp: '#include <iostream>\nusing namespace std;\n\nint main() {\n    \n    return 0;\n}\n',
};

if (params.get('ex') && bank[params.get('ex')]) showExercise(bank[params.get('ex')]);
else showDay(Number(params.get('day')) || pg.currentDay(state, curriculum));

function showDay(n) {
  const d = pg.getDay(curriculum, n) || pg.getDay(curriculum, 1);
  app.innerHTML = `<h1>Day ${d.day} · ${esc(d.phase)}</h1>` + d.topics.map((t) => {
    const ex = (t.exercise_ids || []).filter((id) => bank[id]);
    return `<div class="card">
      <h2>${pg.topicDone(state, t) ? '✅' : '⬜'} ${esc(t.title)}</h2>
      <ul>${(t.objectives || []).map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
      ${ex.map((id) => `<a class="btn" href="learn.html?ex=${id}">${pg.exerciseStatus(state, id) === 'not-started' ? 'Start' : 'Open'}: ${esc(bank[id].title)}</a> `).join('')}
      ${!pg.topicDone(state, t) && !ex.length ? `<button data-done="${t.id}" class="alt">I studied this - mark done</button>` : ''}
    </div>`;
  }).join('') + `<p>${n > 1 ? `<a class="btn alt" href="learn.html?day=${n - 1}">Previous day</a> ` : ''}${n < curriculum.days.length ? `<a class="btn alt" href="learn.html?day=${n + 1}">Next day</a>` : ''}</p>`;

  app.querySelectorAll('[data-done]').forEach((b) => {
    b.onclick = () => {
      const topic = pg.allTopics(curriculum).find((t) => t.id === b.dataset.done);
      toast([...verifiedAction(), ...pg.markTopicDone(state, topic)]);
      persist();
      showDay(n);
    };
  });
}

function showExercise(ex) {
  const topic = pg.topicForExercise(curriculum, ex.id);
  const rec = state.exercises[ex.id];
  const attempts = rec?.attempts.length || 0;
  state.drafts = state.drafts || {};

  app.innerHTML = `
    <div class="card">
      <h1>${esc(ex.title)}</h1>
      <p class="muted">${esc(ex.language === 'c' ? 'C' : 'C++')} · attempts used: <span id="att">${attempts}</span>/${pg.MAX_ATTEMPTS}</p>
      <p>${esc(ex.prompt).replace(/\n/g, '<br>')}</p>
    </div>
    <div class="card">
      <label for="code">Your code</label>
      <textarea id="code" spellcheck="false"></textarea>
      <label for="stdin">Input for Run (stdin)</label>
      <textarea id="stdin" spellcheck="false"></textarea>
      <p class="row"><button id="run" class="alt">Run</button><button id="submit">Submit</button><span id="status" class="muted"></span></p>
      <label>Output</label><pre id="out"></pre>
    </div>
    <div class="card" id="result" hidden></div>
    <div class="card" id="solution" hidden><h2>Reference solution</h2><pre></pre></div>`;

  const code = $('code');
  code.value = state.drafts[ex.id] ?? STARTER[ex.language] ?? STARTER.cpp;
  code.oninput = () => { state.drafts[ex.id] = code.value; persist(); };
  code.onkeydown = (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      code.setRangeText('    ', code.selectionStart, code.selectionEnd, 'end');
      code.oninput();
    }
  };
  if (pg.exerciseStatus(state, ex.id) === 'passed_with_solution') revealSolution(ex);

  const busy = (on, text = '') => {
    $('run').disabled = $('submit').disabled = on;
    $('status').textContent = text;
  };
  const progress = (stage, dl) => {
    $('status').textContent = dl?.total ? `${stage} ${(dl.got / 1048576).toFixed(0)}/${(dl.total / 1048576).toFixed(0)} MB` : String(stage);
  };

  $('run').onclick = async () => {
    busy(true, 'Compiling...');
    const r = await runOnce(await getClient(), ex.language, code.value, $('stdin').value, progress);
    $('out').className = r.ok && r.exitCode === 0 ? 'ok' : 'err';
    $('out').textContent = r.ok ? r.stdout + (r.exitCode ? `\n[exit code ${r.exitCode}]` : '') : r.error;
    busy(false);
  };

  $('submit').onclick = async () => {
    busy(true, 'Checking your solution...');
    const res = await runTests(await getClient(), ex, code.value, progress);
    const msgs = verifiedAction();
    const out = pg.recordAttempt(state, ex, res, topic);
    msgs.push(...out.messages);
    if (out.status !== 'failed') {
      msgs.push(...gm.completeQuest(state, 'exercise'));
      if (topic && pg.topicDone(state, topic)) msgs.push(...pg.markTopicDone(state, topic));
    }
    persist();
    toast(msgs);
    busy(false);
    $('att').textContent = out.attemptNo;
    renderResult(res, out);
    if (out.status !== 'passed' && out.attemptsLeft === 0) revealSolution(ex);
  };
}

function renderResult(res, out) {
  const box = $('result');
  box.hidden = false;
  if (!res.compiled) {
    box.innerHTML = `<h2 class="fail">It did not compile</h2><pre class="err">${esc(res.compileError)}</pre>
      <p class="muted">Read the line number, fix it and submit again. Attempts left: ${out.attemptsLeft}</p>`;
    return;
  }
  const head = out.status === 'passed' ? '<h2 class="pass">All tests passed!</h2>'
    : out.status === 'passed_with_solution' ? '<h2 class="fail">Out of attempts - study the solution below, then try it again from scratch.</h2>'
    : `<h2 class="fail">Not yet. Attempts left: ${out.attemptsLeft}</h2>`;
  box.innerHTML = head + `<ul class="tests">${res.tests.map((t) =>
    `<li class="${t.passed ? 'pass' : 'fail'}">${t.passed ? '✔' : '✘'} ${esc(t.name)}${t.detail ? ` <span class="muted">- ${esc(t.detail)}</span>` : ''}</li>`).join('')}</ul>`;
}

function revealSolution(ex) {
  const box = $('solution');
  box.hidden = false;
  box.querySelector('pre').textContent = ex.reference_solution || '';
}
