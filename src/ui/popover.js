// Small popover for fixing any past day's count from the heatmap.
import { activeTracker, countOf, dayLabel, goalChangeOn, goalText, parseDayKey } from '../model.js';
import { store } from '../store.js';
import { el, setAttr, setHidden, setText } from './dom.js';

/** Day key the popover is editing, or null when closed. */
let openKey = /** @type {string|null} */ (null);

export const popoverKey = () => openKey;

/** @param {HTMLElement} cell a heatmap cell with data-key */
export function openPopover(cell) {
  openKey = cell.dataset.key || null;
  if (!openKey) return;
  refreshPopover();
  el.pop.classList.add('open');
  const r = cell.getBoundingClientRect();
  const pw = el.pop.offsetWidth;
  const ph = el.pop.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - pw / 2), innerWidth - pw - 8);
  const top = r.top - ph - 8 < 8 ? r.bottom + 8 : r.top - ph - 8;
  el.pop.style.left = `${left}px`;
  el.pop.style.top = `${top}px`;
}

export function refreshPopover() {
  if (!openKey) return;
  setText(el.popDate, dayLabel(parseDayKey(openKey)) + (openKey === store.today ? ' · TODAY' : ''));
  const t = activeTracker(store.state);
  setText(el.popCount, String(countOf(t, openKey)));
  const change = goalChangeOn(t, openKey);
  setHidden(el.popGoal, !change);
  setAttr(el.popGoal, 'class', `pop-goal${change ? ` ${change.dir}` : ''}`);
  setText(el.popGoal, change ? `GOAL ${goalText(change.from)} → ${goalText(change.to)}` : '');
}

export function closePopover() {
  el.pop.classList.remove('open');
  openKey = null;
}
