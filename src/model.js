// @ts-check
// Pure app logic: dates, day records, totals, streaks. No DOM, no I/O —
// everything here is covered by tests/model.test.js (run `npm test`).

/**
 * @typedef {{ count: number, times: string[], goal?: number }} Day
 * @typedef {{ version: number, goal: number, sound: boolean, pinned: boolean, days: Record<string, Day> }} State
 */

export const GOAL_MIN = 1;
export const GOAL_MAX = 500;
export const MILESTONES = [10, 25, 50, 100, 250, 500, 750, 1000, 1500, 2000, 2500, 5000, 7500, 10000];

/** @returns {State} */
export function defaultState() {
  return { version: 1, goal: 10, sound: true, pinned: false, days: {} };
}

/* ---------- dates (always local time = the Windows clock) ---------- */

/** @param {number} n */
export const pad = (n) => String(n).padStart(2, '0');

/** Local calendar date as `YYYY-MM-DD`. @param {Date} d */
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** @param {string} key */
export function parseDayKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** True only for real calendar dates like `2026-02-28` (not `2026-02-30`). @param {unknown} key */
export function isDayKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  return dayKey(parseDayKey(key)) === key;
}

/** @param {Date} d @param {number} n */
export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** Monday of the week containing `d`. @param {Date} d */
export const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));

const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** e.g. `SUN 22 NOV`. @param {Date} d */
export const dayLabel = (d) => `${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;

/* ---------- reading state ---------- */

/** @param {State} s @param {string} key */
export const countOf = (s, key) => (s.days[key] ? s.days[key].count : 0);

/** The goal that applied on `key` (falls back to the current goal). @param {State} s @param {string} key */
export const goalOf = (s, key) => (s.days[key] && s.days[key].goal) || s.goal;

/** @param {State} s */
export const total = (s) => Object.values(s.days).reduce((sum, d) => sum + d.count, 0);

/** Highest single-day count, ignoring `skipKey` (pass null to include every day). @param {State} s @param {string | null} skipKey */
export function bestExcept(s, skipKey) {
  let best = 0;
  for (const [k, d] of Object.entries(s.days)) if (k !== skipKey && d.count > best) best = d.count;
  return best;
}

/** @param {State} s @param {string} key */
export const goalMet = (s, key) => countOf(s, key) > 0 && countOf(s, key) >= goalOf(s, key);

/**
 * Consecutive days that hit their goal, ending today (if met) or yesterday.
 * `todayMet` = false with streak > 0 means the streak is "at risk".
 * @param {State} s @param {string} today
 */
export function streakInfo(s, today) {
  const todayMet = goalMet(s, today);
  let streak = todayMet ? 1 : 0;
  let d = addDays(parseDayKey(today), -1);
  while (goalMet(s, dayKey(d))) {
    streak++;
    d = addDays(d, -1);
  }
  return { streak, todayMet };
}

/** Sum of the Monday–Sunday week containing `today`. @param {State} s @param {string} today */
export function weekTotal(s, today) {
  const mon = mondayOf(parseDayKey(today));
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += countOf(s, dayKey(addDays(mon, i)));
  return sum;
}

/** Average per day over the last `n` days including today. @param {State} s @param {string} today @param {number} n */
export function averageLastDays(s, today, n) {
  const t = parseDayKey(today);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += countOf(s, dayKey(addDays(t, -i)));
  return sum / n;
}

/** Today's numbers for the main card. @param {State} s @param {string} today */
export function progress(s, today) {
  const count = countOf(s, today);
  const goal = goalOf(s, today);
  return { count, goal, done: count >= goal, pct: Math.round((count / goal) * 100) };
}

/** Heatmap shade 0–4: none, under half, under goal, goal, 150%+. @param {number} count @param {number} goal */
export function heatLevel(count, goal) {
  if (count === 0) return 0;
  const r = count / goal;
  return r < 0.5 ? 1 : r < 1 ? 2 : r < 1.5 ? 3 : 4;
}

/** First day (a Monday) of a heatmap that shows `weeks` weeks ending with this week. @param {string} today @param {number} weeks */
export const heatmapStart = (today, weeks) => addDays(mondayOf(parseDayKey(today)), -(weeks - 1) * 7);

/** The all-time milestone crossed going from `before` to `after`, if any. @param {number} before @param {number} after */
export const milestoneCrossed = (before, after) => MILESTONES.find((m) => before < m && after >= m);

/* ---------- changing state ---------- */

/**
 * Add `delta` to a day's count. Today's entries get a timestamp, and every day
 * remembers the goal that applied, so changing the goal later never rewrites history.
 * Returns false when nothing changed (e.g. removing from an empty day).
 * @param {State} s @param {string} key @param {number} delta @param {string} today @param {string} nowIso
 */
export function changeDay(s, key, delta, today, nowIso) {
  const existing = s.days[key];
  if (!existing && delta <= 0) return false;
  const day = existing || (s.days[key] = { count: 0, times: [] });
  const before = day.count;
  day.count = Math.max(0, day.count + delta);
  if (key === today) {
    day.goal = s.goal;
    for (let i = 0; i < delta; i++) day.times.push(nowIso);
  } else if (!day.goal) {
    day.goal = s.goal;
  }
  if (day.times.length > day.count) day.times.length = day.count;
  if (day.count === 0) delete s.days[key];
  return day.count !== before;
}

/** Set the daily goal (clamped); today's record follows it. @param {State} s @param {number} value @param {string} today */
export function setGoal(s, value, today) {
  s.goal = Math.max(GOAL_MIN, Math.min(GOAL_MAX, Math.round(value)));
  if (s.days[today]) s.days[today].goal = s.goal;
  return s.goal;
}

/**
 * Older files can have days without a goal. Pin them to the current goal once,
 * so later goal changes can't silently rewrite those days' streaks and colors.
 * Returns how many days were pinned.
 * @param {State} s
 */
export function pinMissingGoals(s) {
  let pinned = 0;
  for (const d of Object.values(s.days)) {
    if (!d.goal) { d.goal = s.goal; pinned++; }
  }
  return pinned;
}

/** Minimal shape check for data coming from disk. @param {any} d @returns {d is State} */
export function looksLikeState(d) {
  return !!d && typeof d === 'object' && typeof d.goal === 'number' && !!d.days && typeof d.days === 'object';
}
