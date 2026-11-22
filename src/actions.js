// What every button / shortcut does: change state, save, redraw, give feedback.
import { api } from './api.js';
import { fx, floater, sfx, toast } from './fx/juice.js';
import { bestExcept, changeDay, countOf, milestoneCrossed, progress, setGoal, streakInfo, total } from './model.js';
import { flushSaves, persist, replaceState, store } from './store.js';
import { el, retrigger } from './ui/dom.js';
import { popoverKey } from './ui/popover.js';
import { render } from './ui/render.js';

const nowIso = () => new Date().toISOString();

/** Turn a failed backend call into a visible toast instead of a silent error. @param {string} what */
const reportFailure = (what) => (/** @type {unknown} */ e) => toast(`${what} FAILED: ${e}`, 'amber');

export function addOne() {
  const { state, today, celebrated } = store;
  const prevBest = bestExcept(state, today);
  const prevTotal = total(state);
  changeDay(state, today, +1, today, nowIso());
  persist();
  const { count: n, goal } = progress(state, today);

  render({ bump: true });
  retrigger(el.count, 'bump');
  retrigger(el.add, 'press');
  setTimeout(() => el.add.classList.remove('press'), 120);

  const r = el.add.getBoundingClientRect();
  const cx = r.left + r.width * (0.3 + Math.random() * 0.4);
  fx.burst(cx, r.top + 6, 16);
  floater('+1', cx, r.top - 4);
  sfx.add(n);

  // Goal and personal best can land on the same click; celebrate both.
  const hitGoal = n === goal && celebrated.goal !== today;
  const newBest = prevBest > 0 && n === prevBest + 1 && celebrated.best !== today;
  if (hitGoal) celebrated.goal = today;
  if (newBest) celebrated.best = today;
  if (hitGoal || newBest) {
    setTimeout(() => {
      const c = el.count.getBoundingClientRect();
      if (hitGoal) {
        fx.confetti(innerWidth / 2, c.top + c.height / 2, 180);
        retrigger(el.flash, 'go');
        sfx.goal();
        const { streak } = streakInfo(store.state, today);
        toast(streak > 1 ? `GOAL HIT · ${streak}-DAY STREAK` : 'DAILY GOAL HIT');
      } else {
        fx.confetti(innerWidth / 2, c.top, 90);
        sfx.best();
      }
      if (newBest) toast(`NEW PERSONAL BEST · ${n}`, 'magenta');
    }, 120);
  }

  const milestone = milestoneCrossed(prevTotal, prevTotal + 1);
  if (milestone) toast(`${milestone} TASKS ALL-TIME`, 'amber');
}

export function undoOne() {
  const { state, today } = store;
  if (!changeDay(state, today, -1, today, nowIso())) return;
  persist();
  render();
  retrigger(el.count, 'drop');
  sfx.undo();
}

/** +1 / −1 on the day open in the heatmap popover. @param {number} delta */
export function editOpenDay(delta) {
  const key = popoverKey();
  if (!key || !changeDay(store.state, key, delta, store.today, nowIso())) return;
  persist();
  render();
  retrigger(el.popCount, delta > 0 ? 'bump' : 'drop');
  if (delta > 0) sfx.add(countOf(store.state, key)); else sfx.undo();
}

/** @param {number} delta */
export function changeGoal(delta) {
  setGoal(store.state, store.state.goal + delta, store.today);
  persist();
  render();
}

export function toggleSound() {
  store.state.sound = !store.state.sound;
  persist();
  render();
  if (store.state.sound) sfx.add(1);
}

/** Apply the saved always-on-top setting to the window. @param {boolean} on */
export const applyPin = (on) => api.setPinned(on).catch(reportFailure('PIN'));

export function togglePin() {
  store.state.pinned = !store.state.pinned;
  persist();
  render();
  applyPin(store.state.pinned);
  toast(store.state.pinned ? 'PINNED ON TOP' : 'UNPINNED', 'white');
}

export async function exportHistory() {
  try {
    await flushSaves();
    const path = await api.exportData(store.today);
    if (path) toast('EXPORTED', 'white');
  } catch (e) {
    reportFailure('EXPORT')(e);
  }
}

export async function importHistory() {
  try {
    await flushSaves();
    const res = await api.importData();
    if (!res) return;
    await replaceState(res.data);
    render();
    toast(`IMPORTED · ${res.added} NEW · ${res.updated} UPDATED`, 'white');
  } catch (e) {
    reportFailure('IMPORT')(e);
  }
}

export const openDataFolder = () => api.openFolder().catch(reportFailure('OPEN FOLDER'));
export const minimizeWindow = () => api.minimize().catch(reportFailure('MINIMIZE'));

export async function closeWindow() {
  await flushSaves();
  api.close().catch(reportFailure('CLOSE'));
}
