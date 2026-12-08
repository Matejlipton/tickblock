// @ts-check
// Creating trackers and whole states, and cleaning up data loaded from disk.
// Pure (no DOM / I/O); tested in tests/trackers.test.js.
import { COLORS, GOAL_MAX, GOAL_MIN, NAME_MODES, VERSION, cleanEntryName, isDayKey, setGoal } from './model.js';
import { MAX_CENTS, isCurrency } from './money.js';
import { cleanRates } from './rates.js';
import { placeBlock, runAt, tidyGroups } from './groups.js';
import { cleanTimer } from './timer.js';

/** @typedef {import('./model.js').State} State @typedef {import('./model.js').Tracker} Tracker */

/** Short stable id like `tasks-k3f9`; never shown, so names can change freely. @param {string} name @param {Iterable<string>} taken */
export function newTrackerId(name, taken) {
  const used = new Set(taken);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'tracker';
  for (;;) {
    const id = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
    if (!used.has(id)) return id;
  }
}

/**
 * A new tracker with every feature field present (money/focus off until their phases ship).
 * @param {{ name?: string, color?: string, unit?: string, step?: number, goal?: number | null }} opts
 * @param {string} nowIso @param {Iterable<string>} [takenIds]
 * @returns {Tracker}
 */
export function createTracker(opts, nowIso, takenIds = []) {
  const name = (opts.name || 'Tasks').trim() || 'Tasks';
  return {
    id: newTrackerId(name, takenIds),
    name,
    color: COLORS.includes(opts.color || '') ? /** @type {string} */ (opts.color) : 'green',
    archived: false,
    createdAt: nowIso,
    unit: opts.unit || 'tasks',
    step: opts.step && opts.step > 0 ? opts.step : 1,
    goal: opts.goal === undefined ? 10 : opts.goal,
    money: { enabled: false, rateCents: 0, currency: 'USD', askEachTime: false },
    focus: { enabled: false, minutes: 25, logTime: true },
    entryNames: 'off',
    days: {},
    goalChanges: {},
    group: null,
  };
}

/** What the title bar's X can do; 'ask' = not chosen yet (the first click asks). */
export const CLOSE_ACTIONS = ['ask', 'quit', 'tray'];

/** A fresh state with one "Tasks" tracker. @param {string} nowIso @returns {State} */
export function newState(nowIso) {
  const t = createTracker({ name: 'Tasks', color: 'green', unit: 'tasks', goal: 10 }, nowIso);
  return {
    version: VERSION,
    settings: { sound: true, pinned: false, activeTrackerId: t.id, currency: 'USD', closeAction: 'ask', statsFolded: false, rates: null, openGroup: null },
    trackers: [t],
    groups: [],
    timer: null,
  };
}

/** Trackers shown as tabs (not archived), in order. @param {State} s */
export const visibleTrackers = (s) => s.trackers.filter((t) => !t.archived);

/** First colour no visible tracker uses yet; cycles once all are taken. @param {State} s */
export function nextColor(s) {
  const used = new Set(visibleTrackers(s).map((t) => t.color));
  return COLORS.find((c) => !used.has(c)) || COLORS[visibleTrackers(s).length % COLORS.length];
}

/** "Tracker 2", "Tracker 3"… — the first name not taken (case-insensitive). @param {State} s */
export function nextTrackerName(s) {
  const taken = new Set(s.trackers.map((t) => t.name.toLowerCase()));
  for (let n = 2; ; n++) if (!taken.has(`tracker ${n}`)) return `Tracker ${n}`;
}

/** Add a tracker with the next free colour and name, and make it active. @param {State} s @param {string} nowIso */
export function addTracker(s, nowIso) {
  const t = createTracker({ name: nextTrackerName(s), color: nextColor(s) }, nowIso, s.trackers.map((x) => x.id));
  t.money.currency = s.settings.currency; // the currency last picked in the editor
  s.trackers.push(t);
  s.settings.activeTrackerId = t.id;
  return t;
}

export const NAME_MAX = 24;

/** Rename (trimmed, spaces collapsed, max NAME_MAX). Blank keeps the old name. Returns whether it changed. @param {Tracker} t @param {string} name */
export function renameTracker(t, name) {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  if (!clean || clean === t.name) return false;
  t.name = clean;
  return true;
}

/**
 * Starting setups offered for a new tracker: unit / step / goal, and whether
 * earnings are on. Applying a preset always gives the same setup (presets
 * without `money` switch earnings off, and without `focus` the focus timer).
 * @type {{ id: string, label: string, hint: string, values: { unit: string, step: number, goal: number }, money?: { enabled: boolean, askEachTime: boolean }, focus?: { minutes: number } }[]}
 */
export const PRESETS = [
  { id: 'simple', label: 'SIMPLE', hint: '10 TASKS', values: { unit: 'tasks', step: 1, goal: 10 } },
  { id: 'paid', label: 'PAID WORK', hint: 'ASK AMOUNT EACH +1', values: { unit: 'tasks', step: 1, goal: 10 }, money: { enabled: true, askEachTime: true } },
  { id: 'habit', label: 'HABIT', hint: '8 GLASSES', values: { unit: 'glasses', step: 1, goal: 8 } },
  { id: 'water', label: 'WATER', hint: '2000 ML · +250', values: { unit: 'ml', step: 250, goal: 2000 } },
  { id: 'focus', label: 'FOCUS', hint: '4 × 25 MIN', values: { unit: 'sessions', step: 1, goal: 4 }, focus: { minutes: 25 } },
];

/** Apply a preset's unit, step, goal, earnings and focus switches. Returns false for an unknown preset. @param {Tracker} t @param {string} id @param {string} today */
export function applyPreset(t, id, today) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return false;
  t.unit = p.values.unit;
  t.step = p.values.step;
  setGoal(t, p.values.goal, today);
  t.money.enabled = p.money?.enabled ?? false;
  t.money.askEachTime = p.money?.askEachTime ?? false;
  t.focus.enabled = !!p.focus;
  if (p.focus) t.focus.minutes = p.focus.minutes;
  return true;
}

/** Does this tracker have a focus session (running, paused, or done and waiting)? @param {State} s @param {string} trackerId */
const hasFocusSession = (s, trackerId) => !!s.timer && s.timer.trackerId === trackerId;

/**
 * Would this change switch off the focus timer of a tracker that has a session?
 * Then it's refused: the user saves or discards the session first, in its popup,
 * so nothing is lost or left running out of sight.
 * @param {State} s @param {Tracker} t @param {{ fieldId?: string, value?: unknown, presetId?: string }} change
 */
export function blocksFocusOff(s, t, change) {
  if (!hasFocusSession(s, t.id)) return false;
  if (change.fieldId === 'focusEnabled') return change.value === false;
  if (change.presetId) {
    const p = PRESETS.find((x) => x.id === change.presetId);
    return !!p && !p.focus;
  }
  return false;
}

/**
 * Remove a tracker and its history. Refuses to remove the last visible one.
 * If it was active, the tab to its right (or else its left) becomes active.
 * @param {State} s @param {string} id
 */
export function deleteTracker(s, id) {
  const visible = visibleTrackers(s);
  const vi = visible.findIndex((t) => t.id === id);
  if (vi < 0 || visible.length <= 1) return false;
  s.trackers = s.trackers.filter((t) => t.id !== id);
  if (s.timer?.trackerId === id) s.timer = null;
  if (s.settings.activeTrackerId === id) {
    s.settings.activeTrackerId = (visible[vi + 1] || visible[vi - 1]).id;
  }
  tidyGroups(s); // a group left without members disappears
  return true;
}

/**
 * Move a tracker to another tab position. `toIndex` counts visible tabs only; the
 * tracker goes just before the visible tracker now at that place (after the last
 * one if `toIndex` is past the end), so archived trackers keep their places.
 * Groups: a slot between two members of the open group (or the tracker's own) joins
 * it; inside a folded group's run it lands at the nearer edge instead. A member
 * moved away from the rest of its group leaves it (staying at either edge keeps it in).
 * Returns whether the order or its group changed. @param {State} s @param {string} id @param {number} toIndex
 */
export function moveTracker(s, id, toIndex) {
  const visible = visibleTrackers(s);
  const from = visible.findIndex((t) => t.id === id);
  if (from < 0 || !Number.isInteger(toIndex)) return false;
  let to = Math.max(0, Math.min(visible.length - 1, toIndex));
  if (to === from) return false;
  const t = visible[from];
  const others = visible.filter((x) => x !== t);
  const run = runAt(others, to);
  if (run && run.group !== t.group && run.group !== s.settings.openGroup) to = to - run.start <= run.end - to ? run.start : run.end;
  const inside = runAt(others, to);
  const nextToOwn = !!t.group && (others[to - 1]?.group === t.group || others[to]?.group === t.group);
  const group = inside ? inside.group : nextToOwn ? t.group : null;
  if (to === from && group === t.group) return false;
  placeBlock(s, [t], to);
  t.group = group;
  tidyGroups(s); // a group left without members disappears
  return true;
}

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x, fallback) => (typeof x === 'number' && Number.isFinite(x) ? x : fallback);
const goalValue = (g) => (g === null ? null : typeof g === 'number' && Number.isFinite(g) ? Math.max(GOAL_MIN, Math.min(GOAL_MAX, Math.round(g))) : undefined);

/**
 * Turn parsed JSON into a clean v2 state, or null if it isn't a v2 file at all.
 * Tolerant of hand edits: fills missing fields with defaults, drops invalid days
 * and entries, makes sure there's a tracker and a valid active tracker.
 * @param {unknown} raw @param {string} nowIso
 * @returns {State | null}
 */
export function normalizeState(raw, nowIso) {
  if (!isObj(raw) || raw.version !== VERSION || !Array.isArray(raw.trackers)) return null;
  const ids = new Set();
  /** @type {Tracker[]} */
  const trackers = [];
  for (const rt of raw.trackers) {
    if (!isObj(rt)) continue;
    const base = createTracker(
      { name: typeof rt.name === 'string' ? rt.name : undefined, color: rt.color, unit: typeof rt.unit === 'string' ? rt.unit : undefined, step: num(rt.step, 1), goal: goalValue(rt.goal) },
      typeof rt.createdAt === 'string' ? rt.createdAt : nowIso,
      ids,
    );
    if (typeof rt.id === 'string' && rt.id && !ids.has(rt.id)) base.id = rt.id;
    ids.add(base.id);
    base.archived = rt.archived === true;
    if (typeof rt.group === 'string') base.group = rt.group; // checked by tidyGroups below
    if (isObj(rt.money)) Object.assign(base.money, pick(rt.money, base.money));
    if (!isCurrency(base.money.currency)) base.money.currency = 'USD';
    base.money.rateCents = Math.min(MAX_CENTS, Math.max(0, Math.round(base.money.rateCents) || 0));
    if (isObj(rt.focus)) Object.assign(base.focus, pick(rt.focus, base.focus));
    base.focus.minutes = Math.max(1, Math.min(180, Math.round(base.focus.minutes) || 25));
    if (NAME_MODES.includes(rt.entryNames)) base.entryNames = rt.entryNames;
    if (isObj(rt.days)) {
      for (const [key, rd] of Object.entries(rt.days)) {
        if (!isDayKey(key) || !isObj(rd) || !Array.isArray(rd.events)) continue;
        const events = rd.events.filter(isObj).map(cleanEntry).filter((e) => e.v !== 0 || e.sec);
        if (events.length === 0) continue;
        const g = goalValue(rd.goal);
        base.days[key] = { goal: g === undefined ? base.goal : g, events };
      }
    }
    if (isObj(rt.goalChanges)) {
      for (const [key, rc] of Object.entries(rt.goalChanges)) {
        if (!isDayKey(key) || !isObj(rc)) continue;
        const from = goalValue(rc.from);
        const to = goalValue(rc.to);
        if (from !== undefined && to !== undefined && from !== to) base.goalChanges[key] = { from, to };
      }
    }
    trackers.push(base);
  }
  if (trackers.length === 0) return null;

  const rs = isObj(raw.settings) ? raw.settings : {};
  const state = {
    version: /** @type {2} */ (VERSION),
    settings: {
      sound: rs.sound !== false,
      pinned: rs.pinned === true,
      activeTrackerId: typeof rs.activeTrackerId === 'string' ? rs.activeTrackerId : trackers[0].id,
      currency: typeof rs.currency === 'string' ? rs.currency : 'USD',
      closeAction: CLOSE_ACTIONS.includes(rs.closeAction) ? rs.closeAction : 'ask',
      statsFolded: rs.statsFolded === true,
      rates: cleanRates(rs.rates),
      openGroup: typeof rs.openGroup === 'string' ? rs.openGroup : null,
    },
    trackers,
    groups: Array.isArray(raw.groups)
      ? raw.groups.filter(isObj).map((g) => ({ id: g.id, name: typeof g.name === 'string' ? g.name : '', last: typeof g.last === 'string' ? g.last : null }))
      : [],
    // a session only belongs to a tracker that still has its focus timer on
    timer: cleanTimer(raw.timer, trackers.filter((t) => t.focus.enabled && !t.archived).map((t) => t.id)),
  };
  if (!trackers.some((t) => t.id === state.settings.activeTrackerId && !t.archived)) {
    state.settings.activeTrackerId = (trackers.find((t) => !t.archived) || trackers[0]).id;
  }
  tidyGroups(state); // drops bad groups, unknown ids, empty groups; pulls members together
  return state;
}

/** Copy only known keys whose type matches the defaults. */
function pick(src, defaults) {
  const out = {};
  for (const [k, v] of Object.entries(defaults)) if (typeof src[k] === typeof v) out[k] = src[k];
  return out;
}

/** @returns {import('./model.js').Entry} */
function cleanEntry(e) {
  const out = { v: num(e.v, 1) };
  if (typeof e.at === 'string') out.at = e.at;
  if (Number.isInteger(e.cents) && e.cents >= 0) out.cents = Math.min(e.cents, MAX_CENTS);
  if (out.cents !== undefined && isObj(e.orig) && isCurrency(e.orig.currency) && Number.isInteger(e.orig.cents) && e.orig.cents >= 0) {
    out.orig = { cents: Math.min(e.orig.cents, MAX_CENTS), currency: e.orig.currency };
  }
  if (typeof e.sec === 'number' && e.sec > 0) out.sec = e.sec;
  if (e.session === true) out.session = true;
  if (e.manual === true) out.manual = true;
  const name = cleanEntryName(e.name);
  if (name) out.name = name;
  return out;
}
