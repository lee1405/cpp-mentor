// Recording quiz / predict / bug-hunt results. XP is paid once per item so the
// activities can be replayed for practice without farming points.
import * as gm from './gamify.js';

const entry = (state, topicId) => (state.topics[topicId] ||= {});

export function recordQuiz(state, topicId, score, total) {
  const t = entry(state, topicId);
  const first = !t.quiz;
  const best = Math.max(score, t.quiz?.score ?? 0);
  t.quiz = { score: best, total, at: new Date().toISOString() };
  gm.scheduleReview(state, topicId, score === total);
  if (!first) return gm.touchStreak(state);
  return gm.onQuizResult(state, score, total);
}

export const normOut = (s) => String(s ?? '').replace(/\r/g, '').trim().split('\n').map((l) => l.trimEnd()).join('\n');

export function recordPredict(state, topicId, index, answer, expected) {
  const t = entry(state, topicId);
  const done = (t.predict ||= []);
  const correct = normOut(answer) === normOut(expected);
  if (!correct || done.includes(index)) return { correct, messages: [] };
  done.push(index);
  const messages = [...gm.addXp(state, 'predict_correct', null, 'predicted the output'), ...gm.touchStreak(state)];
  const total = Object.values(state.topics).reduce((n, x) => n + (x.predict || []).length, 0);
  const badge = total >= 10 && gm.awardBadge(state, 'oracle');
  if (badge) messages.push(badge);
  gm.scheduleReview(state, topicId, true);
  return { correct, messages };
}

export function recordBug(state, topicId) {
  const t = entry(state, topicId);
  if (t.bug) return [];
  t.bug = new Date().toISOString();
  const msgs = [...gm.addXp(state, 'bug_found', null, 'bug squashed'), ...gm.touchStreak(state)];
  const total = Object.values(state.topics).filter((x) => x.bug).length;
  const b = total >= 5 && gm.awardBadge(state, 'bug_hunter');
  if (b) msgs.push(b);
  return msgs;
}

// What the student has done in a topic, for the checklist.
export function topicProgress(state, topicId, lesson) {
  const t = state.topics[topicId] || {};
  return {
    quiz: !!t.quiz,
    predict: (t.predict || []).length,
    predictTotal: (lesson?.predict || []).length,
    bug: !!t.bug,
  };
}
