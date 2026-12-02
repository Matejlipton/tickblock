// The "today" card: date band, big number, focus ▶, loading bar, undo state.
import { activeTracker, barLit, dayLabel, parseDayKey, progress } from '../model.js';
import { store } from '../store.js';
import { BIG, SMALL, canDraw, fitPixel, layout } from '../pixelfont.js';
import { $, el, retrigger } from './dom.js';
import { focusRoot, renderFocus } from './focus.js';
import { clearWord, drawPixels, drawWord, pixelSvg } from './pixels.js';

// +1 and UNDO labels in pixel letters, like ▶ START: ⅔ steps = whole screen pixels at 150%,
// 2⅔ px = 4 of them
// at 125% scaling. A label the font can't spell (é, ł, 0.5…) or that wouldn't fit
// the button falls back to normal text.
const LABEL_PX = 8 / 3;
const ADD_PAD = 2 * 18 + 5 * LABEL_PX + 12; // side padding + the ▶ + room between
const chev = pixelSvg('add-chev-px');
drawPixels(chev, '>', SMALL, LABEL_PX);
$('addChev').append(chev);
drawWord(el.undo, 'UNDO', SMALL, LABEL_PX);
el.undo.setAttribute('aria-label', 'Undo');

// The loading bar: thin stripes (4 px + 2 px gap) inside a pixel frame; as many as
// fit the width, lit by share of the goal. Must match .blocks / .block in style.css.
const STRIPE_PITCH = 6;
const STRIPE_GAP = 2;
const BAR_INSET = 4; // 2 px frame + 2 px padding on each side
const STAGGER_MS = 8; // newly lit stripes light up left to right
let lastOn = -1;

// The big count is drawn in BIG pixel digits, 13 rows of 5⅓ px = 69 px, sitting on the
// bottom of the count row's 78 px band (level with SESSIONS; the ▶ + time beside it stay 78).
const COUNT_PX = 16 / 3; // 13 rows = 69 px; shrinks in ⅔ px steps (whole pixels at 150%)
const UNIT_ROOM = 66; // "SESSIONS"
const countSvg = pixelSvg('count-digits');
el.count.append(countSvg);
const row = /** @type {HTMLElement} */ (el.count.closest('.count-row'));
const group = /** @type {HTMLElement} */ (el.count.parentElement);

// The stripe count and the count's pixel size depend on the row's width, so a window
// resize redraws the card (otherwise stripes spill past the frame or leave gaps).
let drawn = false;
let rowWidth = 0;
new ResizeObserver(() => {
  if (!drawn || row.clientWidth === rowWidth) return;
  renderCard({});
}).observe(row);

/** @param {{ bump?: boolean }} opts */
export function renderCard(opts) {
  drawn = true;
  rowWidth = row.clientWidth;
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
  renderAddLabel(`+${t.step} ${t.unit}`.toUpperCase());
  el.undo.disabled = count === 0;
  el.hint.textContent = t.focus.enabled
    ? 'SPACE = ADD · F = FOCUS · CTRL+E = EDIT'
    : 'SPACE = ADD · BACKSPACE = UNDO · CTRL+E = EDIT';

  renderBar(count, goal, !!opts.bump);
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
  drawPixels(countSvg, text, BIG, fitPixel(layout(text, BIG).cols, avail, COUNT_PX, 8 / 3, 2 / 3));
  el.count.setAttribute('aria-label', text);
}

/** "+1 SESSIONS" in pixel letters, or as text when they can't spell it or it wouldn't fit. @param {string} text */
function renderAddLabel(text) {
  const room = el.add.clientWidth - ADD_PAD;
  if (canDraw(text, SMALL) && layout(text, SMALL).cols * LABEL_PX <= room) {
    drawWord(el.addLabel, text, SMALL, LABEL_PX);
    el.add.setAttribute('aria-label', text);
  } else {
    clearWord(el.addLabel);
    el.addLabel.textContent = text;
    el.add.removeAttribute('aria-label');
  }
}

/**
 * The retro loading bar under the count (hidden with no goal). Newly lit stripes
 * flash in one after another, like a bar loading.
 * @param {number} count @param {number | null} goal @param {boolean} bump
 */
function renderBar(count, goal, bump) {
  const shown = goal === null ? 0 : Math.max(1, Math.floor((row.clientWidth - 2 * BAR_INSET + STRIPE_GAP) / STRIPE_PITCH));
  if (el.blocks.children.length !== shown) {
    el.blocks.replaceChildren(...Array.from({ length: shown }, () => {
      const b = document.createElement('div');
      b.className = 'block';
      return b;
    }));
    lastOn = -1;
  }
  const on = barLit(count, goal, shown);
  const kids = /** @type {HTMLElement[]} */ ([...el.blocks.children]);
  kids.forEach((b, i) => {
    b.classList.toggle('on', i < on);
    b.classList.remove('new');
  });
  if (bump && on > lastOn && lastOn >= 0) {
    for (let i = lastOn; i < on; i++) {
      kids[i].style.setProperty('--d', `${(i - lastOn) * STAGGER_MS}ms`);
      retrigger(kids[i], 'new');
    }
  }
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
