// Redraw everything from store.state. Cheap enough to call after every change.
import { activeTracker } from '../model.js';
import { store } from '../store.js';
import { renderCard } from './card.js';
import { el } from './dom.js';
import { syncFold } from './fold.js';
import { renderHeatmap } from './heatmap.js';
import { refreshPopover } from './popover.js';
import { renderStats } from './stats.js';
import { renderTabs } from './tabs.js';
import { applyAccent } from './theme.js';

/** @param {{ bump?: boolean }} [opts] bump = animate numbers that changed */
export function render(opts = {}) {
  const t = activeTracker(store.state);
  applyAccent(t.color);
  renderTabs();
  renderCard(opts);
  renderStats(opts);
  renderHeatmap();
  refreshPopover();

  const { settings } = store.state;
  el.goalVal.textContent = t.goal === null ? '—' : String(t.goal);
  el.soundBtn.classList.toggle('off', !settings.sound);
  el.soundLbl.textContent = settings.sound ? 'SOUND' : 'MUTED';
  el.pin.classList.toggle('on', settings.pinned);
  el.closeActLbl.textContent = `X: ${settings.closeAction.toUpperCase()}`;
  el.miniBtn.classList.toggle('off', !store.miniOpen);
  el.miniLbl.textContent = store.miniOpen ? 'MINI: ON' : 'MINI: OFF';
  syncFold(settings.statsFolded);
  el.fold.setAttribute('aria-expanded', String(!settings.statsFolded));
  el.fold.title = settings.statsFolded ? 'Show stats' : 'Fold stats';
  el.fold.setAttribute('aria-label', el.fold.title);
}
