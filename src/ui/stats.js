// The four stat tiles. Streak always; the other three follow the tracker's features:
//   counter          BEST · WEEK · TOTAL (counts)
//   money            TODAY · WEEK · TOTAL (earned)
//   focus            TODAY · WEEK (focused time) · SESSIONS
//   money + focus    TODAY (earned) · FOCUS (today) · RATE (earned per focused hour)
import {
  activeTracker, bestExcept, centsPerHour, earnedOn, earnedTotal, earnedWeek, focusSecOn, focusSecWeek, sessionsTotal,
  streakInfo, total, weekTotal,
} from '../model.js';
import { formatMoneyShort, formatRateShort } from '../money.js';
import { valueParts } from '../statvalue.js';
import { store } from '../store.js';
import { formatDuration } from '../timer.js';
import { el, retrigger, setText } from './dom.js';

/** @param {{ bump?: boolean }} opts */
export function renderStats(opts) {
  const { today } = store;
  const t = activeTracker(store.state);
  const { streak, todayMet } = streakInfo(t, today);
  const atRisk = !todayMet && streak > 0;

  let changed = setStat(el.streak, `${streak}d`, opts.bump);
  el.streakStat.classList.toggle('alive', todayMet && streak > 0);
  el.streakStat.classList.toggle('at-risk', atRisk);
  setText(el.streakSub, atRisk ? 'AT RISK' : streak === 1 ? 'DAY' : 'DAYS');

  if (t.money.enabled && t.focus.enabled) {
    const cur = t.money.currency;
    const rate = centsPerHour(t);
    tile(el.bestLbl, el.bestSub, 'TODAY', 'EARNED');
    tile(el.weekLbl, el.weekSub, 'FOCUS', 'TODAY');
    tile(el.totalLbl, el.totalSub, 'RATE', 'PER HOUR');
    changed = setStat(el.best, formatMoneyShort(earnedOn(t, today), cur), opts.bump) || changed;
    changed = setStat(el.week, formatDuration(focusSecOn(t, today)), opts.bump) || changed;
    changed = setStat(el.total, rate === null ? '—' : formatRateShort(rate, cur), opts.bump) || changed;
  } else if (t.focus.enabled) {
    tile(el.bestLbl, el.bestSub, 'TODAY', 'FOCUSED');
    tile(el.weekLbl, el.weekSub, 'WEEK', 'FOCUSED');
    tile(el.totalLbl, el.totalSub, 'SESSIONS', 'ALL TIME');
    changed = setStat(el.best, formatDuration(focusSecOn(t, today)), opts.bump) || changed;
    changed = setStat(el.week, formatDuration(focusSecWeek(t, today)), opts.bump) || changed;
    changed = setStat(el.total, sessionsTotal(t), opts.bump) || changed;
  } else if (t.money.enabled) {
    const cur = t.money.currency;
    tile(el.bestLbl, el.bestSub, 'TODAY', 'EARNED');
    tile(el.weekLbl, el.weekSub, 'WEEK', 'MON–SUN');
    tile(el.totalLbl, el.totalSub, 'TOTAL', 'ALL TIME');
    changed = setStat(el.best, formatMoneyShort(earnedOn(t, today), cur), opts.bump) || changed;
    changed = setStat(el.week, formatMoneyShort(earnedWeek(t, today), cur), opts.bump) || changed;
    changed = setStat(el.total, formatMoneyShort(earnedTotal(t), cur), opts.bump) || changed;
  } else {
    tile(el.bestLbl, el.bestSub, 'BEST', 'ONE DAY');
    tile(el.weekLbl, el.weekSub, 'WEEK', 'MON–SUN');
    tile(el.totalLbl, el.totalSub, 'TOTAL', 'ALL TIME');
    changed = setStat(el.best, bestExcept(t, null), opts.bump) || changed;
    changed = setStat(el.week, weekTotal(t, today), opts.bump) || changed;
    changed = setStat(el.total, total(t), opts.bump) || changed;
  }
  if (changed) fitStats();
}

/** @param {HTMLElement} lbl @param {HTMLElement} sub @param {string} label @param {string} subLabel */
function tile(lbl, sub, label, subLabel) {
  if (lbl.textContent !== label) lbl.textContent = label;
  if (sub.textContent !== subLabel) sub.textContent = subLabel;
}

/** Update a tile and pop it when it changed: numbers as text, units ($, h, m, d…) in dimmer spans. Returns whether it changed. */
function setStat(node, value, animate) {
  const s = String(value);
  if (node.textContent === s) return false;
  node.replaceChildren(...valueParts(s).map((p, i) => {
    if (!p.unit) return p.text;
    const u = document.createElement('span');
    u.className = i === 0 ? 'u lead' : 'u';
    u.textContent = p.text;
    return u;
  }));
  if (animate) retrigger(node, 'tick');
  return true;
}

// Value sizes, biggest first. All four tiles share one: the biggest at which every value
// fits its tile, so the row never mixes sizes. Measured, since characters differ in width.
const SIZES = el.streakStat.closest('.stats.small') ? [24, 22, 20, 18, 16, 14, 12] : [28, 26, 24, 22, 20, 18, 16, 14];
const values = [el.streak, el.best, el.week, el.total];
const fits = (/** @type {HTMLElement} */ n) => n.scrollWidth <= n.clientWidth;

function fitStats() {
  for (const px of SIZES) {
    for (const n of values) n.style.fontSize = `${px}px`;
    if (values.every(fits)) return;
  }
}

// The tiles get wider with the window, so a resize fits the values again.
let tileWidth = 0;
new ResizeObserver(() => {
  const w = el.streakStat.clientWidth;
  if (w === tileWidth) return;
  tileWidth = w;
  fitStats();
}).observe(el.streakStat);
