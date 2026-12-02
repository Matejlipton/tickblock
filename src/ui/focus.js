// The focus start button on the card, at the right of the count row: ▶ START in small
// pixel letters (they hop in a wave on hover), as wide as the session length under it
// in pixel digits. Click (or F) starts a session; from then
// on the session lives in the focus well (ui/game.js), which takes over the history
// card, and this button hides. While another tab has the session it shows that
// session's time, dimmed, and clicking it goes there. Hovering it shows ‹ › either side
// of the time (← → too) to pick a one-off length for the next run (store.nextRun).
// The mini timer button sits in the card's header, left of the edit button, while this
// unit shows (during this tracker's run the well has its own).
// Read-only: it draws store.state; clicks are wired in main.js via `data-act`.
import { activeTracker } from '../model.js';
import { SMALL } from '../pixelfont.js';
import { store } from '../store.js';
import { formatClock, nextRunMinutes, remainingSec } from '../timer.js';
import { $, retrigger } from './dom.js';
import { renderGame } from './game.js';
import { miniButton, syncMiniButton } from './minibtn.js';
import { ICONS, drawPixels, drawWord, pixelIcon, pixelSvg } from './pixels.js';

// Pixel sizes in screen px, picked to be whole screen pixels at 125% scaling (4 and 3).
const CLOCK_PX = 3.2; // one pixel of a digit
const WORD_PX = 2.4; // START's pixels, like the ▶ (12 px)

const root = $('focus');
root.innerHTML =
  '<button class="fs-btn" data-act="primary"></button>' +
  '<div class="ft">' +
  '<button class="ft-arrow" data-act="less" aria-label="One minute less for the next run" title="−1 min (←)">‹</button>' +
  '<div class="ft-clock"></div>' +
  '<button class="ft-arrow" data-act="more" aria-label="One minute more for the next run" title="+1 min (→)">›</button>' +
  '</div>';
const button = /** @type {HTMLButtonElement} */ (root.querySelector('.fs-btn'));
// ▶ START, one svg per letter so each can hop in turn on hover (the letter wave).
const word = document.createElement('span');
word.className = 'fs-word';
drawWord(word, 'START', SMALL, WORD_PX);
button.append(pixelIcon(ICONS.play), word);
const time = /** @type {HTMLElement} */ (root.querySelector('.ft'));
const clock = /** @type {HTMLElement} */ (root.querySelector('.ft-clock'));
const clockSvg = pixelSvg('ft-digits');
clock.append(clockSvg);
// The mini timer button in the card's header, left of the edit button (ui/minibtn.js).
const mini = miniButton('band-btn band-mini');
$('editBtn').before(mini);

/** Redraw the start button and the focus well. Cheap: called every tick while a timer runs. */
export function renderFocus() {
  renderGame();
  const { state } = store;
  const t = activeTracker(state);
  const tm = state.timer;
  const mine = !!tm && tm.trackerId === t.id;
  root.hidden = !t.focus.enabled || mine;
  mini.hidden = root.hidden;
  if (root.hidden) return;
  syncMiniButton(mini);
  const busy = !!tm;
  const minutes = nextRunMinutes(store.nextRun, t);
  const text = formatClock(busy ? remainingSec(tm, Date.now()) : minutes * 60);
  drawPixels(clockSvg, text, SMALL, CLOCK_PX);
  root.classList.toggle('busy', busy);
  root.classList.toggle('picked', !busy && minutes !== t.focus.minutes); // not the usual length
  const label = busy ? 'Go to the running session' : `Start focus, ${text}`;
  button.setAttribute('aria-label', label);
  button.title = `${busy ? 'Go to the running session' : 'Start focus'} (F)`;
  clock.setAttribute('aria-label', text);
}

/** At 1 or 180 minutes: the time under ▶ shakes. */
export const shakeFocusTime = () => retrigger(time, 'shake');

export const focusRoot = root;
export const bandMini = mini;
