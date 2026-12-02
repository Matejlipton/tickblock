// @ts-check
// The mini timer (a small always-on-top window, src/mini.html) is only a view. The main
// page builds what it should show with miniView() and sends it over; the mini page turns
// that into a clock, a bar and buttons with miniDisplay(), ticking on its own from
// `endsAt`. No DOM, no I/O — tested in tests/miniview.test.js.
import { activeTracker } from './model.js';
import { formatClock, nextRunMinutes, timerSnapshot } from './timer.js';

/**
 * @typedef {{
 *   kind: 'idle' | 'running' | 'paused' | 'done' | 'off',  // off = the active tracker has no focus timer
 *   name: string, color: string,
 *   endsAt: number | null, remainingSec: number, scaleSec: number,
 *   idleSec: number                                          // the next run's length (idle only)
 * }} MiniView
 */

/**
 * What the mini window shows: the session (whatever tab it's on), or with no session
 * the active tracker and its next run's length.
 * @param {import('./model.js').State} state
 * @param {import('./timer.js').NextRun | null} nextRun
 * @returns {MiniView}
 */
export function miniView(state, nextRun) {
  const tm = state.timer;
  const owner = tm ? state.trackers.find((t) => t.id === tm.trackerId) : undefined;
  if (tm && owner) {
    const s = timerSnapshot(tm, owner.name);
    return {
      kind: s.kind, name: owner.name, color: owner.color,
      endsAt: s.endsAt, remainingSec: s.remainingSec, scaleSec: s.scaleSec, idleSec: 0,
    };
  }
  const t = activeTracker(state);
  return {
    kind: t.focus.enabled ? 'idle' : 'off', name: t.name, color: t.color,
    endsAt: null, remainingSec: 0, scaleSec: 0,
    idleSec: t.focus.enabled ? nextRunMinutes(nextRun, t) * 60 : 0,
  };
}

/** @typedef {'start' | 'pause' | 'resume' | 'stop' | 'save' | 'discard'} MiniButton */

/**
 * The mini window right now: its clock text, how full the progress ring is (0…1, the same
 * scale as the focus well) and its two buttons: `main` (the big accent one inside the ring)
 * and `sub` (the small one beside it), null = not shown. A running session past its end
 * shows as done (the main page finishes it a moment later); done answers right there with
 * +1 (save) / ✕ (discard), like the notification.
 * @param {MiniView} v @param {number} nowMs
 * @returns {{ clock: string, fraction: number, main: MiniButton | null, sub: MiniButton | null, state: MiniView['kind'] }}
 */
export function miniDisplay(v, nowMs) {
  const bar = (/** @type {number} */ left) => (v.scaleSec > 0 ? Math.max(0, Math.min(1, 1 - left / v.scaleSec)) : 1);
  if (v.kind === 'running' && v.endsAt !== null) {
    const left = Math.max(0, (v.endsAt - nowMs) / 1000);
    if (left > 0) return { clock: formatClock(left), fraction: bar(left), main: 'pause', sub: 'stop', state: 'running' };
  }
  if (v.kind === 'running' || v.kind === 'done') return { clock: formatClock(0), fraction: 1, main: 'save', sub: 'discard', state: 'done' };
  if (v.kind === 'paused') return { clock: formatClock(v.remainingSec), fraction: bar(v.remainingSec), main: 'resume', sub: 'stop', state: 'paused' };
  if (v.kind === 'idle') return { clock: formatClock(v.idleSec), fraction: 0, main: 'start', sub: null, state: 'idle' };
  return { clock: '', fraction: 0, main: null, sub: null, state: 'off' };
}

/** The mini timer's resting opacity range and step, in %. */
export const OPACITY = { min: 20, max: 100, step: 10 };

/**
 * One wheel notch over the mini timer: up (deltaY < 0) = more solid, down = more see-through,
 * in 10% steps within 20–100. A bad saved value counts as 100.
 * @param {number} pct @param {number} deltaY
 */
export function stepOpacity(pct, deltaY) {
  const cur = Number.isFinite(pct) ? Math.round(pct / OPACITY.step) * OPACITY.step : OPACITY.max;
  const next = deltaY < 0 ? cur + OPACITY.step : deltaY > 0 ? cur - OPACITY.step : cur;
  return Math.max(OPACITY.min, Math.min(OPACITY.max, next));
}

/** Milliseconds until the mini clock next changes; null = it doesn't (only a running session ticks). @param {MiniView} v @param {number} nowMs */
export function miniNextTickMs(v, nowMs) {
  if (v.kind !== 'running' || v.endsAt === null) return null;
  const leftMs = v.endsAt - nowMs;
  if (leftMs <= 0) return null;
  const into = leftMs % 1000; // formatClock rounds up: the text drops when a whole second passes
  return (into === 0 ? 1000 : into) + 15;
}
