// @ts-check
// The focus timer (pomodoro) as plain data + pure functions. One timer at a time
// lives in `state.timer`. Time left is always derived from `endsAt` (running) or
// `pausedRemainingSec` (paused), never counted by ticks, so it stays right after
// sleep, minimizing or a restart. No DOM, no I/O — tested in tests/timer.test.js.

/**
 * @typedef {{
 *   trackerId: string, phase: 'work', startedAt: string,
 *   durationSec: number,              // length so far; ◀ ▶ while paused change it
 *   plannedSec?: number,              // the length it started with: the focus well's full scale
 *   endsAt: number | null,            // ms timestamp while running, null while paused
 *   pausedRemainingSec: number | null // seconds left while paused, null while running
 * }} Timer
 */

export const MIN_SEC = 60;            // ◀ never takes the time left below a minute
export const MAX_SEC = 180 * 60;      // ▶ never takes it above three hours
export const ADJUST_SEC = 60;         // one ◀ / ▶ press

/** A running timer of `minutes`. @param {string} trackerId @param {number} minutes @param {number} nowMs @param {string} nowIso @returns {Timer} */
export function startTimer(trackerId, minutes, nowMs, nowIso) {
  const durationSec = Math.max(MIN_SEC, Math.min(MAX_SEC, Math.round(minutes * 60)));
  return { trackerId, phase: 'work', startedAt: nowIso, durationSec, plannedSec: durationSec, endsAt: nowMs + durationSec * 1000, pausedRemainingSec: null };
}

/** Not counting down: paused, or done and waiting for SAVE / DISCARD. @param {Timer} t */
export const isPaused = (t) => t.endsAt === null;

/** Time ran out and the session waits for SAVE +1 / DISCARD (stored as paused at 0). @param {Timer} t */
export const isDone = (t) => t.endsAt === null && (t.pausedRemainingSec ?? 0) <= 0;

/** Time's up: hold the session at 0 until the user decides. Nothing is logged here. @param {Timer} t */
export function finishTimer(t) {
  t.endsAt = null;
  t.pausedRemainingSec = 0;
}

/** Seconds left (fractional), 0…durationSec (even if the PC clock jumps back). @param {Timer} t @param {number} nowMs */
export function remainingSec(t, nowMs) {
  const left = t.endsAt === null ? t.pausedRemainingSec ?? 0 : (t.endsAt - nowMs) / 1000;
  return Math.max(0, Math.min(t.durationSec, left));
}

/** Whole seconds focused so far (pauses don't count). @param {Timer} t @param {number} nowMs */
export const elapsedSec = (t, nowMs) => Math.max(0, Math.round(t.durationSec - remainingSec(t, nowMs)));

/**
 * How full the focus well is, 0…1: time left against the length the session
 * started with, so taking time away (‹ while paused) visibly fills it: 25 min cut
 * to 5 at the start = four fifths full. Time added beyond that length stretches
 * the scale instead (the well can't go below empty).
 * @param {Timer} t @param {number} nowMs
 */
export function fraction(t, nowMs) {
  const scale = Math.max(t.plannedSec ?? t.durationSec, t.durationSec);
  if (scale <= 0) return 1;
  return Math.max(0, Math.min(1, 1 - remainingSec(t, nowMs) / scale));
}

/** A running timer whose time is up. @param {Timer} t @param {number} nowMs */
export const isFinished = (t, nowMs) => t.endsAt !== null && nowMs >= t.endsAt;

/** Freeze the time left. Returns whether it changed. @param {Timer} t @param {number} nowMs */
export function pauseTimer(t, nowMs) {
  if (t.endsAt === null) return false;
  t.pausedRemainingSec = remainingSec(t, nowMs);
  t.endsAt = null;
  return true;
}

/** Carry on from the frozen time left. Returns whether it changed. @param {Timer} t @param {number} nowMs */
export function resumeTimer(t, nowMs) {
  if (t.endsAt !== null) return false;
  t.endsAt = nowMs + (t.pausedRemainingSec ?? 0) * 1000;
  t.pausedRemainingSec = null;
  return true;
}

/**
 * Add or take away time while paused (the planned length moves with it, so time
 * already focused is unchanged). Stays within MIN_SEC…MAX_SEC, except that it
 * never pushes the time left the "wrong" way (−1 at 0:40 does nothing).
 * Returns whether it changed. @param {Timer} t @param {number} deltaSec
 */
export function adjustTimer(t, deltaSec) {
  if (t.endsAt !== null || t.pausedRemainingSec === null) return false;
  const rem = t.pausedRemainingSec;
  const next = Math.max(Math.min(rem, MIN_SEC), Math.min(Math.max(rem, MAX_SEC), rem + deltaSec));
  if (next === rem) return false;
  t.durationSec += next - rem;
  t.pausedRemainingSec = next;
  return true;
}

/**
 * Before a run: ‹ › / ← → pick a one-off length for the next run only. The pick is
 * kept in memory (never saved), keyed by tracker so it can't leak to another tab.
 * @typedef {{ trackerId: string, minutes: number }} NextRun
 */

/** One minute more or less for the next run, within MIN_SEC…MAX_SEC (same value back at a limit). @param {number} minutes @param {number} dir */
export function stepMinutes(minutes, dir) {
  return Math.max(MIN_SEC / 60, Math.min(MAX_SEC / 60, Math.round(minutes) + Math.sign(dir) * (ADJUST_SEC / 60)));
}

/**
 * The length the next run on this tracker starts with: the pick if it's this
 * tracker's, else the tracker's default minutes.
 * @param {NextRun | null} pick @param {{ id: string, focus: { minutes: number } }} tracker
 */
export const nextRunMinutes = (pick, tracker) => (pick && pick.trackerId === tracker.id ? pick.minutes : tracker.focus.minutes);

/**
 * @typedef {{ kind: 'idle' | 'running' | 'paused' | 'done', endsAt: number | null, remainingSec: number,
 *   scaleSec: number, durationSec: number, trackerName: string }} Snapshot
 */

/**
 * What the taskbar side (src-tauri/src/focus.rs) needs: it shows the time left and the
 * well's fill on the taskbar, and ends a running session on time while minimized.
 * Stays the same while a session runs (time left comes from `endsAt`), so it only
 * changes when the session does. @param {Timer | null} t @param {string} [trackerName]
 * @returns {Snapshot}
 */
export function timerSnapshot(t, trackerName = '') {
  if (!t) return { kind: 'idle', endsAt: null, remainingSec: 0, scaleSec: 0, durationSec: 0, trackerName: '' };
  return {
    kind: isDone(t) ? 'done' : isPaused(t) ? 'paused' : 'running',
    endsAt: t.endsAt,
    remainingSec: t.endsAt === null ? Math.max(0, t.pausedRemainingSec ?? 0) : 0,
    scaleSec: Math.max(t.plannedSec ?? t.durationSec, t.durationSec), // same scale as fraction()
    durationSec: t.durationSec,
    trackerName,
  };
}

/** "24:37" (minutes can go past 59: "105:00"). Rounds up, so 0:00 only shows at the end. @param {number} sec */
export function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec - 1e-6));
  return `${Math.floor(s / 60)}`.padStart(2, '0') + ':' + `${s % 60}`.padStart(2, '0');
}

/**
 * Focused time, short, for a stat tile: "0m", "45s", "25m", "1h 40m", "3h", "142h".
 * Under a minute it shows seconds, so a short session is never hidden as "0m".
 * @param {number} sec
 */
export function formatDuration(sec) {
  const s = Math.floor(Math.max(0, sec));
  if (s === 0) return '0m';
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h >= 100 || rest === 0) return `${h}h`;
  return `${h}h ${rest}m`;
}

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

/**
 * A timer read from disk, or null if it's broken or its tracker is gone.
 * @param {unknown} raw @param {Iterable<string>} trackerIds @returns {Timer | null}
 */
export function cleanTimer(raw, trackerIds) {
  if (!raw || typeof raw !== 'object') return null;
  const r = /** @type {Record<string, unknown>} */ (raw);
  if (typeof r.trackerId !== 'string' || !new Set(trackerIds).has(r.trackerId)) return null;
  if (!isNum(r.durationSec) || r.durationSec <= 0) return null;
  const running = isNum(r.endsAt);
  const paused = isNum(r.pausedRemainingSec) && r.pausedRemainingSec >= 0;
  if (running === paused) return null; // exactly one of the two
  return {
    trackerId: r.trackerId,
    phase: 'work',
    startedAt: typeof r.startedAt === 'string' ? r.startedAt : '',
    durationSec: /** @type {number} */ (r.durationSec),
    plannedSec: isNum(r.plannedSec) && r.plannedSec > 0 ? /** @type {number} */ (r.plannedSec) : /** @type {number} */ (r.durationSec),
    endsAt: running ? /** @type {number} */ (r.endsAt) : null,
    pausedRemainingSec: paused ? Math.min(/** @type {number} */ (r.pausedRemainingSec), /** @type {number} */ (r.durationSec)) : null,
  };
}
