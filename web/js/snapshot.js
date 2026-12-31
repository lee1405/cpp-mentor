// What the parent report may contain. Deliberately no code, no chat, no free text from
// the student: only progress numbers. The student sees exactly this before sharing.
import * as gm from './gamify.js';
import * as pg from './progress.js';

export function buildSnapshot(state, curriculum, name = '') {
  const g = gm.game(state);
  const topics = pg.allTopics(curriculum);
  const byId = Object.fromEntries(topics.map((t) => [t.id, t]));
  const day = pg.currentDay(state, curriculum);
  const next = pg.getDay(curriculum, day).topics.find((t) => !pg.topicDone(state, t));
  const exs = Object.values(state.exercises || {});
  const lv = gm.levelInfo(g.xp);
  const today = gm.today();

  const last30 = [];
  for (let i = 29; i >= 0; i--) {
    const d = gm.addDays(today, -i);
    last30.push([d, g.daily?.[d] || 0]);
  }

  return {
    v: 1,
    name: String(name).slice(0, 40),
    today,
    startedAt: g.activeDays[0] || null,
    lastActive: g.lastActive,
    level: lv.level,
    levelTitle: lv.title,
    xp: g.xp,
    streak: g.streak,
    bestStreak: g.bestStreak,
    activeDays: g.activeDays.slice(-120),
    last30,
    currentDay: day,
    totalDays: curriculum.days.length,
    daysDone: curriculum.days.filter((d) => pg.dayStatus(state, curriculum, d.day) === 'done').length,
    topicsDone: topics.filter((t) => pg.topicDone(state, t)).length,
    totalTopics: topics.length,
    upNext: next ? next.title : null,
    badges: Object.keys(g.badges).map((k) => gm.BADGES[k]?.[0]).filter(Boolean),
    weakTopics: gm.weakTopics(state).map((id) => byId[id]?.title).filter(Boolean).slice(0, 5),
    exercises: {
      passed: exs.filter((e) => e.status === 'passed').length,
      withSolution: exs.filter((e) => e.status === 'passed_with_solution').length,
      attempts: exs.reduce((n, e) => n + (e.attempts?.length || 0), 0),
    },
  };
}
