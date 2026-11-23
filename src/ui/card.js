// The "today" card: date band, big number, focus hourglass, progress blocks, undo state.
import { activeTracker, dayLabel, parseDayKey, progress } from '../model.js';
import { store } from '../store.js';
import { BIG, fitPixel, layout } from '../pixelfont.js';
import { el, retrigger } from './dom.js';
import { focusRoot, renderFocus } from './focus.js';
import { drawPixels, pixelSvg } from './pixels.js';

const MAX_COLS = 15;
const MAX_BLOCKS = 60; // 4 rows of 15
let lastOn = -1;

// The big count is drawn in BIG pixel digits on the hourglass's 6 px grid, so a
// 13-pixel digit is exactly as tall as the glass.
const COUNT_PX = 6;
const UNIT_ROOM = 66; // "SESSIONS"
const countSvg = pixelSvg('count-digits');
el.count.append(countSvg);
const row = /** @type {HTMLElement} */ (el.count.closest('.count-row'));
const group = /** @type {HTMLElement} */ (el.count.parentElement);
const meta = /** @type {HTMLElement} */ (el.chip.parentElement);

/** @param {{ bump?: boolean }} opts */
export function renderCard(opts) {
  const { today } = store;
  const t = activeTracker(store.state);
  const { count, goal, done, pct } = progress(t, today);

  el.date.textContent = `TODAY · ${dayLabel(parseDayKey(today))}`;
  el.bandRight.textContent = done ? 'GOAL HIT' : pct === null ? '' : `${pct}%`;
  el.card.classList.toggle('done', done);

  el.chip.textContent = goal === null ? 'NO GOAL' : `/ ${goal}`;
  el.unitLabel.textContent = t.unit.toUpperCase();
  renderFocus();
  renderCount(String(count));
  el.addLabel.textContent = `+${t.step} ${t.unit}`.toUpperCase();
  el.undo.disabled = count === 0;
  el.hint.textContent = t.focus.enabled
    ? 'SPACE = ADD · F = FOCUS · CTRL+E = EDIT'
    : 'SPACE = ADD · BACKSPACE = UNDO · CTRL+E = EDIT';

  // One block per step of the goal (e.g. goal 2000 ml in 250 ml steps = 8 blocks).
  const blocks = goal === null ? 0 : Math.min(Math.ceil(goal / t.step), MAX_BLOCKS);
  renderBlocks(Math.floor(count / t.step), blocks, !!opts.bump);
  renderBonus(goal === null ? 0 : count - goal);
}

/**
 * The count in pixel digits, shrunk only when it can't fit beside the timer. A unit
 * longer than UNIT_ROOM px gets cut (…) first, so two digits keep the full height.
 * @param {string} text
 */
function renderCount(text) {
  const gap = (/** @type {HTMLElement} */ n) => parseFloat(getComputedStyle(n).columnGap) || 0;
  const metaW = Math.max(el.chip.offsetWidth, Math.min(el.unitLabel.scrollWidth, UNIT_ROOM));
  const focusW = focusRoot.hidden ? 0 : focusRoot.offsetWidth + gap(row);
  const avail = row.clientWidth - focusW - gap(group) - metaW;
  drawPixels(countSvg, text, BIG, fitPixel(layout(text, BIG).cols, avail, COUNT_PX));
  el.count.setAttribute('aria-label', text);
}

/** @param {number} filled @param {number} shown @param {boolean} bump */
function renderBlocks(filled, shown, bump) {
  const on = Math.min(filled, shown);
  el.blocks.style.gridTemplateColumns = `repeat(${Math.max(1, Math.min(shown, MAX_COLS))}, 1fr)`;
  if (el.blocks.children.length !== shown) {
    el.blocks.replaceChildren(...Array.from({ length: shown }, () => {
      const b = document.createElement('div');
      b.className = 'block';
      return b;
    }));
    lastOn = -1;
  }
  [...el.blocks.children].forEach((b, i) => {
    b.classList.toggle('on', i < on);
    b.classList.remove('new');
  });
  if (bump && on > 0 && on > lastOn && lastOn >= 0) retrigger(el.blocks.children[on - 1], 'new');
  lastOn = on;
}

/** "+N BONUS" line under the blocks when past the goal. @param {number} over */
function renderBonus(over) {
  let bonus = el.blocks.nextElementSibling;
  if (!bonus || !bonus.classList.contains('bonus')) bonus = null;
  if (over > 0) {
    if (!bonus) {
      bonus = document.createElement('div');
      bonus.className = 'bonus';
      el.blocks.after(bonus);
    }
    bonus.textContent = `+${over} BONUS`;
  } else if (bonus) {
    bonus.remove();
  }
}
