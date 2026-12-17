// @ts-check
// Every editable tracker setting, declared as data. The editor (ui/editor.js)
// renders whatever is listed here, so a new setting = one descriptor + a test
// in tests/fields.test.js — no new UI code. A new *kind* of control is added
// once to the `controls` registry in ui/editor.js and to KINDS below.
// Pure: no DOM, no I/O.
import { COLORS, GOAL_MAX, NAME_MODES, setGoal } from './model.js';
import { CURRENCIES, MAX_CENTS, parseMoney } from './money.js';
import { NAME_MAX, renameTracker } from './trackers.js';

/** @typedef {import('./model.js').Tracker} Tracker */
/** @typedef {{ today: string }} Ctx */
/**
 * @typedef {{
 *   id: string, section: string, kind: 'text' | 'number' | 'color' | 'toggle' | 'choice' | 'money', label: string, hint?: string,
 *   get: (t: Tracker) => any,
 *   set: (t: Tracker, value: any, ctx: Ctx) => boolean,       // returns whether anything changed
 *   visible?: (t: Tracker) => boolean,                          // hide a field (e.g. money fields while money is off)
 *   maxLength?: number,                                         // text
 *   min?: number, max?: number, stepBy?: (t: Tracker) => number, // number: limits and the −/+ step
 *   nullable?: { label: string },                               // number: extra toggle meaning "no value" (null)
 *   options?: string[],                                         // color
 *   choices?: { value: string, label: string }[],               // choice: segmented buttons
 * }} Field
 */

/** Control kinds the editor knows how to draw. */
export const KINDS = ['text', 'number', 'color', 'toggle', 'choice', 'money'];

/** Show a field only while the tracker's money feature is on. @param {Tracker} t */
const moneyOn = (t) => t.money.enabled;
/** …or its focus timer. @param {Tracker} t */
const focusOn = (t) => t.focus.enabled;

const UNIT_MAX = 12;
const STEP_MAX = 10000;
const FOCUS_MAX_MIN = 180;

/** Editor sections, in display order. */
export const SECTIONS = [
  { id: 'basics', title: 'BASICS' },
  { id: 'goal', title: 'GOAL' },
  { id: 'counting', title: 'COUNTING' },
  { id: 'money', title: 'MONEY' },
  { id: 'focus', title: 'FOCUS' },
];

/** @type {Field[]} */
export const FIELDS = [
  {
    id: 'name', section: 'basics', kind: 'text', label: 'NAME', maxLength: NAME_MAX,
    get: (t) => t.name,
    set: (t, v) => renameTracker(t, v),
  },
  {
    id: 'color', section: 'basics', kind: 'color', label: 'COLOUR', options: COLORS,
    get: (t) => t.color,
    set: (t, v) => {
      if (!COLORS.includes(v) || t.color === v) return false;
      t.color = v;
      return true;
    },
  },
  {
    id: 'goal', section: 'goal', kind: 'number', label: 'DAILY GOAL', nullable: { label: 'NO GOAL' },
    hint: 'With no goal, any entry keeps the streak.',
    min: 1, max: GOAL_MAX, stepBy: (t) => t.step,
    get: (t) => t.goal,
    set: (t, v, ctx) => {
      const before = t.goal;
      setGoal(t, v, ctx.today);
      return t.goal !== before;
    },
  },
  {
    id: 'unit', section: 'counting', kind: 'text', label: 'UNIT', hint: 'e.g. tasks, glasses, ml', maxLength: UNIT_MAX,
    get: (t) => t.unit,
    set: (t, v) => {
      const unit = v.replace(/\s+/g, ' ').trim().slice(0, UNIT_MAX).trim();
      if (!unit || unit === t.unit) return false;
      t.unit = unit;
      return true;
    },
  },
  {
    id: 'step', section: 'counting', kind: 'number', label: 'EACH +1 ADDS', hint: 'Past entries keep what they added.',
    min: 1, max: STEP_MAX, stepBy: () => 1,
    get: (t) => t.step,
    set: (t, v) => {
      if (t.step === v) return false;
      t.step = v;
      return true;
    },
  },
  {
    id: 'entryNames', section: 'counting', kind: 'choice', label: 'NAME EACH +1',
    hint: 'e.g. Chapter 3. OPTIONAL: a NAME box in LOG +1 (Shift+click) and END SESSION. ALWAYS: every +1 asks; Enter with no name still adds it.',
    choices: NAME_MODES.map((m) => ({ value: m, label: m.toUpperCase() })),
    get: (t) => t.entryNames,
    set: (t, v) => {
      if (t.entryNames === v) return false;
      t.entryNames = v;
      return true;
    },
  },
  {
    id: 'moneyEnabled', section: 'money', kind: 'toggle', label: 'TRACK EARNINGS',
    hint: 'Each +1 records what it earned.',
    get: (t) => t.money.enabled,
    set: (t, v) => {
      if (t.money.enabled === v) return false;
      t.money.enabled = v;
      return true;
    },
  },
  {
    id: 'currency', section: 'money', kind: 'choice', label: 'CURRENCY', visible: moneyOn,
    choices: CURRENCIES.map((c) => ({ value: c.code, label: `${c.symbol} ${c.code}` })),
    get: (t) => t.money.currency,
    set: (t, v) => {
      if (t.money.currency === v) return false;
      t.money.currency = v;
      return true;
    },
  },
  {
    id: 'rate', section: 'money', kind: 'money', label: 'PER +1', visible: moneyOn, max: MAX_CENTS,
    hint: 'Used for every +1. Pay varies? Turn on ASK EACH TIME.',
    get: (t) => t.money.rateCents,
    set: (t, v) => {
      if (t.money.rateCents === v) return false;
      t.money.rateCents = v;
      return true;
    },
  },
  {
    id: 'askEachTime', section: 'money', kind: 'toggle', label: 'ASK EACH TIME', visible: moneyOn,
    hint: '+1 asks for the amount, filled in with the last one. Gets exchange rates from the internet, at most once a day.',
    get: (t) => t.money.askEachTime,
    set: (t, v) => {
      if (t.money.askEachTime === v) return false;
      t.money.askEachTime = v;
      return true;
    },
  },
  {
    id: 'focusEnabled', section: 'focus', kind: 'toggle', label: 'FOCUS TIMER',
    hint: 'A focus timer: blocks fill a well while you work. When time is up you pick SAVE +1 or DISCARD. Turning it off keeps logged time.',
    get: (t) => t.focus.enabled,
    set: (t, v) => {
      if (t.focus.enabled === v) return false;
      t.focus.enabled = v;
      return true;
    },
  },
  {
    id: 'focusMinutes', section: 'focus', kind: 'number', label: 'MINUTES', visible: focusOn,
    hint: 'Click ▶ (or F) to start. Paused: ‹ › change the time.',
    min: 1, max: FOCUS_MAX_MIN, stepBy: () => 5,
    get: (t) => t.focus.minutes,
    set: (t, v) => {
      if (t.focus.minutes === v) return false;
      t.focus.minutes = v;
      return true;
    },
  },
  {
    id: 'focusLogTime', section: 'focus', kind: 'toggle', label: 'LOG TIME', visible: focusOn,
    hint: 'Saved sessions record how long they took (mini timer and notification too). The popup boxes start from this and change only that +1.',
    get: (t) => t.focus.logTime,
    set: (t, v) => {
      if (t.focus.logTime === v) return false;
      t.focus.logTime = v;
      return true;
    },
  },
];

/** @param {string} id */
export const fieldById = (id) => FIELDS.find((f) => f.id === id);

/** Fields of one section that should show for this tracker. @param {string} sectionId @param {Tracker} t */
export const fieldsIn = (sectionId, t) => FIELDS.filter((f) => f.section === sectionId && (!f.visible || f.visible(t)));

/**
 * Turn raw input into a valid value for the field, or undefined if it can't be.
 * Numbers are parsed, rounded and clamped; null is only allowed for nullable numbers.
 * @param {Field} f @param {unknown} raw
 */
export function cleanValue(f, raw) {
  switch (f.kind) {
    case 'text':
      return typeof raw === 'string' ? raw : undefined;
    case 'color':
      return typeof raw === 'string' && (f.options || []).includes(raw) ? raw : undefined;
    case 'toggle':
      return typeof raw === 'boolean' ? raw : undefined;
    case 'choice':
      return typeof raw === 'string' && (f.choices || []).some((c) => c.value === raw) ? raw : undefined;
    case 'money': {
      // integer cents, or text the user typed ("1.75", "1,75", "£2")
      const cents = typeof raw === 'number' ? (Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : undefined)
        : typeof raw === 'string' ? parseMoney(raw) : undefined;
      return cents === undefined ? undefined : Math.min(cents, f.max ?? MAX_CENTS);
    }
    case 'number': {
      if (raw === null) return f.nullable ? null : undefined;
      const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
      if (!Number.isFinite(n)) return undefined;
      return Math.max(f.min ?? -Infinity, Math.min(f.max ?? Infinity, Math.round(n)));
    }
    default:
      return undefined;
  }
}

/**
 * Validate and apply one edit. Returns whether the tracker changed.
 * @param {Tracker} t @param {string} fieldId @param {unknown} raw @param {Ctx} ctx
 */
export function applyField(t, fieldId, raw, ctx) {
  const f = fieldById(fieldId);
  if (!f) throw new Error(`unknown field: ${fieldId}`);
  const value = cleanValue(f, raw);
  if (value === undefined) return false;
  return f.set(t, value, ctx);
}
