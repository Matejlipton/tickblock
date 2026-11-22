// The "today" card: date band, big number, message, progress blocks, undo state.
import { messageFor } from '../copy.js';
import { dayLabel, parseDayKey, progress } from '../model.js';
import { store } from '../store.js';
import { el, retrigger } from './dom.js';

const MAX_COLS = 15;
const MAX_BLOCKS = 60; // 4 rows of 15
let lastOn = -1;

/** @param {{ bump?: boolean }} opts */
export function renderCard(opts) {
  const { state, today } = store;
  const { count, goal, done, pct } = progress(state, today);

  el.date.textContent = `TODAY · ${dayLabel(parseDayKey(today))}`;
  el.bandRight.textContent = done ? 'GOAL HIT' : `${pct}%`;
  el.card.classList.toggle('done', done);

  el.count.textContent = String(count);
  el.count.style.fontSize = count >= 1000 ? '64px' : count >= 100 ? '80px' : '';
  el.chip.textContent = `/ ${goal}`;
  el.message.innerHTML = messageFor(state, today);
  el.undo.disabled = count === 0;

  renderBlocks(count, goal, !!opts.bump);
}

/** @param {number} count @param {number} goal @param {boolean} bump */
function renderBlocks(count, goal, bump) {
  const shown = Math.min(goal, MAX_BLOCKS);
  const on = Math.min(count, shown);
  el.blocks.style.gridTemplateColumns = `repeat(${Math.min(goal, MAX_COLS)}, 1fr)`;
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

  let bonus = el.blocks.nextElementSibling;
  if (!bonus || !bonus.classList.contains('bonus')) bonus = null;
  if (count > goal) {
    if (!bonus) {
      bonus = document.createElement('div');
      bonus.className = 'bonus';
      el.blocks.after(bonus);
    }
    bonus.textContent = `+${count - goal} BONUS`;
  } else if (bonus) {
    bonus.remove();
  }
}
