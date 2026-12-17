// What every button / shortcut does: change state, save, redraw, give feedback.
import { api } from './api.js';
import { applyField } from './fields.js';
import { fx, floater, reduceMotion, sfx, toast } from './fx/juice.js';
import { dropTracker, findGroup, foldGroup, groupWith, moveGroup, noteActive, openGroup, renameGroup, ungroup } from './groups.js';
import { mergeRows, mergeState, parseImport, toCsv, toJson } from './io.js';
import {
  activeTracker, addEntry, bestExcept, countOf, dayLabel, entriesOf, lastAmount, milestoneCrossed, parseDayKey, progress,
  removeLastEntry, setGoal, streakInfo, total,
} from './model.js';
import { clockText, minutesOfDay } from './manualentry.js';
import { miniView } from './miniview.js';
import { formatMoney } from './money.js';
import { parseRates, plausibleRates } from './rates.js';
import { backupNow, celebrateOnce, flushSaves, persist, store } from './store.js';
import {
  ADJUST_SEC, adjustTimer, elapsedSec, finishTimer, formatDuration, isDone, isFinished, isPaused, nextRunMinutes, pauseTimer, resumeTimer, startTimer,
  stepMinutes, timerSnapshot,
} from './timer.js';
import { addTracker, applyPreset, blocksFocusOff, deleteTracker, renameTracker as rename, visibleTrackers } from './trackers.js';
import { closeAmount, isAmountOpen, openAmount, submitAmount } from './ui/amount.js';
import { cancelCloseAsk, closeAskKey, isCloseAskOpen, openCloseAsk } from './ui/closeask.js';
import { $, el, retrigger } from './ui/dom.js';
import { FOLD_MS, foldDelta } from './ui/fold.js';
import { closeEditor, isEditorOpen, openEditor, refreshEditor } from './ui/editor.js';
import { cancelEnd, endKey, focusedLabel, hideEnd, isEndOpen, openEnd, resetEndName } from './ui/endsession.js';
import { renderFocus, shakeFocusTime } from './ui/focus.js';
import { popMiniButtons } from './ui/minibtn.js';
import { gameCenter, kickGame, shakeGameTime } from './ui/game.js';
import { closeGroupMenu, openGroupMenu } from './ui/groupmenu.js';
import { closeLog, isLogOpen, openLog, submitLog } from './ui/logentry.js';
import { closePopover, popoverKey } from './ui/popover.js';
import { render } from './ui/render.js';
import { beginGroupRename, beginRename, flashTab, groupTab, renderTabTimer, tabIndex } from './ui/tabs.js';

const nowIso = () => new Date().toISOString();

/** Turn a failed backend call into a visible toast instead of a silent error. @param {string} what */
const reportFailure = (what) => (/** @type {unknown} */ e) => toast(`${what} failed: ${e}`, 'amber');

let fetchingRates = false;

/**
 * Get today's exchange rates, once a day, when a box that asks an amount opens. Being
 * offline isn't reported here: most amounts need no rate. One that does says so (onNoRate,
 * and the toast in commitAdd when the rate is from another day).
 */
async function refreshRates() {
  const { today } = store;
  if (fetchingRates || store.state.settings.rates?.checked === today) return;
  fetchingRates = true;
  try {
    const rates = parseRates(await api.fetchRates(), today);
    if (rates && plausibleRates(rates, store.state.settings.rates)) {
      store.state.settings.rates = rates;
      persist();
    }
  } catch { /* see above */ } finally {
    fetchingRates = false;
  }
}

/** For the boxes that ask an amount: the currency was switched, or there's no rate for it yet. */
const moneyHandlers = {
  onCurrency: () => sfx.tick(1),
  onNoRate: () => {
    toast('No exchange rate yet · go online and try again', 'amber');
    refreshRates();
  },
};

/** Can this tracker's +1s get a name (NAME EACH +1 on)? @param {import('./model.js').Tracker} t */
const namesOn = (t) => t.entryNames !== 'off';

/**
 * +1 button / Space / Enter. On a money tracker that asks each time, or one with
 * NAME EACH +1 set to ALWAYS, this opens the ask box (amount and / or NAME; while it's
 * open, it accepts what's typed there).
 */
export function addOne() {
  const t = activeTracker(store.state);
  if (isAmountOpen()) { submitAmount(); return; }
  if (isLogOpen()) { submitLog(); return; }
  const askMoney = t.money.enabled && t.money.askEachTime;
  if (askMoney || t.entryNames === 'always') {
    closeOverlays();
    if (askMoney) refreshRates();
    openAmount({ ...moneyHandlers, onSubmit: ({ paid, name }) => commitAdd({ ...paid, name }) }, {
      money: askMoney ? { cents: lastAmount(t), currency: t.money.currency } : null,
      names: namesOn(t) ? t : null,
    });
    return;
  }
  commitAdd();
}

/**
 * Shift+click on +1: the LOG +1 box, to record a +1 by hand at a time earlier today.
 * Every tracker gets the AT time; focus trackers also a FOCUS TIME switch + minutes
 * (an entry that counts as a session, with or without its time, like END SESSION's
 * SAVE +1; the switch starts from LOG TIME and changes only this +1); money trackers that ask each time also the amount; NAME EACH +1 a NAME. A running timer is left
 * alone. Clicking +1 again while the box is open records it.
 */
export function addOneManual() {
  const t = activeTracker(store.state);
  if (isLogOpen()) { submitLog(); return; }
  closeOverlays();
  const session = t.focus.enabled;
  const ask = t.money.enabled && t.money.askEachTime;
  if (ask) refreshRates();
  openLog({
    ...moneyHandlers,
    onSubmit: ({ at, sec, paid, name }) => {
      commitAdd({ ...paid, at, sec, session: session || undefined, name });
      const clock = clockText(minutesOfDay(new Date(at)));
      toast(sec ? `+1 · ${formatDuration(sec)} logged at ${clock}` : `+1 at ${clock}`, 'white');
    },
  }, {
    clock: clockText(minutesOfDay(new Date())),
    focus: session ? { minutes: t.focus.minutes, logTime: t.focus.logTime } : null,
    money: ask ? { cents: lastAmount(t), currency: t.money.currency } : null,
    names: namesOn(t) ? t : null,
  });
}

/** Close the small overlays that belong to the current card (amount box, LOG +1 box, day popover). */
function closeOverlays() {
  closeAmount();
  closeLog();
  closePopover();
  closeGroupMenu();
}

/**
 * Log one entry on today (with `cents` when an amount was typed, + `orig` if it was in
 * another currency; `session` and maybe
 * `sec` for a focus session; `at` = an ISO time to stamp it with, for one logged by
 * hand; `name` = its name, if one was typed), save, redraw, celebrate.
 * @param {{ cents?: number, orig?: import('./model.js').Orig, sec?: number, session?: boolean, at?: string, name?: string }} [opts]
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
  const shown = entry.orig ?? { cents: entry.cents ?? 0, currency: t.money.currency };
  floater(paid ? `+${formatMoney(shown.cents, shown.currency)}` : `+${t.step}`, cx, r.top - 4);
  sfx.add(entriesOf(t, today));
  if (paid && entry.cents) sfx.coin();
  const rateDay = store.state.settings.rates?.checked;
  if (entry.orig && rateDay && rateDay !== today) toast(`Exchange rate from ${dayLabel(parseDayKey(rateDay))} used`, 'amber');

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

/* ---------- focus timer (state in timer.js, the well in ui/game.js, ▶ in ui/focus.js) ---------- */
// A session ends only through the END SESSION popup: SAVE +1 (with its time when
// its LOG TIME box is ticked; the box starts from the tracker's LOG TIME setting and
// changes only that save) or DISCARD. When time runs out the session holds at 0
// ("done") and the popup opens by itself. The mini timer's +1 and the notification's
// Save +1 follow the setting.

const nowMs = () => Date.now();
/** The tracker the session belongs to. */
const timerTracker = () => {
  const tm = store.state.timer;
  return tm ? store.state.trackers.find((t) => t.id === tm.trackerId) : undefined;
};

/** ▶ / ❚❚ / ✓ or F: start the default length, pause / resume, or (time's up) reopen SAVE / DISCARD. */
export function focusPrimary() {
  const s = store.state;
  const t = activeTracker(s);
  if (!t.focus.enabled || isEndOpen()) return;
  const tm = s.timer;
  if (tm && tm.trackerId !== t.id) { // one session at a time: go to it
    const other = timerTracker();
    if (!other) return;
    const waiting = isDone(tm);
    toast(waiting ? `Session waiting on ${other.name}` : `Focus running on ${other.name}`, 'white');
    switchTracker(other.id);
    if (waiting) askStopFocus({ afterSlide: true });
    return;
  }
  if (tm && isFinished(tm, nowMs())) { finishFocus(); return; } // ran out a moment before the tick noticed
  if (tm && isDone(tm)) { askStopFocus(); return; }
  closeOverlays();
  if (tm) { pauseOrResume(tm); return; }
  s.timer = startTimer(t.id, nextRunMinutes(store.nextRun, t), nowMs(), nowIso());
  store.nextRun = null; // the pick was for this run only
  persist();
  render();
  kickGame();
  sfx.focusStart();
}

/** ❚❚ / ▶ on a session that isn't done: pause it, or carry on. @param {import('./timer.js').Timer} tm */
function pauseOrResume(tm) {
  if (!isPaused(tm)) {
    pauseTimer(tm, nowMs());
    persist();
    render();
    sfx.focusPause();
    return;
  }
  resumeTimer(tm, nowMs());
  store.nextRun = null;
  persist();
  render();
  kickGame();
  sfx.focusStart();
}

/**
 * ‹ › / ← →: a minute less or more — while paused (not once time is up), or with
 * no session at all, for the next run only. Returns whether it applied. @param {number} dir
 */
export function adjustFocus(dir) {
  const tm = store.state.timer;
  if (!tm) return adjustNextRun(dir);
  if (tm.trackerId !== activeTracker(store.state).id || !isPaused(tm) || isDone(tm) || isEndOpen()) return false;
  if (!adjustTimer(tm, dir * ADJUST_SEC)) { shakeGameTime(); return false; }
  persist();
  renderFocus();
  renderTabTimer();
  sfx.tick(dir);
  return true;
}

/** Before starting: change the next run's length on the ▶ button (not the tracker's default). @param {number} dir */
function adjustNextRun(dir) {
  const t = activeTracker(store.state);
  if (!t.focus.enabled || isEndOpen() || isLogOpen() || isAmountOpen()) return false;
  const now = nextRunMinutes(store.nextRun, t);
  const next = stepMinutes(now, dir);
  if (next === now) { shakeFocusTime(); return false; }
  store.nextRun = { trackerId: t.id, minutes: next };
  renderFocus();
  sfx.tick(dir);
  return true;
}

/**
 * The session's tracker while its SAVE / DISCARD (or the amount box after SAVE) is
 * waiting for an answer: switching away hides the box, switching back opens it again.
 * Esc forgets it (the session stays paused / done until ■ / ✓). In memory only.
 * @type {string | null}
 */
let endWaiting = null;

/**
 * ■ (or the tick once time is up): pause and ask SAVE +1 / DISCARD in the middle of the
 * window. Esc just closes the box: the session stays paused (or, once time is up, done)
 * — like after ❚❚ — and ■ / the tick opens it again.
 * @param {{ afterSlide?: boolean }} [opts] afterSlide = the card is sliding in after a
 *   tab switch; open once it has settled
 */
export function askStopFocus(opts = {}) {
  const tm = store.state.timer;
  const t = activeTracker(store.state);
  if (!tm || tm.trackerId !== t.id || isEndOpen()) return;
  closeOverlays();
  pauseTimer(tm, nowMs()); // past its end this leaves 0 left = done
  persist();
  render();
  endWaiting = t.id;
  const show = () => {
    if (store.state.timer !== tm || isEndOpen() || isAmountOpen() || activeTracker(store.state).id !== t.id) return;
    openEnd({
      onSave: saveFocus,
      onDiscard: discardFocus,
      onCancel: () => { endWaiting = null; }, // Esc leaves the session paused (see above)
    }, {
      sec: elapsedSec(tm, nowMs()), done: isDone(tm), logTime: t.focus.logTime,
      names: namesOn(t) ? t : null, askName: t.entryNames === 'always',
    });
  };
  if (opts.afterSlide && !reduceMotion) setTimeout(show, 340);
  else show();
}

/**
 * SAVE +1: a +1 marked as a focus session, with its time if LOG TIME is ticked (and the NAME typed).
 * @param {string} [name]
 * @param {boolean} [logTime] the END SESSION box; from the mini timer / notification, the tracker's setting
 */
function saveFocus(name = '', logTime) {
  const tm = store.state.timer;
  const t = timerTracker();
  if (!tm || !t) return;
  const done = isDone(tm);
  const sec = elapsedSec(tm, nowMs());
  const logged = (logTime ?? t.focus.logTime) && sec >= 1;
  /** @param {import('./rates.js').Paid} [paid] */
  const finish = (paid) => {
    if (store.state.timer !== tm) return; // already ended another way
    store.state.timer = null;
    endWaiting = null;
    resetEndName();
    if (activeTracker(store.state).id !== t.id) switchTracker(t.id);
    commitAdd({ ...paid, session: true, sec: logged ? sec : undefined, name });
    if (done) turnOver(true);
    toast(logged ? `+1 · ${focusedLabel(sec)} logged` : '+1 · time not logged', 'white');
  };
  if (t.money.enabled && t.money.askEachTime) {
    // Ask the amount like any +1, in the middle like SAVE / DISCARD; Esc leaves the session as it was.
    refreshRates();
    openAmount({ ...moneyHandlers, onSubmit: ({ paid }) => finish(paid), onCancel: () => { endWaiting = null; } },
      { money: { cents: lastAmount(t), currency: t.money.currency }, names: null }, { modal: true });
    return;
  }
  finish();
}

/** DISCARD: drop the session; nothing is logged. */
function discardFocus() {
  const tm = store.state.timer;
  if (!tm) return;
  const done = isDone(tm);
  store.state.timer = null;
  endWaiting = null;
  resetEndName();
  persist();
  render();
  if (done) turnOver(false);
  sfx.undo();
  toast('Session discarded', 'white');
}

/** A finished session was dealt with: the full well gives way to the heatmap again. @param {boolean} saved */
function turnOver(saved) {
  sfx.flip();
  if (saved) {
    const c = gameCenter();
    fx.confetti(c.x, c.y, 70);
  }
}

/**
 * Time's up: hold the session at 0, chime, go to its tab and ask SAVE +1 / DISCARD.
 * Nothing is logged until the user chooses. @param {boolean} [whileClosed]
 */
function finishFocus(whileClosed = false) {
  const tm = store.state.timer;
  const t = timerTracker();
  if (!tm) return;
  if (!t) { store.state.timer = null; persist(); render(); return; }
  finishTimer(tm);
  persist();
  const switched = activeTracker(store.state).id !== t.id;
  if (switched) switchTracker(t.id);
  render();
  kickGame();
  sfx.chime();
  syncTaskbar();
  syncMini();
  if (whileClosed) toast('Session finished while the app was closed', 'white');
  promptDone(switched);
}

/** Open SAVE / DISCARD for a finished session, unless the editor, the amount box or the LOG +1 box is in use (then the full well waits, pulsing). @param {boolean} afterSlide */
function promptDone(afterSlide) {
  if (isEditorOpen() || isAmountOpen() || isLogOpen()) {
    toast("Time's up · press F to save or discard", 'white');
    return;
  }
  askStopFocus({ afterSlide });
}

/**
 * Every few hundred ms (and when the Rust side says time's up): notice time running
 * out, else redraw the well + tab (cheap).
 */
export function tickFocus() {
  if (!store.loaded) return;
  syncTaskbar(); // also with no session, so SAVE / DISCARD clear the taskbar
  syncMini();
  const tm = store.state.timer;
  if (!tm) return;
  if (isFinished(tm, nowMs())) { finishFocus(); return; }
  renderFocus();
  renderTabTimer();
}

let sentSnapshot = '';
let syncFailed = false;
/**
 * Tell the Rust side (taskbar title + bar, finishing while minimized) about the session,
 * only when it changed: a running session's snapshot stays the same as time passes.
 */
function syncTaskbar() {
  const tm = store.state.timer;
  const snap = JSON.stringify(timerSnapshot(tm, timerTracker()?.name ?? ''));
  if (snap === sentSnapshot) return;
  sentSnapshot = snap;
  api.timerSync(JSON.parse(snap)).catch((e) => {
    sentSnapshot = ''; // try again next tick, but only say so once
    if (!syncFailed) { syncFailed = true; reportFailure('Taskbar timer')(e); }
  });
}

/**
 * The Rust side keeps time while the window is minimized (page timers slow down then):
 * when it says time's up, run the tick now. Its warnings (e.g. no notification) are toasts.
 */
export function listenForTimer() {
  api.onTimerFinished(tickFocus).catch(reportFailure('Timer events'));
  api.onTimerWarning((msg) => toast(msg, 'amber')).catch(reportFailure('Timer events'));
  api.onFocusAction(focusAction).catch(reportFailure('Timer events'));
}

/**
 * The "focus done" notification was clicked: SAVE +1 answers the waiting session without
 * opening the window (a money tracker that asks the amount brings it back for the amount
 * box, and a tracker with NAME EACH +1 on ALWAYS brings it back with SAVE / DISCARD and the
 * NAME field). DISCARD… asks first: the Rust side already showed the window, and SAVE / DISCARD
 * opens on the session's tab. `open` = the toast itself; the window is back, where
 * SAVE / DISCARD is waiting. A click after the session was answered in the app does nothing.
 * @param {'save' | 'discard' | 'open'} action
 */
function focusAction(action) {
  tickFocus(); // the page may not have noticed time running out yet
  if (action === 'discard') askDiscard();
  else answerDone(action);
}

/** DISCARD… from the notification: show SAVE +1 / DISCARD for the finished session, on its tab. */
function askDiscard() {
  const tm = store.state.timer;
  const t = timerTracker();
  if (!tm || !t || !isDone(tm) || isAmountOpen()) return;
  api.showWindow().catch(reportFailure('Show window'));
  if (activeTracker(store.state).id !== t.id) { switchTracker(t.id); askStopFocus({ afterSlide: true }); }
  else askStopFocus();
}

/**
 * SAVE +1 / DISCARD for a finished session from outside the window (the notification, the
 * mini timer's +1 / ✕). Does nothing unless a finished session is waiting. With NAME EACH +1
 * on ALWAYS, save shows the window with SAVE / DISCARD instead, so the name can be typed.
 * @param {'save' | 'discard' | 'open'} action
 */
function answerDone(action) {
  const tm = store.state.timer;
  const t = timerTracker();
  if (!tm || !t || !isDone(tm) || action === 'open' || isAmountOpen()) return; // amount box open = SAVE already chosen in the app
  hideEnd();
  if (action === 'discard') discardFocus();
  else if (t.entryNames === 'always') {
    // No room to type a name out there: bring the window up with SAVE +1 / DISCARD and its NAME field.
    api.showWindow().catch(reportFailure('Show window'));
    if (activeTracker(store.state).id !== t.id) { switchTracker(t.id); askStopFocus({ afterSlide: true }); }
    else askStopFocus();
  } else {
    if (t.money.enabled && t.money.askEachTime) {
      api.showWindow().catch(reportFailure('Show window'));
      if (activeTracker(store.state).id !== t.id) switchTracker(t.id);
    }
    saveFocus();
  }
  // The page's tick is stopped while the window is hidden: tell the taskbar / tray now (✓ off).
  syncTaskbar();
  syncMini();
}

/* ---------- mini timer (a small always-on-top window: src/mini.js, src-tauri/src/mini.rs) ---------- */
// It's only a view: this page sends it what to show and runs its buttons, so the
// timer's rules stay here. It works with the main window hidden in the tray too.

let sentMini = '';
let miniFailed = false;
/** Send the mini window its view, only when it changed (or `force`, after it (re)loaded). @param {boolean} [force] */
function syncMini(force = false) {
  if (!store.miniOpen) return;
  const view = JSON.stringify(miniView(store.state, store.nextRun));
  if (view === sentMini && !force) return;
  sentMini = view;
  api.sendMiniView(JSON.parse(view)).catch((e) => {
    sentMini = ''; // try again next tick, but only say so once
    if (!miniFailed) { miniFailed = true; reportFailure('Mini timer')(e); }
  });
}

/**
 * A mini window button. START = ▶ on the active tab; ❚❚ / ▶ work on the session
 * whatever tab it's on; ■ brings the main window back with SAVE +1 / DISCARD on the
 * session's tab; once time is up +1 / ✕ save or discard right away, like the
 * notification; a double-click (`show`) just brings it back (the mini page already asked
 * Rust to show the window for ■ and `show`; asking again here is harmless);
 * × (`close`) closes the mini window, like its button on the card.
 * @param {import('./api.js').MiniAction} action
 */
function miniAction(action) {
  if (action === 'close') { if (store.miniOpen) toggleMini(); return; }
  tickFocus(); // the page may not have noticed time running out yet (its tick stops while hidden)
  const tm = store.state.timer;
  if (action === 'show') {
    api.showWindow().catch(reportFailure('Show window'));
  } else if (action === 'start') {
    if (!tm) focusPrimary();
  } else if (action === 'save' || action === 'discard') {
    answerDone(action);
    return; // answerDone already told the taskbar + mini
  } else if (action === 'pause' || action === 'resume') {
    if (tm && !isDone(tm) && !isEndOpen() && isPaused(tm) === (action === 'resume')) pauseOrResume(tm);
  } else if (action === 'stop') {
    const t = timerTracker();
    if (tm && t) {
      api.showWindow().catch(reportFailure('Show window'));
      if (activeTracker(store.state).id !== t.id) { switchTracker(t.id); askStopFocus({ afterSlide: true }); }
      else askStopFocus();
    }
  }
  syncTaskbar();
  syncMini();
}

/** The mini button (on the card / in the well) or M: open or close the mini window. */
export async function toggleMini() {
  try {
    if (store.miniOpen) await api.miniClose();
    else await api.miniOpen();
    store.miniOpen = !store.miniOpen;
    render();
    popMiniButtons();
    sfx.tick(store.miniOpen ? 1 : -1);
    syncMini(true);
  } catch (e) {
    reportFailure('Mini timer')(e);
  }
}

/** On launch: is the mini window open (it reopens by itself)? Then listen to it. */
export function listenForMini() {
  const opened = () => { store.miniOpen = true; render(); syncMini(true); };
  api.miniIsOpen().then((open) => { if (open) opened(); }).catch(reportFailure('Mini timer'));
  api.onMiniHello(opened).catch(reportFailure('Mini timer events'));
  api.onMiniAction(miniAction).catch(reportFailure('Mini timer events'));
  api.onMiniClosed(() => { store.miniOpen = false; render(); }).catch(reportFailure('Mini timer events'));
}

/** On launch: a session that ran out while the app was closed, or was left waiting, asks SAVE +1 / DISCARD. */
export function finishFocusOnBoot() {
  const tm = store.state.timer;
  syncTaskbar();
  if (!tm) return;
  if (isFinished(tm, nowMs())) { finishFocus(true); return; }
  const t = timerTracker();
  if (!isDone(tm) || !t) return;
  const switched = activeTracker(store.state).id !== t.id;
  if (switched) switchTracker(t.id);
  promptDone(switched);
}

/** Switching FOCUS off (or a preset without it) waits until the session is saved or discarded. */
function refuseFocusOff() {
  toast('Save or discard the focus session first', 'amber');
}

export { cancelEnd, endKey, isEndOpen };

/* ---------- trackers / tabs ---------- */

/** Slide the card in from the right (moving to a later tab) or the left. @param {boolean} fromRight */
function slideCard(fromRight) {
  const body = $('todayBody');
  body.classList.remove('swap-l', 'swap-r');
  retrigger(body, fromRight ? 'swap-r' : 'swap-l');
  retrigger(/** @type {Element} */ (document.querySelector('main')), 'dip'); // the accent snaps; this softens it
}

/**
 * Show another tracker; the card slides in from that tab's side. A tracker in a folded
 * group opens that group (Ctrl+Tab, Ctrl+1..9, a session ending on it…).
 * @param {string} id @param {{ quiet?: boolean }} [opts] quiet = no switch sound (the caller plays its own)
 */
export function switchTracker(id, opts = {}) {
  const from = tabIndex(activeTracker(store.state).id);
  const to = tabIndex(id);
  if (to < 0) return;
  const opened = noteActive(store.state, id);
  if (to === from) {
    if (opened) { persist(); render(); }
    return;
  }
  store.state.settings.activeTrackerId = id;
  store.nextRun = null; // a picked length is forgotten on tab switch
  persist();
  hideEnd(); // SAVE / DISCARD waits (endWaiting) until its tab is back
  closeOverlays();
  render();
  refreshEditor(); // an open editor follows the active tracker
  slideCard(to > from);
  if (!opts.quiet) sfx.switch(to);
  if (endWaiting === id && store.state.timer?.trackerId === id) askStopFocus({ afterSlide: true });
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

/** A tab dragged to a place in the strip: in group `gid` there, or outside any group (null). @param {string} id @param {number} toIndex @param {string | null} gid */
export function dropTab(id, toIndex, gid) {
  if (!dropTracker(store.state, id, toIndex, gid)) return;
  persist();
  render();
  sfx.drop();
}

/** Feedback while a tab is dragged; the drop handlers do the move. @type {import('./ui/tabdrag.js').DragHandlers} */
export const tabDrag = {
  lift: () => sfx.lift(),
  slot: (dir) => sfx.tick(dir),
  ready: () => sfx.tick(1),
  dropTab,
  merge: groupTabs,
  dropGroup: moveGroupTo,
};

/* ---------- tab groups (groups.js) ---------- */

/** Click a group tab: fold it, or open it (folding any other) and go to the tracker last used in it. @param {string} gid */
export function toggleGroup(gid) {
  const s = store.state;
  closeOverlays();
  if (foldGroup(s, gid)) {
    persist();
    render();
    sfx.fold(false);
    return;
  }
  const id = openGroup(s, gid);
  if (!id) return;
  sfx.fold(true);
  if (id !== activeTracker(s).id) switchTracker(id, { quiet: true });
  else { persist(); render(); }
}

/** A tab dropped onto another tab or group tab: group them (a new group asks for its name). @param {string} dragId @param {string} targetId */
export function groupTabs(dragId, targetId) {
  const s = store.state;
  const before = new Set(s.groups.map((g) => g.id));
  const gid = groupWith(s, dragId, targetId);
  if (!gid) return;
  openGroup(s, gid); // the group opens so the dropped tab stays in sight; the active tracker stays
  persist();
  render();
  sfx.drop();
  flashTab(dragId);
  if (!before.has(gid)) startGroupRename(gid);
}

/** Double-click a group tab, or RENAME in its menu. @param {string} gid */
export function startGroupRename(gid) {
  beginGroupRename(gid, (name) => {
    if (!renameGroup(store.state, gid, name)) return;
    persist();
    render();
  });
}

/** UNGROUP: the trackers stay where they are, as plain tabs. @param {string} gid */
export function ungroupTabs(gid) {
  const g = findGroup(store.state, gid);
  if (!g || !ungroup(store.state, gid)) return;
  persist();
  render();
  sfx.fold(false);
  toast(`Ungrouped ${g.name}`, 'white');
}

/** Right-click a group tab. @param {string} gid */
export function openGroupMenuFor(gid) {
  const anchor = groupTab(gid);
  if (!anchor) return;
  closeOverlays();
  openGroupMenu(anchor, { rename: () => startGroupRename(gid), ungroup: () => ungroupTabs(gid) });
}

/** A group tab dragged to another place: the whole group moves. @param {string} gid @param {number} toIndex first member's new index among visible trackers */
export function moveGroupTo(gid, toIndex) {
  if (!moveGroup(store.state, gid, toIndex)) return;
  persist();
  render();
  sfx.drop();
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

export { closeLog, isLogOpen };

export { closeEditor, isEditorOpen };

/** One edit from the editor: validate + apply via fields.js, then save and redraw. @param {string} fieldId @param {unknown} value */
function editField(fieldId, value) {
  const t = activeTracker(store.state);
  if (blocksFocusOff(store.state, t, { fieldId, value })) {
    refuseFocusOff();
    refreshEditor(); // snaps the switch back on
    return;
  }
  const changed = applyField(t, fieldId, value, { today: store.today });
  if (changed && fieldId === 'currency') store.state.settings.currency = t.money.currency; // new trackers start with it
  if (changed && fieldId === 'focusMinutes') store.nextRun = null; // show the new default, not an old pick
  if (changed) {
    persist();
    render();
    if (fieldId === 'color') sfx.switch(tabIndex(t.id));
  }
  refreshEditor(); // also snaps the control back if the value was rejected or clamped
}

/** @param {string} presetId */
function pickPreset(presetId) {
  const t = activeTracker(store.state);
  if (blocksFocusOff(store.state, t, { presetId })) { refuseFocusOff(); return; }
  if (!applyPreset(t, presetId, store.today)) return;
  store.nextRun = null; // a preset may bring its own minutes
  persist();
  render();
  refreshEditor();
  sfx.add(3);
}

/** Delete the active tracker after backing up the file (the editor already asked to confirm). */
async function deleteActiveTracker() {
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

/** Fold / unfold the stat tiles: the row collapses and the window loses (or gets back) its height. Silent. */
export function toggleStatsFold() {
  const s = store.state.settings;
  const delta = foldDelta(); // measured while the row is still open
  s.statsFolded = !s.statsFolded;
  persist();
  render();
  api.animateHeight(s.statsFolded ? -delta : delta, reduceMotion ? 0 : FOLD_MS).catch(reportFailure('Fold'));
}

/** The page's natural height in CSS px: down to the footer's bottom edge. */
const pageHeight = () => document.querySelector('footer').getBoundingClientRect().bottom;

/** Size the window to end exactly at the footer and lock its height there. Skipped mid-fold (the
 *  fold resizes the window itself, then locks it); no-op when it already fits. */
export function fitWindow() {
  if (document.querySelector('.stats.folding')) return;
  const h = pageHeight();
  if (Math.abs(h - innerHeight) < 1) return;
  api.fitHeight(h).catch(reportFailure('Window size'));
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

/* ---------- window: X, tray ---------- */

/** Save, then close the window (which ends the app). */
async function quitApp() {
  await flushSaves();
  api.close().catch(reportFailure('Close'));
}

const hideToTray = () => api.hideToTray().catch(reportFailure('Hide to tray'));

/** The title bar's X: QUIT or TO TRAY as saved; the first time it asks (ui/closeask.js). */
export function closeWindow() {
  const how = store.state.settings.closeAction;
  if (how === 'quit') quitApp();
  else if (how === 'tray') hideToTray();
  else if (!isCloseAskOpen()) {
    closeAmount();
    closeLog();
    closePopover();
    openCloseAsk(chooseCloseAction);
  }
}

/** The answer in the X BUTTON box: remember it, then do it. @param {'quit' | 'tray'} choice */
function chooseCloseAction(choice) {
  store.state.settings.closeAction = choice;
  persist();
  render();
  sfx.tick(1);
  if (choice === 'quit') quitApp();
  else hideToTray();
}

/** ≡ menu: X: QUIT ↔ X: TRAY (X: ASK, the unchosen start, goes to QUIT). */
export function cycleCloseAction() {
  const s = store.state.settings;
  s.closeAction = s.closeAction === 'quit' ? 'tray' : 'quit';
  persist();
  render();
  sfx.tick(s.closeAction === 'tray' ? 1 : -1);
}

/** Quit in the tray menu: save first, then exit. */
export function listenForTray() {
  api.onTrayQuit(async () => {
    await flushSaves();
    api.quit().catch(reportFailure('Quit'));
  }).catch(reportFailure('Tray events'));
}

export { cancelCloseAsk, closeAskKey, isCloseAskOpen };
