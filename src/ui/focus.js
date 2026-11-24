// The focus start button on the card, at the right of the count row: a ▶ with the
// session length under it in pixel digits. Click (or F) starts a session; from then
// on the session lives in the focus well (ui/game.js), which takes over the history
// card, and this button hides. While another tab has the session it shows that
// session's time, dimmed, and clicking it goes there.
// Read-only: it draws store.state; clicks are wired in main.js via `data-act`.
import { activeTracker } from '../model.js';
import { SMALL } from '../pixelfont.js';
import { store } from '../store.js';
import { formatClock, remainingSec } from '../timer.js';
import { $ } from './dom.js';
import { renderGame } from './game.js';
import { ICONS, drawPixels, pixelIcon, pixelSvg } from './pixels.js';

const CLOCK_PX = 4; // one pixel of a digit, in screen px

const root = $('focus');
root.innerHTML =
  '<button class="fs-btn" data-act="primary"></button>' +
  '<div class="ft"><div class="ft-clock"></div></div>';
const button = /** @type {HTMLButtonElement} */ (root.querySelector('.fs-btn'));
button.append(pixelIcon(ICONS.play));
const clock = /** @type {HTMLElement} */ (root.querySelector('.ft-clock'));
const clockSvg = pixelSvg('ft-digits');
clock.append(clockSvg);

/** Redraw the start button and the focus well. Cheap: called every tick while a timer runs. */
export function renderFocus() {
  renderGame();
  const { state } = store;
  const t = activeTracker(state);
  const tm = state.timer;
  const mine = !!tm && tm.trackerId === t.id;
  root.hidden = !t.focus.enabled || mine;
  if (root.hidden) return;
  const busy = !!tm;
  const text = formatClock(busy ? remainingSec(tm, Date.now()) : t.focus.minutes * 60);
  drawPixels(clockSvg, text, SMALL, CLOCK_PX);
  root.classList.toggle('busy', busy);
  const label = busy ? 'Go to the running session' : `Start focus, ${text}`;
  button.setAttribute('aria-label', label);
  button.title = `${busy ? 'Go to the running session' : 'Start focus'} (F)`;
  clock.setAttribute('aria-label', text);
}

export const focusRoot = root;
