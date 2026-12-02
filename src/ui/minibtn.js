// The mini timer button: a small "window on top" line icon (a frame with a bar in its
// top-right corner) that opens / closes the mini window. Two copies: one at the top-right
// card's header next to the edit button (ui/focus.js, shown with the ▶ START unit), one in
// the top-right corner of the focus well (ui/game.js), since the START unit hides during
// this tracker's run. Both only show on
// trackers with the focus timer, because their parents only do. Grey when the mini is
// closed, accent while it's open. Read-only: clicks are wired in main.js via `data-act`.
import { store } from '../store.js';
import { retrigger } from './dom.js';

const ICON = '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">' +
  '<rect class="mb-frame" x="1.5" y="3.5" width="13" height="10"/><rect class="mb-bar" x="8" y="5" width="5" height="3"/></svg>';

/** @type {HTMLButtonElement[]} */
const buttons = [];

/** A new mini button with `cls` for its spot. @param {string} cls */
export function miniButton(cls) {
  const b = document.createElement('button');
  b.className = `mini-btn ${cls}`;
  b.dataset.act = 'mini';
  b.innerHTML = ICON;
  buttons.push(b);
  syncMiniButton(b);
  return b;
}

/** Show whether the mini window is open. Cheap: called every tick through renderFocus. @param {HTMLButtonElement} b */
export function syncMiniButton(b) {
  const on = store.miniOpen;
  if (b.classList.contains('on') === on && b.title) return;
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
  b.title = on ? 'Close the mini timer (M)' : 'Mini timer: a small window on top of everything (M)';
  b.setAttribute('aria-label', on ? 'Close the mini timer' : 'Open the mini timer');
}

/** After opening / closing: the visible button pops. */
export const popMiniButtons = () => buttons.forEach((b) => retrigger(b, 'pop'));
