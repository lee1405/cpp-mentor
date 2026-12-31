// Curriculum and exercise progress helpers (port of the relevant parts of
// cpp_mentor/state.py and teacher.py). Pure functions over `state`.
import * as gm from './gamify.js';

export const MAX_ATTEMPTS = 3;

export async function loadContent(base = './content/') {
  const [curriculum, exercises, lessons] = await Promise.all([
    fetch(base + 'curriculum.json').then((r) => r.json()),
    fetch(base + 'exercises.json').then((r) => r.json()),
    fetch(base + 'lessons.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]);
  const bank = Object.fromEntries(exercises.exercises.map((e) => [e.id, e]));
  return { curriculum, bank, lessons };
}

export const allTopics = (curriculum) => curriculum.days.flatMap((d) => d.topics.map((t) => ({ ...t, day: d.day })));
export const getDay = (curriculum, n) => curriculum.days.find((d) => d.day === n);

export function exerciseStatus(state, id) {
  return state.exercises[id]?.status || 'not-started';
}

const isPassed = (s) => s === 'passed' || s === 'passed_with_solution';

// A topic is complete when marked done, or when it has exercises and all are passed.
export function topicDone(state, topic) {
  if (state.topics[topic.id]?.status === 'completed') return true;
  const ids = topic.exercise_ids || [];
  return ids.length > 0 && ids.every((id) => isPassed(exerciseStatus(state, id)));
}

export function dayStatus(state, curriculum, day) {
  const d = getDay(curriculum, day);
  const done = d.topics.every((t) => topicDone(state, t));
  return done ? 'done' : (day === currentDay(state, curriculum) ? 'current' : 'todo');
}

// The learner's day is the first day that still has an unfinished topic.
export function currentDay(state, curriculum) {
  const d = curriculum.days.find((x) => x.topics.some((t) => !topicDone(state, t)));
  return d ? d.day : curriculum.days.length;
}

// Next exercise to practise: the first unpassed exercise from today's topics onward.
export function nextExercise(state, curriculum, bank) {
  const start = currentDay(state, curriculum);
  for (const d of curriculum.days.filter((x) => x.day >= start)) {
    for (const t of d.topics) {
      for (const id of t.exercise_ids || []) {
        if (bank[id] && !isPassed(exerciseStatus(state, id))) return { exercise: bank[id], topic: t, day: d.day };
      }
    }
  }
  return null;
}

export function topicForExercise(curriculum, id) {
  return allTopics(curriculum).find((t) => (t.exercise_ids || []).includes(id)) || null;
}

export function markTopicDone(state, topic) {
  const entry = state.topics[topic.id] || (state.topics[topic.id] = {});
  if (entry.status === 'completed') return [];
  entry.status = 'completed';
  entry.completedAt = new Date().toISOString();
  gm.scheduleReview(state, topic.id, true);
  return gm.addXp(state, 'topic_done', null, topic.title);
}

// Record a submission. `result` is the output of runner.runTests.
// Returns { status, attemptNo, attemptsLeft, messages }.
export function recordAttempt(state, exercise, result, topic = null) {
  const ex = state.exercises[exercise.id] || (state.exercises[exercise.id] = { status: 'not-started', attempts: [] });
  const prior = ex.attempts.length;
  let status;
  if (result.passed) status = 'passed';
  else if (prior + 1 >= MAX_ATTEMPTS) status = 'passed_with_solution';
  else status = 'failed';

  ex.attempts.push({
    at: new Date().toISOString(),
    compiled: result.compiled,
    passed: result.passed,
    passedWithSolution: status === 'passed_with_solution',
    tests: result.tests.map(({ name, passed }) => ({ name, passed })),
  });
  ex.status = status === 'failed' ? 'in-progress' : status;

  const messages = gm.onExerciseResult(state, status, prior + 1);
  if (topic) gm.scheduleReview(state, topic.id, status === 'passed');
  return { status, attemptNo: prior + 1, attemptsLeft: Math.max(0, MAX_ATTEMPTS - prior - 1), messages };
}

const PHASE_BADGES = { 'C Fundamentals': 'phase_1', 'C++ Core': 'phase_2' };

export function awardPhaseBadges(state, curriculum) {
  const msgs = [];
  for (const [phase, key] of Object.entries(PHASE_BADGES)) {
    const days = curriculum.days.filter((d) => d.phase === phase);
    if (days.length && days.every((d) => d.topics.every((t) => topicDone(state, t)))) {
      const m = gm.awardBadge(state, key);
      if (m) msgs.push(m);
    }
  }
  const projects = curriculum.days.flatMap((d) => d.topics).filter((t) => t.project);
  const finished = projects.filter((t) => topicDone(state, t)).length;
  for (const [ok, key] of [[finished >= 3, 'builder'], [projects.length > 0 && finished === projects.length, 'master_builder']]) {
    const m = ok && gm.awardBadge(state, key);
    if (m) msgs.push(m);
  }
  return msgs;
}
