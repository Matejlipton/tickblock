// Redraw everything from store.state. Cheap enough to call after every change.
import { store } from '../store.js';
import { renderCard } from './card.js';
import { el } from './dom.js';
import { renderHeatmap } from './heatmap.js';
import { refreshPopover } from './popover.js';
import { renderStats } from './stats.js';

/** @param {{ bump?: boolean }} [opts] bump = animate numbers that changed */
export function render(opts = {}) {
  renderCard(opts);
  renderStats(opts);
  renderHeatmap();
  refreshPopover();

  const { state } = store;
  el.goalVal.textContent = String(state.goal);
  el.soundBtn.classList.toggle('off', !state.sound);
  el.soundLbl.textContent = state.sound ? 'SOUND' : 'MUTED';
  el.pin.classList.toggle('on', !!state.pinned);
}
