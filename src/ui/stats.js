// The four stat tiles. Streak always; then best day / this week / all-time —
// as counts, or as earnings (TODAY / WEEK / TOTAL) on a tracker with money on.
import { activeTracker, bestExcept, earnedOn, earnedTotal, earnedWeek, streakInfo, total, weekTotal } from '../model.js';
import { formatMoneyShort } from '../money.js';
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

  if (t.money.enabled) {
    const cur = t.money.currency;
    tile(el.bestLbl, el.bestSub, 'TODAY', 'EARNED');
    tile(el.weekLbl, el.weekSub, 'WEEK', 'MON–SUN');
    tile(el.totalLbl, el.totalSub, 'TOTAL', 'ALL TIME');
    setStat(el.best, formatMoneyShort(earnedOn(t, today), cur), opts.bump);
    setStat(el.week, formatMoneyShort(earnedWeek(t, today), cur), opts.bump);
    setStat(el.total, formatMoneyShort(earnedTotal(t), cur), opts.bump);
  } else {
    tile(el.bestLbl, el.bestSub, 'BEST', 'ONE DAY');
    tile(el.weekLbl, el.weekSub, 'WEEK', 'MON–SUN');
    tile(el.totalLbl, el.totalSub, 'TOTAL', 'ALL TIME');
    setStat(el.best, bestExcept(t, null), opts.bump);
    setStat(el.week, weekTotal(t, today), opts.bump);
    setStat(el.total, total(t), opts.bump);
  }
}

/** @param {HTMLElement} lbl @param {HTMLElement} sub @param {string} label @param {string} subLabel */
function tile(lbl, sub, label, subLabel) {
  if (lbl.textContent !== label) lbl.textContent = label;
  if (sub.textContent !== subLabel) sub.textContent = subLabel;
}

/** Update a tile, pop it when it changed, shrink long values so they fit. */
function setStat(node, value, animate) {
  const s = String(value);
  if (node.textContent === s) return;
  node.textContent = s;
  node.classList.toggle('long', s.length >= 5 && s.length < 7);
  node.classList.toggle('longer', s.length >= 7);
  if (animate) retrigger(node, 'tick');
}
