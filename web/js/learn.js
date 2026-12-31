import { $, state, persist, toast, esc, content, getClient, verifiedAction } from './ui.js';
import * as gm from './gamify.js';
import * as pg from './progress.js';
import * as act from './activities.js';
import { runOnce, runTests } from './runner.js';
import * as teacher from './teacher.js';

const { curriculum, bank, lessons } = await content();
const params = new URLSearchParams(location.search);
const app = $('app');
app.className = '';

const STARTER = {
  c: '#include <stdio.h>\n\nint main() {\n    \n    return 0;\n}\n',
  cpp: '#include <iostream>\nusing namespace std;\n\nint main() {\n    \n    return 0;\n}\n',
};

// `code` spans and paragraphs only; everything else is escaped.
const rich = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').split(/\n\n+/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
const inline = (s) => rich(s).replace(/^<p>|<\/p>$/g, '');

// Tab key inserts spaces inside any textarea in the page.
app.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || !e.target.matches('textarea')) return;
  e.preventDefault();
  e.target.setRangeText('    ', e.target.selectionStart, e.target.selectionEnd, 'end');
  e.target.dispatchEvent(new Event('input'));
});

const progressText = (stage, dl) => (dl?.total ? `${stage} ${(dl.got / 1048576).toFixed(0)}/${(dl.total / 1048576).toFixed(0)} MB` : String(stage));
const guessLang = (code, topicId) => (/<stdio\.h>/.test(code) && !/<iostream>|std::/.test(code) ? 'c' : (topicId.startsWith('c-') && !/<iostream>|std::|class /.test(code) ? 'c' : 'cpp'));

if (params.get('ex') && bank[params.get('ex')]) showExercise(bank[params.get('ex')]);
else if (params.get('topic') && pg.allTopics(curriculum).some((t) => t.id === params.get('topic'))) showTopic(params.get('topic'));
else showDay(Number(params.get('day')) || pg.currentDay(state, curriculum));

function showDay(n) {
  const d = pg.getDay(curriculum, n) || pg.getDay(curriculum, 1);
  app.innerHTML = `<p class="muted"><a href="index.html">← Home</a></p><h1>Day ${d.day} · ${esc(d.phase)}</h1>` + d.topics.map((t) => `
    <div class="card">
      <h2>${pg.topicDone(state, t) ? '✅' : '⬜'} ${esc(t.title)}</h2>
      <ul>${(t.objectives || []).map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
      <a class="btn" href="learn.html?topic=${t.id}">${pg.topicDone(state, t) ? 'Review' : 'Start'} lesson</a>
    </div>`).join('') +
    `<p>${n > 1 ? `<a class="btn alt" href="learn.html?day=${n - 1}">Previous day</a> ` : ''}${n < curriculum.days.length ? `<a class="btn alt" href="learn.html?day=${n + 1}">Next day</a>` : ''}</p>`;
}

// ---- topic page: lesson, quiz, predict, bug hunt, exercises ---------------------

function showTopic(id) {
  const topic = pg.allTopics(curriculum).find((t) => t.id === id);
  const L = lessons[id];
  const exs = (topic.exercise_ids || []).filter((e) => bank[e]);

  const parts = [`<p class="muted"><a href="index.html">Home</a> › <a href="learn.html?day=${topic.day}">← Day ${topic.day}</a> · ${pg.topicDone(state, topic) ? 'completed ✅' : 'in progress'}</p>
    <h1>${esc(topic.title)}</h1>${topic.project ? '<p class="warn">🛠 Project day: you build something real today. Take your time, run it often, and be proud when it works.</p>' : ''}`];
  if (!L) {
    parts.push(`<div class="card"><ul>${(topic.objectives || []).map((o) => `<li>${esc(o)}</li>`).join('')}</ul>
      <p class="muted">The detailed lesson for this topic is not written yet.</p></div>`);
  } else {
    if (L.hook) parts.push(`<div class="card hook">${rich(L.hook)}</div>`);
    if (L.note) parts.push(`<div class="card note">${rich(L.note)}</div>`);
    L.lesson.forEach((s, i) => parts.push(`<div class="card"><h2>${esc(s.heading)}</h2>${rich(s.text)}
      ${s.code ? `<pre class="code">${esc(s.code)}</pre>${s.display_only ? '' : `<p><button class="alt" data-try="${i}">▶ Run this</button></p><pre data-out="${i}" hidden></pre>`}` : ''}</div>`));
    if (L.quiz?.length) parts.push(`<div class="card"><h2>Quick quiz</h2>${L.quiz.map((q, qi) => `
      <div class="q"><p><b>${qi + 1}. ${inline(q.q)}</b></p>
      ${q.options.map((o, oi) => `<label class="opt"><input type="radio" name="q${qi}" value="${oi}"> ${esc(o)}</label>`).join('')}
      <div class="why" id="why${qi}" hidden></div></div>`).join('')}
      <button id="quizcheck">Check answers</button></div>`);
    (L.predict || []).forEach((p, i) => parts.push(`<div class="card"><h2>Predict the output #${i + 1}</h2>
      <p class="muted">Do not run it. Read it and type what it prints. Guessing is how your brain learns.</p>
      <pre class="code">${esc(p.code)}</pre>${p.input ? `<p class="muted">Input: <code>${esc(p.input)}</code></p>` : ''}
      <textarea id="pguess${i}" rows="3" spellcheck="false" placeholder="Exactly what the program prints"></textarea>
      <p class="row"><button data-pcheck="${i}">Check</button><button class="alt" data-pshow="${i}">Show answer</button></p>
      <div id="pres${i}" hidden></div></div>`));
    if (L.bug) parts.push(`<div class="card"><h2>🐞 Bug hunt: ${esc(L.bug.title)}</h2>
      <p><b>Symptom:</b> ${esc(L.bug.symptom)}</p>
      ${L.bug.compile_error ? '<p class="muted">This one does not even compile.</p>' : ''}
      <textarea id="bugcode" spellcheck="false"></textarea>
      <p class="row"><button id="bugcheck">Check my fix</button><button class="alt" id="bugshow">Stuck? Show explanation</button><span id="bugstatus" class="muted"></span></p>
      <pre id="bugout" hidden></pre><div id="bugwhy" hidden></div></div>`);
  }
  if (exs.length) parts.push(`<div class="card"><h2>Coding practice</h2>${exs.map((e) => {
    const st = pg.exerciseStatus(state, e);
    return `<p><a class="btn" href="learn.html?ex=${e}">${st === 'passed' || st === 'passed_with_solution' ? '✅' : '▶'} ${esc(bank[e].title)}</a></p>`;
  }).join('')}</div>`);
  else if (!pg.topicDone(state, topic)) parts.push('<div class="card"><button id="finish">I studied this - mark topic done</button></div>');

  app.innerHTML = parts.join('');
  if (!L) return;

  app.querySelectorAll('[data-try]').forEach((b) => {
    b.onclick = async () => {
      const i = Number(b.dataset.try);
      const out = app.querySelector(`[data-out="${i}"]`);
      b.disabled = true;
      out.hidden = false;
      out.className = '';
      out.textContent = 'Compiling...';
      const code = L.lesson[i].code;
      const r = await runOnce(await getClient(), guessLang(code, id), code, '', (s, d) => { out.textContent = progressText(s, d); });
      out.className = r.ok ? 'ok' : 'err';
      out.textContent = r.ok ? (r.stdout || '(no output)') : r.error;
      b.disabled = false;
    };
  });

  if (L.quiz?.length) {
    $('quizcheck').onclick = () => {
      const picks = L.quiz.map((_, qi) => app.querySelector(`input[name=q${qi}]:checked`));
      if (picks.some((p) => !p)) { toast('Answer every question first'); return; }
      let score = 0;
      L.quiz.forEach((q, qi) => {
        const ok = Number(picks[qi].value) === q.answer;
        score += ok;
        const w = $(`why${qi}`);
        w.hidden = false;
        w.className = `why ${ok ? 'pass' : 'fail'}`;
        w.textContent = `${ok ? 'Correct. ' : `Not quite - the answer is "${q.options[q.answer]}". `}${q.why}`;
      });
      toast([...verifiedAction(), ...act.recordQuiz(state, id, score, L.quiz.length)]);
      persist();
      $('quizcheck').disabled = true;
      $('quizcheck').textContent = `Score ${score}/${L.quiz.length}`;
    };
  }

  (L.predict || []).forEach((p, i) => {
    const res = $(`pres${i}`);
    const reveal = (ok) => {
      res.hidden = false;
      res.innerHTML = `<p class="${ok ? 'pass' : 'fail'}">${ok ? 'Correct!' : 'Real output:'}</p><pre>${esc(p.output)}</pre>${rich(p.why || '')}`;
    };
    app.querySelector(`[data-pcheck="${i}"]`).onclick = () => {
      const r = act.recordPredict(state, id, i, $(`pguess${i}`).value, p.output);
      toast([...(r.correct ? verifiedAction() : []), ...r.messages]);
      persist();
      if (r.correct) reveal(true);
      else { res.hidden = false; res.innerHTML = '<p class="fail">Not quite. Trace it line by line and try again, or show the answer.</p>'; }
    };
    app.querySelector(`[data-pshow="${i}"]`).onclick = () => reveal(false);
  });

  if (L.bug) {
    $('bugcode').value = L.bug.code;
    const why = () => { $('bugwhy').hidden = false; $('bugwhy').innerHTML = `<h2>What went wrong</h2>${rich(L.bug.explanation)}`; };
    $('bugshow').onclick = why;
    $('bugcheck').onclick = async () => {
      $('bugcheck').disabled = true;
      $('bugstatus').textContent = 'Compiling...';
      const r = await runOnce(await getClient(), L.bug.language, $('bugcode').value, L.bug.input || '', (s, d) => { $('bugstatus').textContent = progressText(s, d); });
      $('bugstatus').textContent = '';
      $('bugcheck').disabled = false;
      $('bugout').hidden = false;
      const good = r.ok && act.normOut(r.stdout) === act.normOut(L.bug.expected_output);
      $('bugout').className = good ? 'ok' : 'err';
      $('bugout').textContent = r.ok ? `${r.stdout}${good ? '' : `\n(expected: ${L.bug.expected_output})`}` : r.error;
      if (good) {
        toast([...verifiedAction(), ...act.recordBug(state, id)]);
        persist();
        why();
      }
    };
  }

  const fin = $('finish');
  if (fin) {
    fin.onclick = () => {
      toast([...verifiedAction(), ...pg.markTopicDone(state, topic), ...pg.awardPhaseBadges(state, curriculum)]);
      persist();
      showTopic(id);
    };
  }
}

// ---- exercise page ----------------------------------------------------------------

function showExercise(ex) {
  const topic = pg.topicForExercise(curriculum, ex.id);
  const attempts = state.exercises[ex.id]?.attempts.length || 0;
  state.drafts = state.drafts || {};

  app.innerHTML = `
    <p class="muted"><a href="index.html">Home</a> › ${topic ? `<a href="learn.html?day=${topic.day}">Day ${topic.day}</a> › <a href="learn.html?topic=${topic.id}">← ${esc(topic.title)}</a>` : '<a href="learn.html">← Practice</a>'}</p>
    <div class="card">
      <h1>${esc(ex.title)}</h1>
      <p class="muted">${ex.language === 'c' ? 'C' : 'C++'} · attempts used: <span id="att">${attempts}</span>/${pg.MAX_ATTEMPTS}</p>
      ${rich(ex.prompt)}
    </div>
    <div class="card">
      <label for="code">Your code</label>
      <textarea id="code" spellcheck="false"></textarea>
      <label for="stdin">Input for Run (stdin)</label>
      <textarea id="stdin" spellcheck="false"></textarea>
      <p class="row"><button id="run" class="alt">Run</button><button id="submit">Submit</button>
        ${ex.hints?.length ? '<button id="hint" class="alt">💡 Hint</button>' : ''}<span id="status" class="muted"></span></p>
      <div id="hints"></div>
      <label>Output</label><pre id="out"></pre>
    </div>
    <div class="card" id="result" hidden></div>
    <div class="card" id="teacher"></div>
    <div class="card" id="solution" hidden><h2>Reference solution</h2><pre></pre></div>`;

  const code = $('code');
  code.value = state.drafts[ex.id] ?? ex.starter ?? STARTER[ex.language] ?? STARTER.cpp;
  code.oninput = () => { state.drafts[ex.id] = code.value; persist(); };
  if (pg.exerciseStatus(state, ex.id) === 'passed_with_solution') revealSolution(ex);

  const hintBtn = $('hint');
  if (hintBtn) {
    const shown = () => state.exercises[ex.id]?.hints || 0;
    const draw = () => {
      $('hints').innerHTML = ex.hints.slice(0, shown()).map((h, i) => `<p class="hint"><b>Hint ${i + 1}:</b> ${esc(h)}</p>`).join('');
      hintBtn.textContent = shown() >= ex.hints.length ? '💡 No more hints' : `💡 Hint (${shown()}/${ex.hints.length})`;
      hintBtn.disabled = shown() >= ex.hints.length;
    };
    hintBtn.onclick = () => {
      const rec = state.exercises[ex.id] || (state.exercises[ex.id] = { status: 'not-started', attempts: [] });
      rec.hints = (rec.hints || 0) + 1;
      persist();
      draw();
    };
    draw();
  }

  let lastResult = null;
  mountTeacher(ex, () => code.value, () => lastResult);

  const busy = (on, text = '') => {
    $('run').disabled = $('submit').disabled = on;
    $('status').textContent = text;
  };
  const progress = (stage, dl) => { $('status').textContent = progressText(stage, dl); };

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
      msgs.push(...pg.awardPhaseBadges(state, curriculum));
    }
    persist();
    toast(msgs);
    busy(false);
    $('att').textContent = out.attemptNo;
    lastResult = res;
    renderResult(res, out);
    if (out.status === 'passed_with_solution') revealSolution(ex);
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

// ---- ask the teacher (Gemini, student's own key) --------------------------------

function mountTeacher(ex, getCode, getResult) {
  const box = $('teacher');
  const history = [];
  const draw = () => {
    if (!teacher.getKey()) {
      box.innerHTML = `<h2>🧑‍🏫 Ask the teacher (free)</h2>
        <p class="muted">Stuck? An AI teacher can guide you without giving away the answer. It needs a free Google key:
        open <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener">aistudio.google.com/app/apikey</a>, sign in, click "Create API key", and paste it here.
        The key stays on this computer only.</p>
        <input id="gkey" placeholder="Paste your Gemini API key" autocomplete="off"><p><button id="gsave">Save key</button></p>`;
      $('gsave').onclick = () => { teacher.setKey($('gkey').value); draw(); };
      return;
    }
    box.innerHTML = `<h2>🧑‍🏫 Ask the teacher</h2><div id="chat"></div>
      <textarea id="gq" rows="2" placeholder="What are you stuck on? (leave empty for a hint)"></textarea>
      <p class="row"><button id="gask">Ask</button><button id="gerr" class="alt">Explain my last error</button><button id="gdel" class="alt">Remove key</button><span id="gstat" class="muted"></span></p>`;
    const show = () => {
      $('chat').innerHTML = history.map((h) => `<div class="${h.role === 'user' ? 'me' : 'bot'}">${rich(h.role === 'user' ? h.shown : h.text)}</div>`).join('');
    };
    const send = async (question) => {
      $('gask').disabled = $('gerr').disabled = true;
      $('gstat').textContent = 'Thinking...';
      history.push({ role: 'user', shown: question || 'Please give me a hint.', text: teacher.buildUserMessage({ exercise: ex, code: getCode(), result: getResult(), question }) });
      show();
      try {
        history.push({ role: 'model', text: await teacher.ask(teacher.getKey(), history) });
      } catch (e) {
        history.pop();
        toast(e.message || String(e));
      }
      $('gstat').textContent = '';
      $('gask').disabled = $('gerr').disabled = false;
      $('gq').value = '';
      show();
    };
    $('gask').onclick = () => send($('gq').value.trim());
    $('gerr').onclick = () => send('Please explain my last error in simple words and tell me which line to check.');
    $('gdel').onclick = () => { teacher.setKey(''); draw(); };
    show();
  };
  draw();
}
