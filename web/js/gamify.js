// Motivation engine (port of cpp_mentor/gamify.py): XP, levels, daily streak with
// freezes, badges, daily quests and Leitner spaced-repetition scheduling.
// Rewards are only given for verified learning, never for time spent.
// All functions mutate a plain JSON `state` object so it can live in localStorage.

export const XP = {
  warmup_correct: 5,
  warmup_done: 10,
  exercise_first_try: 75,
  exercise_pass: 50,
  exercise_with_solution: 10,
  quiz_correct: 10,
  quiz_perfect: 20,
  predict_correct: 15,
  bug_found: 25,
  review_correct: 8,
  project_done: 150,
  topic_done: 20,
  quests_all: 40,
};

export const LEVELS = [
  [0, 'Hello World Rookie'],
  [100, 'Semicolon Hunter'],
  [300, 'Pointer Apprentice'],
  [650, 'Segfault Survivor'],
  [1100, 'Memory Manager'],
  [1700, 'Template Wrangler'],
  [2500, 'STL Ninja'],
  [3500, 'Algorithm Architect'],
  [5000, 'Systems Hacker'],
  [7000, 'C++ Master'],
];

export const BADGES = {
  first_pass: ['First Blood', 'Passed your first exercise'],
  first_try: ['Clean Shot', 'Passed an exercise on the first try'],
  streak_3: ['On a Roll', '3-day streak'],
  streak_7: ['Week Warrior', '7-day streak'],
  streak_30: ['Unstoppable', '30-day streak'],
  bug_hunter: ['Bug Hunter', 'Found 5 bugs'],
  builder: ['Builder', 'Finished 3 projects'],
  master_builder: ['Master Builder', 'Finished all projects'],
  oracle: ['Compiler Oracle', 'Predicted 10 outputs correctly'],
  perfect_quiz: ['Perfectionist', 'Scored 100% on a quiz'],
  comeback: ['Comeback Kid', 'Returned after 3+ days away'],
  project: ['Maker', 'Finished a project quest'],
  phase_1: ['C Graduate', 'Finished the C Fundamentals phase'],
  phase_2: ['C++ Graduate', 'Finished the C++ Core phase'],
  xp_1000: ['Four Digits', 'Reached 1000 XP'],
};

// Days until the next review after each successful recall (Leitner boxes).
export const REVIEW_INTERVALS = [1, 3, 7, 14, 30];

export const DAILY_QUESTS = [
  ['warmup', 'Do the warm-up'],
  ['exercise', 'Pass one coding exercise'],
  ['quiz', 'Finish a quiz or puzzle'],
];

// ---- clock (injectable for tests) -----------------------------------------

let todayFn = () => new Date().toLocaleDateString('sv'); // local date, YYYY-MM-DD
export function setToday(fn) { todayFn = fn; }
export const today = () => todayFn();

const dayNumber = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000);
export const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);
export function addDays(iso, n) {
  return new Date((dayNumber(iso) + n) * 86400000).toISOString().slice(0, 10);
}
const nowIso = () => new Date().toISOString();

// ---- state ----------------------------------------------------------------

export function defaultGame() {
  return {
    xp: 0,
    streak: 0,
    bestStreak: 0,
    lastActive: null,
    freezes: 1,
    badges: {},
    counters: { bugs: 0, predictions: 0 },
    activeDays: [],
    daily: {},
    quests: { date: null, done: [] },
    log: [],
  };
}

export function game(state) {
  if (!state.game) state.game = defaultGame();
  else for (const [k, v] of Object.entries(defaultGame())) if (!(k in state.game)) state.game[k] = v;
  state.reviews = state.reviews || {};
  return state.game;
}

export function levelInfo(xp) {
  let idx = 0;
  LEVELS.forEach(([need], i) => { if (xp >= need) idx = i; });
  const cur = LEVELS[idx][0];
  const next = idx + 1 < LEVELS.length ? LEVELS[idx + 1][0] : null;
  return {
    level: idx + 1,
    title: LEVELS[idx][1],
    xp,
    nextAt: next,
    progress: next === null ? 1 : (xp - cur) / (next - cur),
  };
}

export function awardBadge(state, key) {
  const g = game(state);
  if (g.badges[key] || !BADGES[key]) return null;
  g.badges[key] = nowIso();
  const [name, desc] = BADGES[key];
  return `BADGE UNLOCKED: ${name} - ${desc}`;
}

export function addXp(state, kind, amount = null, note = '') {
  const g = game(state);
  const amt = amount === null ? XP[kind] : amount;
  if (!(amt > 0)) return [];
  const before = levelInfo(g.xp).level;
  g.xp += amt;
  g.log.push({ at: nowIso(), kind, xp: amt, note });
  g.log = g.log.slice(-200);
  g.daily[today()] = (g.daily[today()] || 0) + amt;
  const keep = Object.keys(g.daily).sort().slice(-120);
  g.daily = Object.fromEntries(keep.map((k) => [k, g.daily[k]]));
  const msgs = [`+${amt} XP` + (note ? ` (${note})` : '')];
  const after = levelInfo(g.xp);
  if (after.level > before) msgs.push(`LEVEL UP! You are now level ${after.level}: ${after.title}`);
  if (g.xp >= 1000) { const b = awardBadge(state, 'xp_1000'); if (b) msgs.push(b); }
  return msgs;
}

// Call once per active day: handles streak, freezes and comebacks.
export function touchStreak(state) {
  const g = game(state);
  const t = today();
  if (g.lastActive === t) return [];
  const msgs = [];
  if (g.lastActive === null) {
    g.streak = 1;
  } else {
    const gap = daysBetween(g.lastActive, t);
    if (gap === 1) {
      g.streak += 1;
    } else {
      const missed = gap - 1;
      if (missed <= g.freezes && g.streak > 0) {
        g.freezes -= missed;
        g.streak += 1;
        msgs.push(`Streak freeze used on ${missed} missed day(s). Streak saved!`);
      } else {
        if (g.streak >= 3) msgs.push(`Your ${g.streak}-day streak ended. Start a new one today!`);
        g.streak = 1;
      }
      if (gap >= 4) { const b = awardBadge(state, 'comeback'); if (b) msgs.push(b); }
    }
  }
  g.lastActive = t;
  if (!g.activeDays.includes(t)) g.activeDays.push(t);
  g.bestStreak = Math.max(g.bestStreak, g.streak);
  if (g.streak % 7 === 0 && g.freezes < 2) {
    g.freezes += 1;
    msgs.push('You earned a streak freeze!');
  }
  for (const n of [3, 7, 30]) {
    if (g.streak >= n) { const b = awardBadge(state, `streak_${n}`); if (b) msgs.push(b); }
  }
  msgs.push(`Streak: ${g.streak} day(s)`);
  return msgs;
}

export function completeQuest(state, quest) {
  const g = game(state);
  const q = g.quests;
  if (q.date !== today()) { q.date = today(); q.done = []; }
  if (q.done.includes(quest)) return [];
  q.done.push(quest);
  const label = DAILY_QUESTS.find(([k]) => k === quest)[1];
  const msgs = [`Quest complete: ${label}`];
  if (q.done.length === DAILY_QUESTS.length) {
    msgs.push('ALL DAILY QUESTS DONE!');
    msgs.push(...addXp(state, 'quests_all', null, 'daily quests'));
  }
  return msgs;
}

export function questBoard(state) {
  const g = game(state);
  const done = g.quests.date === today() ? g.quests.done : [];
  return DAILY_QUESTS.map(([key, label]) => ({ key, label, done: done.includes(key) }));
}

export function onExerciseResult(state, status, attemptNo) {
  const msgs = [];
  if (status === 'passed') {
    const first = attemptNo === 1;
    msgs.push(...addXp(state, first ? 'exercise_first_try' : 'exercise_pass',
      null, first ? 'first try!' : 'exercise passed'));
    for (const b of ['first_pass', first ? 'first_try' : null]) {
      const m = b && awardBadge(state, b);
      if (m) msgs.push(m);
    }
    msgs.push(...completeQuest(state, 'exercise'));
  } else if (status === 'passed_with_solution') {
    msgs.push(...addXp(state, 'exercise_with_solution', null, 'study the solution'));
  }
  msgs.push(...touchStreak(state));
  return msgs;
}

export function onQuizResult(state, score, total) {
  const msgs = addXp(state, 'quiz_correct', XP.quiz_correct * score, `${score}/${total}`);
  if (total && score === total) {
    msgs.push(...addXp(state, 'quiz_perfect', null, 'perfect score'));
    const m = awardBadge(state, 'perfect_quiz');
    if (m) msgs.push(m);
  }
  msgs.push(...completeQuest(state, 'quiz'));
  msgs.push(...touchStreak(state));
  return msgs;
}

// ---- spaced repetition ------------------------------------------------------

export function scheduleReview(state, topicId, correct) {
  game(state);
  const r = state.reviews[topicId] || (state.reviews[topicId] = { box: 0, due: today(), misses: 0 });
  if (correct) {
    r.box = Math.min(r.box + 1, REVIEW_INTERVALS.length - 1);
  } else {
    r.box = 0;
    r.misses += 1;
  }
  r.due = addDays(today(), REVIEW_INTERVALS[r.box]);
}

// Topic ids due for review, most-missed first.
export function dueReviews(state) {
  game(state);
  return Object.entries(state.reviews)
    .filter(([, r]) => (r.due || today()) <= today())
    .sort((a, b) => (b[1].misses || 0) - (a[1].misses || 0))
    .map(([id]) => id);
}

export function weakTopics(state, limit = 3) {
  game(state);
  return Object.entries(state.reviews)
    .filter(([, r]) => (r.misses || 0) > 0)
    .sort((a, b) => b[1].misses - a[1].misses)
    .slice(0, limit)
    .map(([id]) => id);
}

export function daysSinceActive(state) {
  const last = game(state).lastActive;
  return last ? daysBetween(last, today()) : null;
}
