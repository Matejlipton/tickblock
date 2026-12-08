// 16-week history grid (columns = weeks Mon–Sun) plus the 7-day average.
// Each day is a 3×3 mini-grid (no gaps) that fills in checkerboard order with that day's
// progress (model.js checkerOrder / dayFill); a day that hit its goal is solid,
// 150%+ is solid in the "super" colour. A day the goal changed gets a ▲/▼ badge on
// its top-right corner (a CSS ::after, so the mini-squares stay as they are).
import { activeTracker, addDays, averageLastDays, checkerOrder, countOf, dayFill, dayKey, dayLabel, daySessions, earnedOn, foreignOn, goalChangeOn, goalOf, goalText, heatmapStart } from '../model.js';
import { formatMoney } from '../money.js';
import { formatDuration } from '../timer.js';
import { store } from '../store.js';
import { $, el, retrigger, setAttr, setText } from './dom.js';

const WEEKS = 16; // the "LAST 16 WEEKS" band in index.html says the same
const N = 3;
const ORDER = checkerOrder(N);

/** A day square whose children are its mini-squares in fill order (child i lights i-th). @param {string} [tag] */
function makeCell(tag = 'i') {
  const c = document.createElement(tag);
  c.className = 'cell';
  for (const [r, col] of ORDER) {
    const b = document.createElement('b');
    b.style.gridArea = `${r + 1} / ${col + 1}`;
    c.appendChild(b);
  }
  return c;
}

/**
 * Light the first `fill.lit` mini-squares and set solid / super. Skips the work
 * when nothing changed. Returns the previous lit count (for the pop animation).
 * @param {HTMLElement} c @param {{ lit: number, solid: boolean, super: boolean }} fill @param {string} extra space-separated classes
 */
function paint(c, fill, extra) {
  const state = `${fill.lit}|${fill.solid}|${fill.super}|${extra}`;
  const before = Number(c.dataset.lit || 0);
  if (c.dataset.state === state) return before;
  c.dataset.state = state;
  c.dataset.lit = String(fill.lit);
  c.className = `cell${fill.solid ? ' solid' : ''}${fill.super ? ' super' : ''}${extra ? ` ${extra}` : ''}`;
  [...c.children].forEach((b, i) => b.classList.toggle('on', i < fill.lit));
  return before;
}

// Legend: LESS · 2/9 · 5/9 · 8/9 · goal · 150%+ · MORE
const legend = $('legendCells');
for (const f of [
  { lit: 2, solid: false, super: false },
  { lit: 5, solid: false, super: false },
  { lit: 8, solid: false, super: false },
  { lit: 9, solid: true, super: false },
  { lit: 9, solid: true, super: true },
]) paint(legend.appendChild(makeCell()), f, '');

/**
 * Hover text for a day square. On focus trackers it lists the day's sessions one per
 * line (save time + length, + what it earned on money trackers, + its name), then any
 * +1s made without the timer. Named +1s are listed one per line on every tracker (time +
 * name + amount), even after the focus timer or NAME EACH +1 was turned off. Money trackers also show the day's total earned in the first line,
 * in the tracker's currency; every other amount is in the currency it was typed in.
 * @param {import('../model.js').Tracker} t @param {Date} d @param {string} k @param {number} n
 */
function dayTitle(t, d, k, n) {
  const money = t.money.enabled;
  const cur = t.money.currency;
  const earned = money ? earnedOn(t, k) : 0;
  const change = goalChangeOn(t, k);
  /** @param {import('../model.js').Orig[]} paid */
  const amounts = (paid) => paid.map((p) => formatMoney(p.cents, p.currency)).join(' + ');
  const { sessions, named, other, otherPaid } = daySessions(t, k);
  const timed = t.focus.enabled && sessions.length > 0;
  const listed = timed || named.length > 0 || sessions.some((s) => s.name);
  const foreign = money && !listed ? amounts(foreignOn(t, k)) : ''; // the list below shows them too
  const head = `${dayLabel(d)} — ${n} ${t.unit}${earned ? ` · ${formatMoney(earned, cur)}` : ''}${foreign && `\nincl. ${foreign}`}`
    + (change ? `
GOAL ${goalText(change.from)} → ${goalText(change.to)}` : '');
  if (!listed) return head;
  /** @param {import('../model.js').Orig[]} paid */
  const amount = (paid) => (money && paid.length ? `   ${amounts(paid)}` : '');
  /** @type {{ time: string, text: string }[]} */
  const rows = [];
  for (const s of sessions) {
    if (!timed && !s.name) continue; // focus off now: a session reads like any +1, listed only with a name
    const len = s.sec ? formatDuration(s.sec) : 'no time logged';
    const text = timed ? `${len}${s.timeOnly ? ' (time only)' : ''}${s.name ? `   ${s.name}` : ''}` : `${s.name}`;
    rows.push({ time: s.time, text: text + amount(s.paid ? [s.paid] : []) });
  }
  for (const nm of named) rows.push({ time: nm.time, text: nm.name + amount(nm.paid ? [nm.paid] : []) });
  rows.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0)); // stable: sessions first at equal times
  const lines = rows.map((r) => `${r.time || '--:--'}   ${r.text}`);
  const rest = other + (timed ? 0 : sessions.filter((s) => !s.name && !s.timeOnly).length);
  if (rest) lines.push(`+${rest} ${timed ? 'without timer' : 'without name'}${amount(otherPaid)}`);
  return [head, ...lines].join('\n');
}

/** Which tracker/day "today's square" showed last render, to animate only real progress. */
let lastToday = { id: '', key: '', lit: 0, solid: false };

export function renderHeatmap() {
  const { today } = store;
  const t = activeTracker(store.state);
  const start = heatmapStart(today, WEEKS);

  if (el.heat.children.length !== WEEKS * 7) {
    el.heat.style.gridTemplateColumns = `repeat(${WEEKS}, var(--cell))`;
    el.heat.replaceChildren(...Array.from({ length: WEEKS * 7 }, () => makeCell()));
  }
  [...el.heat.children].forEach((child, i) => {
    const c = /** @type {HTMLElement} */ (child);
    const d = addDays(start, i);
    const k = dayKey(d);
    const n = countOf(t, k);
    const fill = dayFill(n, goalOf(t, k), N * N);
    const change = goalChangeOn(t, k);
    const marks = [k === today && 'today', k > today && 'future', change && `goal-${change.dir}`].filter(Boolean).join(' ');
    const hadBadge = c.classList.contains('goal-up') || c.classList.contains('goal-down');
    const before = paint(c, fill, marks);
    // Juice: a badge that just appeared (a goal change, not a tab switch) pops in.
    if (change && !hadBadge && lastToday.id === t.id) retrigger(c, 'badge-in');
    setAttr(c, 'data-key', k);
    setAttr(c, 'title', dayTitle(t, d, k, n));

    if (k === today) {
      // Juice: a +1 pops today's newly lit mini-squares; reaching the goal flashes the square.
      const same = lastToday.id === t.id && lastToday.key === k;
      if (same && fill.solid && !lastToday.solid) retrigger(c, 'flash');
      else if (same && fill.lit > before) for (let j = before; j < fill.lit; j++) retrigger(c.children[j], 'pop');
      lastToday = { id: t.id, key: k, lit: fill.lit, solid: fill.solid };
    }
  });

  setText(el.avg, `7-DAY AVG ${averageLastDays(t, today, 7).toFixed(1)}`);
}
