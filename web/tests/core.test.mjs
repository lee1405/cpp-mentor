// Run with: node --test web/tests
import test from 'node:test';
import assert from 'node:assert/strict';

import * as gm from '../js/gamify.js';
import * as store from '../js/store.js';
import * as pg from '../js/progress.js';
import { runTests } from '../js/runner.js';

const fresh = (today = '2026-03-10') => {
  gm.setToday(() => today);
  const s = store.defaultState();
  return s;
};

const curriculum = {
  days: [
    { day: 1, topics: [{ id: 't1', title: 'Hello', exercise_ids: ['e1'] }] },
    { day: 2, topics: [{ id: 't2', title: 'Vars', exercise_ids: [] }, { id: 't3', title: 'Cast', exercise_ids: ['e2'] }] },
  ],
};
const bank = {
  e1: { id: 'e1', language: 'c', tests: [{ name: 'a', input: '', expected: 'hi' }] },
  e2: { id: 'e2', language: 'c', tests: [] },
};

test('streak: consecutive day extends, same day is idempotent', () => {
  const s = fresh('2026-03-10');
  const g = gm.game(s);
  g.streak = 4; g.lastActive = '2026-03-09';
  gm.touchStreak(s);
  assert.equal(g.streak, 5);
  assert.deepEqual(gm.touchStreak(s), []);
  assert.equal(g.streak, 5);
});

test('streak: a freeze saves one missed day', () => {
  const s = fresh('2026-03-10');
  const g = gm.game(s);
  g.streak = 5; g.freezes = 1; g.lastActive = '2026-03-08';
  gm.touchStreak(s);
  assert.deepEqual([g.streak, g.freezes], [6, 0]);
});

test('streak: long gap resets and grants the comeback badge', () => {
  const s = fresh('2026-03-10');
  const g = gm.game(s);
  g.streak = 9; g.freezes = 2; g.lastActive = '2026-03-04';
  gm.touchStreak(s);
  assert.equal(g.streak, 1);
  assert.ok(g.badges.comeback);
});

test('streak: month boundary counts as consecutive', () => {
  const s = fresh('2026-03-01');
  const g = gm.game(s);
  g.streak = 2; g.lastActive = '2026-02-28';
  gm.touchStreak(s);
  assert.equal(g.streak, 3);
});

test('xp: level up message and first try pays more than a retry', () => {
  const s = fresh();
  assert.ok(gm.addXp(s, 'project_done').some((m) => m.includes('LEVEL UP')));
  assert.equal(gm.levelInfo(s.game.xp).level, 2);
  const a = fresh(); const b = fresh();
  gm.onExerciseResult(a, 'passed', 1);
  gm.onExerciseResult(b, 'passed', 2);
  assert.ok(a.game.xp > b.game.xp);
});

test('quests: bonus is given exactly once', () => {
  const s = fresh();
  for (const q of ['warmup', 'exercise', 'quiz', 'quiz']) gm.completeQuest(s, q);
  assert.equal(s.game.xp, gm.XP.quests_all);
});

test('review: a miss resets the box and marks the topic weak', () => {
  const s = fresh();
  gm.scheduleReview(s, 'c-pointers', true);
  gm.scheduleReview(s, 'c-pointers', true);
  assert.equal(s.reviews['c-pointers'].box, 2);
  gm.scheduleReview(s, 'c-pointers', false);
  assert.equal(s.reviews['c-pointers'].box, 0);
  assert.deepEqual(gm.weakTopics(s), ['c-pointers']);
  assert.equal(s.reviews['c-pointers'].due, '2026-03-11');
});

test('store: export then import round-trips; garbage is rejected', () => {
  const s = fresh();
  gm.addXp(s, 'topic_done');
  const back = store.parseImport(store.exportJson(s));
  assert.equal(back.game.xp, s.game.xp);
  assert.throws(() => store.parseImport('not json'), /not valid JSON/);
  assert.throws(() => store.parseImport('{"state":{}}'), /backup/);
});

test('store: load fills in missing fields from older saves', () => {
  const mem = { getItem: () => JSON.stringify({ currentDay: 3 }), setItem() {} };
  const s = store.load(mem);
  assert.equal(s.currentDay, 3);
  assert.equal(s.game.freezes, 1);
});

test('progress: attempts, solution reveal after 3 fails, and day completion', () => {
  const s = fresh();
  const fail = { compiled: true, passed: false, tests: [{ name: 'a', passed: false }] };
  const topic = curriculum.days[0].topics[0];
  assert.equal(pg.recordAttempt(s, bank.e1, fail, topic).status, 'failed');
  assert.equal(pg.recordAttempt(s, bank.e1, fail, topic).attemptsLeft, 1);
  assert.equal(pg.recordAttempt(s, bank.e1, fail, topic).status, 'passed_with_solution');
  assert.equal(pg.currentDay(s, curriculum), 2);
  assert.equal(pg.nextExercise(s, curriculum, bank).exercise.id, 'e2');
});

test('progress: a topic without exercises is finished by marking it done', () => {
  const s = fresh();
  const t2 = curriculum.days[1].topics[0];
  assert.ok(pg.markTopicDone(s, t2).some((m) => m.includes('XP')));
  assert.deepEqual(pg.markTopicDone(s, t2), []);
  assert.ok(pg.topicDone(s, t2));
});

test('runner: compares trimmed output, stops on a build error', async () => {
  const ok = { run: async (src, o) => ({ stdout: 'hi\n', exitCode: 0, trap: null }) };
  const ex = { language: 'c', tests: [{ name: 'a', input: '', expected: 'hi' }, { name: 'b', input: '', expected: 'no' }] };
  const r = await runTests(ok, ex, 'x');
  assert.deepEqual(r.tests.map((t) => t.passed), [true, false]);
  assert.equal(r.passed, false);

  const bad = { run: async () => { throw Object.assign(new Error('x'), { diagnostics: [{ line: 3, message: 'expected expression' }] }); } };
  const r2 = await runTests(bad, ex, 'x');
  assert.equal(r2.compiled, false);
  assert.match(r2.compileError, /line 3: expected expression/);
});

import * as act from '../js/activities.js';

test('activities: quiz XP is paid once; retry still counts for review', () => {
  const s = fresh();
  act.recordQuiz(s, 'c-loops', 2, 3);
  const xp = s.game.xp;
  assert.ok(xp > 0);
  act.recordQuiz(s, 'c-loops', 3, 3);
  assert.equal(s.game.xp, xp);
  assert.equal(s.topics['c-loops'].quiz.score, 3);
  assert.equal(s.reviews['c-loops'].box, 1);
});

test('activities: predict compares trimmed lines and pays once per puzzle', () => {
  const s = fresh();
  assert.equal(act.recordPredict(s, 't', 0, '3 1  \r\n', '3 1').correct, true);
  const xp = s.game.xp;
  assert.deepEqual(act.recordPredict(s, 't', 0, '3 1', '3 1').messages, []);
  assert.equal(s.game.xp, xp);
  assert.equal(act.recordPredict(s, 't', 1, 'nope', '3 1').correct, false);
});

test('activities: Bug Hunter badge needs 5 bugs; Oracle needs 10 predictions', () => {
  const s = fresh();
  for (let i = 0; i < 4; i++) act.recordBug(s, `b${i}`);
  assert.equal(s.game.badges.bug_hunter, undefined);
  act.recordBug(s, 'b4');
  assert.ok(s.game.badges.bug_hunter);
  for (let i = 0; i < 10; i++) act.recordPredict(s, 'p', i, 'x', 'x');
  assert.ok(s.game.badges.oracle);
});

test('progress: finishing every C Fundamentals topic awards the phase badge', () => {
  const s = fresh();
  const cur = { days: [{ day: 1, phase: 'C Fundamentals', topics: [{ id: 'a', title: 'A', exercise_ids: [] }] }] };
  assert.deepEqual(pg.awardPhaseBadges(s, cur), []);
  pg.markTopicDone(s, cur.days[0].topics[0]);
  assert.equal(pg.awardPhaseBadges(s, cur).length, 1);
  assert.deepEqual(pg.awardPhaseBadges(s, cur), []);
});

test('builder badges follow finished project topics', () => {
  const s = fresh();
  const cur = { days: [1, 2, 3].map((n) => ({ day: n, phase: 'X', topics: [{ id: `p${n}`, title: 'P', project: true, exercise_ids: [] }] })) };
  pg.markTopicDone(s, cur.days[0].topics[0]);
  pg.markTopicDone(s, cur.days[1].topics[0]);
  assert.equal(pg.awardPhaseBadges(s, cur).length, 0);
  pg.markTopicDone(s, cur.days[2].topics[0]);
  const names = pg.awardPhaseBadges(s, cur).join(' ');
  assert.match(names, /Builder/);
  assert.match(names, /Master Builder/);
});
