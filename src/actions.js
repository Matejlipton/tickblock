// What every button / shortcut does: change state, save, redraw, give feedback.
import { api } from './api.js';
import { applyField } from './fields.js';
import { fx, floater, sfx, toast } from './fx/juice.js';
import { mergeRows, mergeState, parseImport, toCsv, toJson } from './io.js';
import {
  activeTracker, addEntry, bestExcept, countOf, entriesOf, lastAmount, milestoneCrossed, progress,
  removeLastEntry, setGoal, streakInfo, total,
} from './model.js';
import { formatMoney } from './money.js';
import { backupNow, celebrateOnce, flushSaves, persist, store } from './store.js';
import { ADJUST_SEC, adjustTimer, elapsedSec, isFinished, isPaused, pauseTimer, resumeTimer, startTimer } from './timer.js';
import { addTracker, applyPreset, deleteTracker, endTimerIfFocusOff, renameTracker as rename, visibleTrackers } from './trackers.js';
import { closeAmount, isAmountOpen, openAmount, submitAmount } from './ui/amount.js';
import { $, el, retrigger } from './ui/dom.js';
import { closeEditor, isEditorOpen, openEditor, refreshEditor } from './ui/editor.js';
import { cancelEnd, focusedLabel, isEndOpen, openEnd } from './ui/endsession.js';
import { flipHourglass, hourglassCenter, hourglassRect, kickHourglass, renderFocus, shakeTime } from './ui/focus.js';
import { closePopover, popoverKey } from './ui/popover.js';
import { render } from './ui/render.js';
import { beginRename, flashTab, renderTabTimer, tabIndex } from './ui/tabs.js';

const nowIso = () => new Date().toISOString();

/** Turn a failed backend call into a visible toast instead of a silent error. @param {string} what */
const reportFailure = (what) => (/** @type {unknown} */ e) => toast(`${what} failed: ${e}`, 'amber');

/**
 * +1 button / Space / Enter. On a money tracker that asks each time, this opens
 * the amount box (and, while it's open, accepts the amount typed there).
 */
export function addOne() {
  const t = activeTracker(store.state);
  if (isAmountOpen()) { submitAmount(); return; }
  if (t.money.enabled && t.money.askEachTime) {
    closeOverlays();
    openAmount({ onSubmit: (cents) => commitAdd({ cents }) }, { cents: lastAmount(t), currency: t.money.currency });
    return;
  }
  commitAdd();
}

/** Close the small overlays that belong to the current card (amount box, day popover). */
function closeOverlays() {
  closeAmount();
  closePopover();
}

/**
 * Log one entry on today (with `cents` when an amount was typed, `sec` for a focus
 * session), save, redraw, celebrate. @param {{ cents?: number, sec?: number }} [opts]
 */
function commitAdd(opts = {}) {
  const { today } = store;
  const t = activeTracker(store.state);
  const prevBest = bestExcept(t, today);
  const prevTotal = total(t);
  const prevCount = countOf(t, today);
  const entry = addEntry(t, today, today, nowIso(), opts);
  persist();
  const { count: n, goal } = progress(t, today);

  render({ bump: true });
  retrigger(el.count, 'bump');
  retrigger(el.add, 'press');
  setTimeout(() => el.add.classList.remove('press'), 120);

  const r = el.add.getBoundingClientRect();
  const cx = r.left + r.width * (0.3 + Math.random() * 0.4);
  fx.burst(cx, r.top + 6, 16);
  const paid = entry.cents !== undefined;
  floater(paid ? `+${formatMoney(/** @type {number} */ (entry.cents), t.money.currency)}` : `+${t.step}`, cx, r.top - 4);
  sfx.add(entriesOf(t, today));
  if (paid && entry.cents) sfx.coin();

  // "Crossed" rather than "equal", so a step bigger than 1 can't jump past the moment.
  // Goal and personal best can land on the same click; celebrate both.
  const hitGoal = goal !== null && prevCount < goal && n >= goal && celebrateOnce('goal', t.id, today);
  const newBest = prevBest > 0 && prevCount <= prevBest && n > prevBest && celebrateOnce('best', t.id, today);
  if (hitGoal || newBest) {
    setTimeout(() => {
      const c = el.count.getBoundingClientRect();
      if (hitGoal) {
        fx.confetti(innerWidth / 2, c.top + c.height / 2, 180);
        retrigger(el.flash, 'go');
        flashTab(t.id);
        sfx.goal();
        const { streak } = streakInfo(t, today);
        toast(streak > 1 ? `Goal hit · ${streak}-day streak` : 'Daily goal hit');
      } else {
        fx.confetti(innerWidth / 2, c.top, 90);
        sfx.best();
      }
      if (newBest) toast(`New personal best · ${n}`, 'magenta');
    }, 120);
  }

  const milestone = milestoneCrossed(prevTotal, total(t));
  if (milestone) toast(`${milestone} ${t.unit} all-time`, 'amber');
}

export function undoOne() {
  const t = activeTracker(store.state);
  if (!removeLastEntry(t, store.today)) return;
  persist();
  render();
  retrigger(el.count, 'drop');
  sfx.undo();
}

/* ---------- focus timer (state in timer.js, hourglass in ui/focus.js) ---------- */

const nowMs = () => Date.now();
/** The tracker the running session belongs to. */
const timerTracker = () => {
  const tm = store.state.timer;
  return tm ? store.state.trackers.find((t) => t.id === tm.trackerId) : undefined;
};

/** Hourglass click / F: start the tracker's default length, or pause / resume. */
export function focusPrimary() {
  const s = store.state;
  const t = activeTracker(s);
  if (!t.focus.enabled || isEndOpen()) return;
  const tm = s.timer;
  if (tm && tm.trackerId !== t.id) { // one timer at a time: go to it
    const other = timerTracker();
    if (other) { toast(`Focus running on ${other.name}`, 'white'); switchTracker(other.id); }
    return;
  }
  closeOverlays();
  if (tm && !isPaused(tm)) {
    pauseTimer(tm, nowMs());
    persist();
    render();
    sfx.focusPause();
    return;
  }
  if (tm) resumeTimer(tm, nowMs());
  else s.timer = startTimer(t.id, t.focus.minutes, nowMs(), nowIso());
  persist();
  render();
  kickHourglass();
  sfx.focusStart();
}

/** ‹ › / ← →: a minute less or more, only while paused. Returns whether it applied. @param {number} dir */
export function adjustFocus(dir) {
  const tm = store.state.timer;
  if (!tm || tm.trackerId !== activeTracker(store.state).id || !isPaused(tm) || isEndOpen()) return false;
  if (!adjustTimer(tm, dir * ADJUST_SEC)) { shakeTime(); return false; }
  persist();
  renderFocus();
  renderTabTimer();
  sfx.tick(dir);
  return true;
}

/** ■: pause and ask what to do with the time so far. Esc / a click elsewhere carries on as before. */
export function askStopFocus() {
  const tm = store.state.timer;
  if (!tm || tm.trackerId !== activeTracker(store.state).id) return;
  closeOverlays();
  const wasRunning = !isPaused(tm);
  pauseTimer(tm, nowMs());
  persist();
  render();
  openEnd({
    onSave: () => endFocus('save'),
    onTimeOnly: () => endFocus('time'),
    onDiscard: () => endFocus('discard'),
    onCancel: () => {
      if (!wasRunning || store.state.timer !== tm) return;
      resumeTimer(tm, nowMs());
      persist();
      render();
    },
  }, { sec: elapsedSec(tm, nowMs()), anchor: hourglassRect() });
}

/** @param {'save' | 'time' | 'discard'} mode */
function endFocus(mode) {
  const tm = store.state.timer;
  if (!tm) return;
  const t = timerTracker();
  const sec = elapsedSec(tm, nowMs());
  store.state.timer = null;
  if (!t || mode === 'discard') {
    persist();
    render();
    sfx.undo();
    toast('Session discarded', 'white');
  } else if (mode === 'time') {
    saveTimeOnly(t, sec);
  } else {
    logFocus(sec);
  }
}

/** Keep the minutes without a +1. @param {import('./model.js').Tracker} t @param {number} sec */
function saveTimeOnly(t, sec) {
  if (sec >= 1) addEntry(t, store.today, store.today, nowIso(), { sec, timeOnly: true });
  persist();
  render();
  sfx.focusPause();
  toast(sec >= 1 ? `${focusedLabel(sec)} focused · saved` : 'Nothing to save yet', 'white');
}

/** +1 with the session's time, the same way as the +1 button (so "ask each time" asks). @param {number} sec */
function logFocus(sec) {
  const t = activeTracker(store.state);
  if (t.money.enabled && t.money.askEachTime) {
    closeOverlays();
    openAmount({ onSubmit: (cents) => commitAdd({ cents, sec }), onCancel: () => saveTimeOnly(t, sec) },
      { cents: lastAmount(t), currency: t.money.currency });
    return;
  }
  commitAdd({ sec });
}

/** Time's up: switch to the session's tracker, turn the hourglass over, chime, +1. @param {boolean} [whileClosed] */
function finishFocus(whileClosed = false) {
  const tm = store.state.timer;
  const t = timerTracker();
  if (!tm) return;
  store.state.timer = null;
  if (!t) { persist(); render(); return; }
  if (activeTracker(store.state).id !== t.id) switchTracker(t.id);
  render();
  flipHourglass();
  sfx.chime();
  const c = hourglassCenter();
  fx.confetti(c.x, c.y, 90);
  logFocus(tm.durationSec);
  toast(`${whileClosed ? 'Completed while closed' : '+1'} · ${focusedLabel(tm.durationSec)} focused`);
}

/** Every few hundred ms: finish a session that's up, else redraw the sand + tab (cheap). */
export function tickFocus() {
  const tm = store.state.timer;
  if (!tm || !store.loaded) return;
  if (isFinished(tm, nowMs())) { finishFocus(); return; }
  renderFocus();
  renderTabTimer();
}

/** On launch: a session that ran out while the app was closed counts. */
export function finishFocusOnBoot() {
  const tm = store.state.timer;
  if (tm && isFinished(tm, nowMs())) finishFocus(true);
}

export { cancelEnd, isEndOpen };

/* ---------- trackers / tabs ---------- */

/** Slide the card in from the right (moving to a later tab) or the left. @param {boolean} fromRight */
function slideCard(fromRight) {
  const body = $('todayBody');
  body.classList.remove('swap-l', 'swap-r');
  retrigger(body, fromRight ? 'swap-r' : 'swap-l');
}

/** Show another tracker; the card slides in from that tab's side. @param {string} id */
export function switchTracker(id) {
  const from = tabIndex(activeTracker(store.state).id);
  const to = tabIndex(id);
  if (to < 0 || to === from) return;
  store.state.settings.activeTrackerId = id;
  persist();
  closeOverlays();
  render();
  refreshEditor(); // an open editor follows the active tracker
  slideCard(to > from);
  sfx.switch(to);
}

/** Next / previous tab, wrapping around (Ctrl+Tab / Ctrl+Shift+Tab). @param {number} delta */
export function cycleTracker(delta) {
  const list = visibleTrackers(store.state);
  const i = tabIndex(activeTracker(store.state).id);
  switchTracker(list[(i + delta + list.length) % list.length].id);
}

/** Ctrl+1…9. @param {number} index zero-based */
export function switchToIndex(index) {
  const t = visibleTrackers(store.state)[index];
  if (t) switchTracker(t.id);
}

/** "+" tab / Ctrl+T: add a tracker in the next free colour, select it, and open the editor on its name. */
export function newTracker() {
  const before = tabIndex(activeTracker(store.state).id);
  const t = addTracker(store.state, nowIso());
  persist();
  closeOverlays();
  render();
  slideCard(tabIndex(t.id) > before);
  sfx.goal();
  openTrackerEditor({ focus: 'name' });
}

/* ---------- tracker editor (always edits the active tracker) ---------- */

/** @type {import('./ui/editor.js').Handlers} */
const editorHandlers = {
  onField: editField,
  onPreset: pickPreset,
  onDelete: deleteActiveTracker,
  onClose: () => render(),
};

/** Gear button / right-click a tab / Ctrl+E. @param {{ focus?: string }} [opts] */
export function openTrackerEditor(opts = {}) {
  closeOverlays();
  openEditor(editorHandlers, opts);
}

export { closeAmount, isAmountOpen };

export { closeEditor, isEditorOpen };

/** One edit from the editor: validate + apply via fields.js, then save and redraw. @param {string} fieldId @param {unknown} value */
export function editField(fieldId, value) {
  const t = activeTracker(store.state);
  const changed = applyField(t, fieldId, value, { today: store.today });
  if (changed && fieldId === 'currency') store.state.settings.currency = t.money.currency; // new trackers start with it
  if (changed) focusSwitchedOff(t);
  if (changed) {
    persist();
    render();
    if (fieldId === 'color') sfx.switch(tabIndex(t.id));
  }
  refreshEditor(); // also snaps the control back if the value was rejected or clamped
}

/**
 * If that change turned the tracker's focus timer off mid-session, end the
 * session and keep its time (no +1). Caller saves + redraws.
 * @param {import('./model.js').Tracker} t
 */
function focusSwitchedOff(t) {
  if (isEndOpen()) cancelEnd();
  const sec = endTimerIfFocusOff(store.state, t, store.today, nowMs(), nowIso());
  if (sec === null) return;
  toast(sec >= 1 ? `Focus off · ${focusedLabel(sec)} kept, no +1` : 'Focus off · session ended', 'white');
}

/** @param {string} presetId */
export function pickPreset(presetId) {
  const t = activeTracker(store.state);
  if (!applyPreset(t, presetId, store.today)) return;
  focusSwitchedOff(t); // a preset without focus turns the timer off
  persist();
  render();
  refreshEditor();
  sfx.add(3);
}

/** Delete the active tracker after backing up the file (the editor already asked to confirm). */
export async function deleteActiveTracker() {
  const t = activeTracker(store.state);
  try {
    await backupNow('pre-delete');
  } catch (e) {
    reportFailure('Backup before delete')(e);
    return;
  }
  if (!deleteTracker(store.state, t.id)) {
    toast('Your only tracker can’t be deleted', 'amber');
    return;
  }
  closeEditor();
  persist();
  render();
  slideCard(false);
  sfx.undo();
  toast(`Deleted ${t.name} · backup saved`, 'white');
}

/** Begin inline renaming of a tab. @param {string} id */
export function startRename(id) {
  beginRename(id, (name) => {
    const t = store.state.trackers.find((x) => x.id === id);
    if (!t || !rename(t, name)) return;
    persist();
    render();
    refreshEditor();
  });
}

/** +1 / −1 on the day open in the heatmap popover. @param {number} delta */
export function editOpenDay(delta) {
  const key = popoverKey();
  if (!key) return;
  const t = activeTracker(store.state);
  if (delta > 0) addEntry(t, key, store.today, nowIso(), { manual: key !== store.today });
  else if (!removeLastEntry(t, key)) return;
  persist();
  render();
  retrigger(el.popCount, delta > 0 ? 'bump' : 'drop');
  if (delta > 0) sfx.add(entriesOf(t, key)); else sfx.undo();
}

/** Footer − / +: moves the goal by one step of the tracker. @param {number} delta */
export function changeGoal(delta) {
  const t = activeTracker(store.state);
  setGoal(t, (t.goal ?? 0) + delta * t.step, store.today);
  persist();
  render();
}

export function toggleSound() {
  const s = store.state.settings;
  s.sound = !s.sound;
  persist();
  render();
  if (s.sound) sfx.add(1);
}

/** Apply the saved always-on-top setting to the window. @param {boolean} on */
export const applyPin = (on) => api.setPinned(on).catch(reportFailure('Pin'));

export function togglePin() {
  const s = store.state.settings;
  s.pinned = !s.pinned;
  persist();
  render();
  applyPin(s.pinned);
  toast(s.pinned ? 'Pinned on top' : 'Unpinned', 'white');
}

export async function exportHistory() {
  try {
    await flushSaves();
    const path = await api.exportData(`tickblock-${store.today}.json`, toJson(store.state), toCsv(store.state));
    if (path) toast('Exported', 'white');
  } catch (e) {
    reportFailure('Export')(e);
  }
}

/** Merge a JSON or CSV file into history, after backing up the current file. */
export async function importHistory() {
  try {
    await flushSaves();
    const file = await api.pickImportFile();
    if (!file) return;
    const parsed = parseImport(file.name, file.text, nowIso());
    await backupNow('pre-import');
    const res = parsed.kind === 'rows'
      ? mergeRows(store.state, parsed.rows, nowIso())
      : mergeState(store.state, parsed.state);
    persist();
    render();
    const extra = res.newTrackers ? ` · ${res.newTrackers} new tracker${res.newTrackers > 1 ? 's' : ''}` : '';
    toast(`Imported · ${res.added} new · ${res.updated} updated${extra}`, 'white');
  } catch (e) {
    reportFailure('Import')(e);
  }
}

export const openDataFolder = () => api.openFolder().catch(reportFailure('Open folder'));
export const minimizeWindow = () => api.minimize().catch(reportFailure('Minimize'));

export async function closeWindow() {
  await flushSaves();
  api.close().catch(reportFailure('Close'));
}
