// Turns a snapshot into plain-language findings for parents. Pure functions.
import { daysBetween, addDays } from './gamify.js';

export function insights(s) {
  const today = s.today;
  const idle = s.lastActive ? daysBetween(s.lastActive, today) : null;
  const active = new Set(s.activeDays);
  const countActive = (from, to) => { let n = 0; for (let d = from; d <= to; d = addDays(d, 1)) n += active.has(d); return n; };
  const thisWeek = countActive(addDays(today, -6), today);
  const lastWeek = countActive(addDays(today, -13), addDays(today, -7));

  let status; let headline;
  if (idle === null) { status = 'not-started'; headline = `${s.name || 'Your child'} has not started yet.`; }
  else if (idle === 0) { status = 'on-track'; headline = `${s.name || 'Your child'} studied today.`; }
  else if (idle === 1) { status = 'on-track'; headline = `${s.name || 'Your child'} last studied yesterday.`; }
  else if (idle <= 3) { status = 'slipping'; headline = `No study for ${idle} days. A gentle nudge may help.`; }
  else { status = 'inactive'; headline = `No study for ${idle} days. Worth a friendly conversation.`; }

  // Plan: 1 curriculum day per day studied; compare days done with a 5-day-a-week pace.
  let pace = null;
  if (s.startedAt) {
    const weeks = Math.max(1, (daysBetween(s.startedAt, today) + 1) / 7);
    const expected = Math.round(weeks * 5);
    pace = { expected: Math.min(expected, s.totalDays), done: s.daysDone };
  }

  const notes = [];
  if (thisWeek > lastWeek) notes.push('More active days than last week. Momentum is building.');
  if (thisWeek < lastWeek && lastWeek > 0) notes.push('Fewer active days than last week.');
  if (s.exercises.withSolution > 0) notes.push(`${s.exercises.withSolution} exercise(s) needed the solution revealed. Normal at first; they are repeated later.`);
  if (s.weakTopics.length) notes.push(`Topics to revisit: ${s.weakTopics.join(', ')}.`);
  if (s.streak >= 7) notes.push(`${s.streak}-day streak. Praise for consistency works better than praise for results.`);

  return { status, headline, idle, thisWeek, lastWeek, pace, notes };
}
