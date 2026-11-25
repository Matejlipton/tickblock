// @ts-check
// Logging a +1 by hand (Shift+click on +1): reading the typed time of day and
// checking it before an entry is made. Pure: no DOM, no I/O. Tested in
// tests/manualentry.test.js.
import { parseDayKey } from './model.js';

/** Focus time of a hand-made session, in whole minutes. */
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 600;

/** @param {number} n */
const pad = (n) => String(n).padStart(2, '0');

/**
 * Read a typed time of day: "9:05", "09:05", "905" and "0905" → minutes since
 * midnight (0–1439). Anything else ("24:00", "9:60", "9", "abc", "") → undefined.
 * @param {string} text
 * @returns {number | undefined}
 */
export function parseClock(text) {
  if (typeof text !== 'string') return undefined;
  const s = text.trim();
  const m = s.match(/^(\d{1,2}):(\d{2})$/) || s.match(/^(\d{1,2})(\d{2})$/);
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : undefined;
}

/** "09:05" for minutes since midnight. @param {number} minutes */
export const clockText = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** Local minutes since midnight of a moment (what the clock on the wall shows). @param {Date} d */
export const minutesOfDay = (d) => d.getHours() * 60 + d.getMinutes();

/**
 * The ISO timestamp (UTC, as entries store it) of a local time on a local day.
 * @param {string} dayKey `YYYY-MM-DD` @param {number} minutes since local midnight
 */
export function atIso(dayKey, minutes) {
  const d = parseDayKey(dayKey);
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d.toISOString();
}

/**
 * Check a hand-made +1 before it is recorded on `today`.
 * `clock` is what was typed in the AT box; `minutes` is the focus time in whole
 * minutes (1–600), or undefined for an entry without focus time.
 * The time may not be later than the current minute (this very minute is fine).
 * @param {{ clock: string, minutes?: number, today: string, nowMs: number }} input
 * @returns {{ ok: true, at: string, sec?: number } | { ok: false, error: 'clock' | 'future' | 'minutes' }}
 */
export function checkManual({ clock, minutes, today, nowMs }) {
  const typed = parseClock(clock);
  if (typed === undefined) return { ok: false, error: 'clock' };
  const at = atIso(today, typed);
  const thisMinute = new Date(nowMs);
  thisMinute.setSeconds(0, 0);
  if (new Date(at).getTime() > thisMinute.getTime()) return { ok: false, error: 'future' };
  if (minutes === undefined) return { ok: true, at };
  if (!Number.isInteger(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) return { ok: false, error: 'minutes' };
  return { ok: true, at, sec: minutes * 60 };
}
