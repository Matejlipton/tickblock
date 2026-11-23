// The four stat tiles: streak, best day, this week, all-time total.
import { activeTracker, bestExcept, streakInfo, total, weekTotal } from '../model.js';
import { store } from '../store.js';
import { el, retrigger } from './dom.js';

/** @param {{ bump?: boolean }} opts */
export function renderStats(opts) {
  const { today } = store;
  const t = activeTracker(store.state);
  const { streak, todayMet } = streakInfo(t, today);
  const atRisk = !todayMet && streak > 0;

  setStat(el.streak, streak, opts.bump);
  el.streakStat.classList.toggle('alive', todayMet && streak > 0);
  el.streakStat.classList.toggle('at-risk', atRisk);
  el.streakSub.textContent = atRisk ? 'AT RISK' : streak === 1 ? 'DAY' : 'DAYS';

  setStat(el.best, bestExcept(t, null), opts.bump);
  setStat(el.week, weekTotal(t, today), opts.bump);
  setStat(el.total, total(t), opts.bump);
}

/** Update a tile, pop it when it changed, shrink long numbers so they fit. */
function setStat(node, value, animate) {
  const s = String(value);
  if (node.textContent === s) return;
  node.textContent = s;
  node.classList.toggle('long', s.length >= 5);
  if (animate) retrigger(node, 'tick');
}
