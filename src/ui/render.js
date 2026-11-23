// Redraw everything from store.state. Cheap enough to call after every change.
import { activeTracker } from '../model.js';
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

  const { settings } = store.state;
  const goal = activeTracker(store.state).goal;
  el.goalVal.textContent = goal === null ? '—' : String(goal);
  el.soundBtn.classList.toggle('off', !settings.sound);
  el.soundLbl.textContent = settings.sound ? 'SOUND' : 'MUTED';
  el.pin.classList.toggle('on', settings.pinned);
}
