// @ts-check
// Pure app logic: dates, trackers, entries, totals, streaks. No DOM, no I/O —
// covered by tests/model.test.js (run `npm test`).
//
// Data format v2 (spec: docs/design-multi-trackers.md): the file holds a list of
// trackers; each tracker keeps its own days, and each day is a list of entries
// (one per +1). Totals are always calculated from entries, never stored.

/**
 * @typedef {{ cents: number, currency: string }} Orig   an amount as typed, in another currency than the tracker's
 * @typedef {{ at?: string, v: number, cents?: number, orig?: Orig, sec?: number, session?: boolean, manual?: boolean, name?: string }} Entry
 *   v = amount added (the tracker's step, usually 1); cents / sec come with money / focus.
 *   orig = what was typed, when it was in another currency (cents holds it converted: see rates.js).
 *   session = this +1 was a focus session (sec only when its time was logged).
 *   name = the name the user gave this +1 (one line, see cleanEntryName), when they gave one.
 *   Older files may hold time-only entries (v: 0 with sec); they're read but no longer made.
 * @typedef {{ goal: number | null, events: Entry[] }} Day   goal = the goal that applied that day
 * @typedef {{ from: number | null, to: number | null }} GoalChange   the goal at the start and end of the day it was changed
 * @typedef {{ enabled: boolean, rateCents: number, currency: string, askEachTime: boolean }} MoneySettings
 * @typedef {{ enabled: boolean, minutes: number, logTime: boolean }} FocusSettings
 * @typedef {'off' | 'optional' | 'always'} EntryNames   whether a +1 can get a name: never / where there's
 *   a box anyway (LOG +1, END SESSION, the amount box) / every +1 asks
 *   logTime = SAVE +1 also records the session's length: the default that the END SESSION and LOG +1 boxes start
 *   from (ticking them changes only that +1) and that the mini timer / notification follow; set only in the editor
 * @typedef {{
 *   id: string, name: string, color: string, archived: boolean, createdAt: string,
 *   unit: string, step: number, goal: number | null,
 *   money: MoneySettings, focus: FocusSettings, entryNames: EntryNames, days: Record<string, Day>,
 *   goalChanges: Record<string, GoalChange>, group: string | null
 * }} Tracker
 *   goalChanges = days the goal was changed (net change that day; shown as ▲/▼ on the heatmap)
 *   group = the tab group it's in (an id from State.groups), or null
 * @typedef {{ id: string, name: string, last: string | null }} Group   a tab group (groups.js); last = the member used last
 * @typedef {'ask' | 'quit' | 'tray'} CloseAction what the title bar's X does ('ask' = not chosen yet)
 * @typedef {{ sound: boolean, pinned: boolean, activeTrackerId: string, currency: string, closeAction: CloseAction, statsFolded: boolean, rates: import('./rates.js').Rates | null, openGroup: string | null }} Settings
 *   openGroup = the one unfolded tab group, or null
 * @typedef {{ version: 2, settings: Settings, trackers: Tracker[], groups: Group[], timer: null | import('./timer.js').Timer }} State
 *   groups = tab groups; their members sit next to each other in `trackers` (see groups.js)
 */

export const VERSION = 2;
export const GOAL_MIN = 1;
export const GOAL_MAX = 100000;
export const COLORS = ['green', 'cyan', 'magenta', 'orange', 'amber', 'white'];
/** @type {EntryNames[]} */
export const NAME_MODES = ['off', 'optional', 'always'];
/** Longest name a +1 can have. */
export const ENTRY_NAME_MAX = 40;
const MILESTONES = [10, 25, 50, 100, 250, 500, 750, 1000, 1500, 2000, 2500, 5000, 7500, 10000];

/* ---------- dates (always local time = the Windows clock) ---------- */

/** @param {number} n */
const pad = (n) => String(n).padStart(2, '0');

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

/* ---------- state ---------- */

/** The tracker shown on screen (falls back to the first non-archived one). @param {State} s */
export function activeTracker(s) {
  return (
    s.trackers.find((t) => t.id === s.settings.activeTrackerId && !t.archived) ||
    s.trackers.find((t) => !t.archived) ||
    s.trackers[0]
  );
}

/* ---------- reading a tracker ---------- */

/** @param {Day | undefined} day */
const sumDay = (day) => (day ? day.events.reduce((sum, e) => sum + e.v, 0) : 0);

/** Total amount logged on a day (sum of entries). @param {Tracker} t @param {string} key */
export const countOf = (t, key) => sumDay(t.days[key]);

/** Number of +1 entries on a day. @param {Tracker} t @param {string} key */
export const entriesOf = (t, key) => (t.days[key] ? t.days[key].events.length : 0);

/** The goal that applied on `key` (today and empty days use the current goal). null = no goal. @param {Tracker} t @param {string} key */
export const goalOf = (t, key) => (t.days[key] ? t.days[key].goal : t.goal);

/** @param {Tracker} t */
export const total = (t) => Object.values(t.days).reduce((sum, d) => sum + sumDay(d), 0);

/** Highest single-day total, ignoring `skipKey` (null = include every day). @param {Tracker} t @param {string | null} skipKey */
export function bestExcept(t, skipKey) {
  let best = 0;
  for (const [k, d] of Object.entries(t.days)) {
    const n = sumDay(d);
    if (k !== skipKey && n > best) best = n;
  }
  return best;
}

/** A day counts for the streak if it reached its goal — or, with no goal, had any entry. @param {Tracker} t @param {string} key */
export function goalMet(t, key) {
  const n = countOf(t, key);
  const goal = goalOf(t, key);
  return n > 0 && (goal === null || n >= goal);
}

/**
 * Consecutive qualifying days, ending today (if met) or yesterday.
 * `todayMet` = false with streak > 0 means the streak is "at risk".
 * @param {Tracker} t @param {string} today
 */
export function streakInfo(t, today) {
  const todayMet = goalMet(t, today);
  let streak = todayMet ? 1 : 0;
  let d = addDays(parseDayKey(today), -1);
  while (goalMet(t, dayKey(d))) {
    streak++;
    d = addDays(d, -1);
  }
  return { streak, todayMet };
}

/** Sum of the Monday–Sunday week containing `today`. @param {Tracker} t @param {string} today */
export function weekTotal(t, today) {
  const mon = mondayOf(parseDayKey(today));
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += countOf(t, dayKey(addDays(mon, i)));
  return sum;
}

/** Average per day over the last `n` days including today. @param {Tracker} t @param {string} today @param {number} n */
export function averageLastDays(t, today, n) {
  const d = parseDayKey(today);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += countOf(t, dayKey(addDays(d, -i)));
  return sum / n;
}

/** Today's numbers for the main card. With no goal, done is always false and pct is null. @param {Tracker} t @param {string} today */
export function progress(t, today) {
  const count = countOf(t, today);
  const goal = goalOf(t, today);
  if (goal === null) return { count, goal, done: false, pct: null };
  return { count, goal, done: count >= goal, pct: Math.round((count / goal) * 100) };
}

/**
 * How many stripes of the card's loading bar are lit. Rounds down, so the bar is only
 * full at the goal, but one +1 always lights at least one stripe. 0 with no goal.
 * @param {number} count @param {number | null} goal @param {number} stripes
 */
export function barLit(count, goal, stripes) {
  if (goal === null || goal <= 0 || count <= 0 || stripes <= 0) return 0;
  if (count >= goal) return stripes;
  return Math.max(1, Math.floor((stripes * count) / goal));
}

/** What a tab shows: pct is capped at 100 (null with no goal); done = goal reached. @param {Tracker} t @param {string} today */
export function tabProgress(t, today) {
  const { count, goal, done, pct } = progress(t, today);
  return { count, goal, done, pct: pct === null ? null : Math.min(100, pct) };
}

/**
 * Order in which a heatmap day's n×n mini-grid fills, as [row, col]: first the
 * "dark" squares of a chessboard (row + col even) swept diagonally from the
 * top-left, then the opposite squares from the bottom row up (left to right
 * within a row), until it's full.
 * For 3×3: corners + centre first (an X), then bottom edge, middle sides, top edge.
 * @param {number} n
 * @returns {[number, number][]}
 */
export function checkerOrder(n) {
  /** @type {[number, number][]} */
  const even = [];
  /** @type {[number, number][]} */
  const odd = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) ((r + c) % 2 ? odd : even).push([r, c]);
  even.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]) || a[0] - b[0]);
  odd.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  return [...even, ...odd];
}

/**
 * How full a heatmap day is: `lit` mini-squares out of `steps`. Below the goal
 * it's 1…steps−1 (one entry always shows, only the goal makes it solid);
 * at the goal it's `solid`; at 150%+ also `super`. With no goal, any entry is solid.
 * @param {number} count @param {number | null} goal @param {number} [steps]
 */
export function dayFill(count, goal, steps = 9) {
  if (count <= 0) return { lit: 0, solid: false, super: false };
  if (goal === null) return { lit: steps, solid: true, super: false };
  const r = count / goal;
  if (r >= 1) return { lit: steps, solid: true, super: r >= 1.5 };
  return { lit: Math.min(steps - 1, Math.max(1, Math.ceil(steps * r))), solid: false, super: false };
}

/** First day (a Monday) of a heatmap showing `weeks` weeks ending with this week. @param {string} today @param {number} weeks */
export const heatmapStart = (today, weeks) => addDays(mondayOf(parseDayKey(today)), -(weeks - 1) * 7);

/**
 * The highest all-time milestone crossed going from `before` to `after`, if any
 * (a big step like +250 ml can pass several at once).
 * @param {number} before @param {number} after
 */
export const milestoneCrossed = (before, after) => MILESTONES.filter((m) => before < m && after >= m).at(-1);

/* ---------- changing a tracker ---------- */

/** @param {Tracker} t @param {string} key */
function ensureDay(t, key) {
  return t.days[key] || (t.days[key] = { goal: t.goal, events: [] });
}

/**
 * Log one entry (the tracker's step) on a day. Today's day follows the current
 * goal; a past day keeps the goal it was created with, so later goal changes
 * never rewrite history. `manual` marks entries added by editing a past day.
 * With money on, the entry also records what it earned: `opts.cents` (an amount
 * typed for this +1) or else the tracker's rate. Each entry keeps its own amount,
 * so changing the rate later never rewrites past earnings. `opts.orig` goes with
 * `opts.cents` when the amount was typed in another currency.
 * A focus session marks the entry `session` and, if its time is logged, adds `sec`.
 * `opts.at` (an ISO timestamp) stamps the entry with another time than `nowIso`: a +1
 * logged by hand for earlier today. It goes to the end of the day's entries all the same.
 * `opts.name` names the entry (cleaned with cleanEntryName; a blank one is left out).
 * @param {Tracker} t @param {string} key @param {string} today @param {string} nowIso
 * @param {{ manual?: boolean, cents?: number, orig?: Orig, sec?: number, session?: boolean, at?: string, name?: string }} [opts]
 * @returns {Entry}
 */
export function addEntry(t, key, today, nowIso, opts = {}) {
  const day = ensureDay(t, key);
  if (key === today) day.goal = t.goal;
  /** @type {Entry} */
  const entry = { at: opts.at ?? nowIso, v: t.step };
  if (t.money.enabled) entry.cents = Math.max(0, Math.round(opts.cents ?? t.money.rateCents));
  if (t.money.enabled && opts.orig) entry.orig = opts.orig;
  if (opts.sec && opts.sec > 0) entry.sec = Math.round(opts.sec);
  if (opts.session) entry.session = true;
  if (opts.manual) entry.manual = true;
  const name = cleanEntryName(opts.name);
  if (name) entry.name = name;
  day.events.push(entry);
  return entry;
}

/* ---------- names on entries ---------- */

/**
 * A +1's name as it's kept: one line, spaces collapsed, trimmed, at most ENTRY_NAME_MAX
 * characters. Undefined for anything blank or not a string.
 * @param {unknown} s @returns {string | undefined}
 */
export function cleanEntryName(s) {
  if (typeof s !== 'string') return undefined;
  const clean = [...s.replace(/\s+/g, ' ').trim()].slice(0, ENTRY_NAME_MAX).join('').trim();
  return clean || undefined;
}

/**
 * The tracker's names used lately, newest first, each once (case-insensitive): the
 * suggestions in a NAME field. @param {Tracker} t @param {number} [limit]
 */
export function recentEntryNames(t, limit = 8) {
  /** @type {string[]} */
  const out = [];
  const seen = new Set();
  const keys = Object.keys(t.days).sort().reverse();
  for (const k of keys) {
    const events = t.days[k].events;
    for (let i = events.length - 1; i >= 0; i--) {
      const name = events[i].name;
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push(name);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/* ---------- money (amounts in integer cents) ---------- */

/** @param {Day | undefined} day */
const centsOfDay = (day) => (day ? day.events.reduce((sum, e) => sum + (e.cents || 0), 0) : 0);

/** Earned on one day. @param {Tracker} t @param {string} key */
export const earnedOn = (t, key) => centsOfDay(t.days[key]);

/** Earned in the Monday–Sunday week containing `today`. @param {Tracker} t @param {string} today */
export function earnedWeek(t, today) {
  const mon = mondayOf(parseDayKey(today));
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += earnedOn(t, dayKey(addDays(mon, i)));
  return sum;
}

/** Earned all-time. @param {Tracker} t */
export const earnedTotal = (t) => Object.values(t.days).reduce((sum, d) => sum + centsOfDay(d), 0);

/**
 * What entries earned as typed: one total per currency, the tracker's own first.
 * @param {Tracker} t @param {Entry[]} events @returns {Orig[]}
 */
function typedTotals(t, events) {
  const home = t.money.currency;
  const sums = new Map([[home, 0]]);
  for (const e of events) {
    const { cents, currency } = e.orig ?? { cents: e.cents || 0, currency: home };
    sums.set(currency, (sums.get(currency) || 0) + cents);
  }
  return [...sums].filter(([, cents]) => cents > 0).map(([currency, cents]) => ({ cents, currency }));
}

/** What a day earned in other currencies, as typed. @param {Tracker} t @param {string} key */
export const foreignOn = (t, key) => typedTotals(t, (t.days[key]?.events || []).filter((e) => e.orig));

/** The most recent amount typed in the tracker's own currency (to prefill "ask each time"), else the rate. @param {Tracker} t */
export function lastAmount(t) {
  const keys = Object.keys(t.days).sort();
  for (let i = keys.length - 1; i >= 0; i--) {
    const events = t.days[keys[i]].events;
    for (let j = events.length - 1; j >= 0; j--) if (events[j].cents !== undefined && !events[j].orig) return /** @type {number} */ (events[j].cents);
  }
  return t.money.rateCents;
}

/* ---------- focus time (seconds on entries from focus sessions) ---------- */

/** @param {Day | undefined} day */
const secOfDay = (day) => (day ? day.events.reduce((sum, e) => sum + (e.sec || 0), 0) : 0);

/** Seconds focused on one day (logged sessions, plus older time-only saves). @param {Tracker} t @param {string} key */
export const focusSecOn = (t, key) => secOfDay(t.days[key]);

/** Seconds focused in the Monday–Sunday week containing `today`. @param {Tracker} t @param {string} today */
export function focusSecWeek(t, today) {
  const mon = mondayOf(parseDayKey(today));
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += focusSecOn(t, dayKey(addDays(mon, i)));
  return sum;
}

/** Focus sessions ever saved as a +1, with or without their time (older time-only saves aren't). @param {Tracker} t */
export const sessionsTotal = (t) =>
  Object.values(t.days).reduce((n, d) => n + d.events.filter((e) => e.v > 0 && (e.session || e.sec)).length, 0);

/** Local `HH:MM` of an entry's time, '' if it has none. @param {Entry} e */
function clockOf(e) {
  const d = e.at ? new Date(e.at) : null;
  return d && !Number.isNaN(d.getTime()) ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '';
}

/** @param {{ time: string }} a @param {{ time: string }} b */
const byTime = (a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0); // stable: equal times keep their saved order

/**
 * One day's focus sessions and named +1s, for the heatmap tooltip, in the order of their time
 * (entries logged by hand can be backdated; ones with no known time come first):
 * `time` = local `HH:MM` when it was saved ('' if unknown), `sec` = logged length
 * (0 = time not logged). Older time-only saves are listed too (`timeOnly`).
 * `name` = the entry's name, if it has one. `named` = the other +1s that have a name.
 * `other` = the day's remaining entries that counted (+1s without the timer and without a name).
 * `paid` = what an entry earned, as typed (missing if nothing); `otherPaid` = the remaining +1s' totals per currency.
 * @param {Tracker} t @param {string} key
 * @returns {{ sessions: { time: string, sec: number, timeOnly: boolean, paid?: Orig, name?: string }[],
 *   named: { time: string, name: string, paid?: Orig }[], other: number, otherPaid: Orig[] }}
 */
export function daySessions(t, key) {
  /** @type {{ time: string, sec: number, timeOnly: boolean, paid?: Orig, name?: string }[]} */
  const sessions = [];
  /** @type {{ time: string, name: string, paid?: Orig }[]} */
  const named = [];
  /** @type {Entry[]} */
  const others = [];
  for (const e of t.days[key]?.events || []) {
    const [paid] = typedTotals(t, [e]);
    if (e.session || e.sec) {
      /** @type {{ time: string, sec: number, timeOnly: boolean, paid?: Orig, name?: string }} */
      const s = { time: clockOf(e), sec: e.sec || 0, timeOnly: e.v <= 0 };
      if (paid) s.paid = paid;
      if (e.name) s.name = e.name;
      sessions.push(s);
    } else if (e.v > 0 && e.name) {
      /** @type {{ time: string, name: string, paid?: Orig }} */
      const n = { time: clockOf(e), name: e.name };
      if (paid) n.paid = paid;
      named.push(n);
    } else if (e.v > 0) {
      others.push(e);
    }
  }
  sessions.sort(byTime);
  named.sort(byTime);
  return { sessions, named, other: others.length, otherPaid: typedTotals(t, others) };
}

/**
 * Earnings per hour of focus, in cents, from focus sessions only (a manual +1
 * has no time, so it would inflate the rate). null before any focused time.
 * @param {Tracker} t
 */
export function centsPerHour(t) {
  let cents = 0;
  let sec = 0;
  for (const d of Object.values(t.days)) {
    for (const e of d.events) {
      if (!e.sec) continue;
      sec += e.sec;
      cents += e.cents || 0;
    }
  }
  return sec > 0 ? Math.round((cents * 3600) / sec) : null;
}

/**
 * Undo: remove a day's last entry that counted (v > 0), and the day once empty.
 * Time-only focus saves (v: 0) are skipped: undo follows the count you can see,
 * and they may be invisible (focus turned off). Returns it, or null if none.
 * @param {Tracker} t @param {string} key
 */
export function removeLastEntry(t, key) {
  const day = t.days[key];
  if (!day) return null;
  let i = day.events.length - 1;
  while (i >= 0 && !(day.events[i].v > 0)) i--;
  if (i < 0) return null;
  const [removed] = day.events.splice(i, 1);
  if (day.events.length === 0) delete t.days[key];
  return removed;
}

/**
 * Set the daily goal (clamped, or null for none); today's day follows. The change is
 * recorded under today as the day's net change (several changes in one day keep the
 * first `from`; back where it started = no record). Not recorded on the day the
 * tracker was created: that's its starting goal, not a change.
 * @param {Tracker} t @param {number | null} value @param {string} today
 */
export function setGoal(t, value, today) {
  const before = t.goal;
  t.goal = value === null ? null : Math.max(GOAL_MIN, Math.min(GOAL_MAX, Math.round(value)));
  if (t.days[today]) t.days[today].goal = t.goal;
  if (t.goal !== before && dayKey(new Date(t.createdAt)) !== today) {
    const rec = t.goalChanges[today] || (t.goalChanges[today] = { from: before, to: t.goal });
    rec.to = t.goal;
    if (rec.from === rec.to) delete t.goalChanges[today];
  }
  return t.goal;
}

/**
 * The goal change made on `key`, if any. NO GOAL counts as below any number, so
 * setting a goal is 'up' and removing it is 'down'.
 * @param {Tracker} t @param {string} key
 * @returns {(GoalChange & { dir: 'up' | 'down' }) | null}
 */
export function goalChangeOn(t, key) {
  const c = t.goalChanges[key];
  if (!c || c.from === c.to) return null;
  const up = c.from === null || (c.to !== null && c.to > c.from);
  return { from: c.from, to: c.to, dir: up ? 'up' : 'down' };
}

/** A goal for text: the number, or NONE. @param {number | null} g */
export const goalText = (g) => (g === null ? 'NONE' : String(g));
