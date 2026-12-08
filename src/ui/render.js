// Redraw everything from store.state. Cheap enough to call after every change.
import { activeTracker } from '../model.js';
import { store } from '../store.js';
import { renderCard } from './card.js';
import { el, setAttr, setText } from './dom.js';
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
  setText(el.goalVal, t.goal === null ? '—' : String(t.goal));
  el.soundBtn.classList.toggle('off', !settings.sound);
  setText(el.soundLbl, settings.sound ? 'SOUND' : 'MUTED');
  el.pin.classList.toggle('on', settings.pinned);
  setText(el.closeActLbl, `X: ${settings.closeAction.toUpperCase()}`);
  syncFold(settings.statsFolded);
  const foldTitle = settings.statsFolded ? 'Show stats' : 'Fold stats';
  setAttr(el.fold, 'aria-expanded', String(!settings.statsFolded));
  setAttr(el.fold, 'title', foldTitle);
  setAttr(el.fold, 'aria-label', foldTitle);
}
