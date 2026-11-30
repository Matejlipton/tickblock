// X BUTTON box: the first click on the title bar's X asks whether X should quit
// Tickblock or hide it into the tray. The answer is saved (state.settings.closeAction)
// and can be changed later in the ≡ menu. It's the END SESSION box's style (centred
// over the shade); Esc, the × or a click on the shade cancels, and the next X asks
// again. QUIT is focused on open, so Enter quits. UI only: the choice goes out
// through the callback.
import { $ } from './dom.js';

/** @typedef {'quit' | 'tray'} CloseChoice */

const panel = $('closeAsk');
panel.innerHTML =
  '<div class="end-label"><span class="sq"></span><span>X BUTTON</span></div>' +
  '<p class="ask-q">WHAT SHOULD X DO?</p>' +
  '<div class="end-row"><button class="end-save" data-choice="quit">QUIT</button>' +
  '<button class="end-discard" data-choice="tray">TO TRAY</button></div>' +
  '<p class="ask-note">CHANGE IT LATER IN ≡</p>' +
  '<button class="box-x" title="Close (Esc)" aria-label="Close">' +
  '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>';
const quit = /** @type {HTMLButtonElement} */ (panel.querySelector('[data-choice="quit"]'));

/** @type {((choice: CloseChoice) => void) | null} */
let onChoose = null;

export const isCloseAskOpen = () => onChoose !== null;

/** @param {(choice: CloseChoice) => void} cb */
export function openCloseAsk(cb) {
  onChoose = cb;
  panel.classList.add('open');
  requestAnimationFrame(() => quit.focus());
}

/** Close without choosing (Esc, ×, a click on the shade). */
export function cancelCloseAsk() {
  if (!onChoose) return;
  onChoose = null;
  panel.classList.remove('open');
  if (panel.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
}

panel.addEventListener('click', (e) => {
  const b = e.target instanceof Element ? e.target.closest('button') : null;
  if (!b) return;
  if (b.classList.contains('box-x')) { cancelCloseAsk(); return; }
  const choice = /** @type {CloseChoice | undefined} */ (b.dataset.choice);
  const cb = onChoose;
  if (!choice || !cb) return;
  cancelCloseAsk();
  cb(choice);
});
// Capture, and stop there: a box waiting underneath (END SESSION, amount) stays open.
$('shade').addEventListener('click', (e) => {
  if (!isCloseAskOpen()) return;
  e.stopImmediatePropagation();
  cancelCloseAsk();
}, true);

const buttons = () => /** @type {HTMLElement[]} */ ([...panel.querySelectorAll('button')]);
/**
 * Keys while the box is open (main.js sends them here; other shortcuts are off).
 * Enter presses the focused button (QUIT when none is); Tab / Shift+Tab and ← → move
 * between the buttons and stay inside the box. Returns whether it used the key.
 * @param {KeyboardEvent} e
 */
export function closeAskKey(e) {
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  const list = buttons();
  const at = list.indexOf(/** @type {HTMLElement} */ (document.activeElement));
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!e.repeat) (at >= 0 ? list[at] : quit).click();
    return true;
  }
  if (e.key === ' ') return at >= 0 ? false : (e.preventDefault(), true);
  const dir = e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!dir) return false;
  e.preventDefault();
  const next = at < 0 ? (dir > 0 ? 0 : 1) : (at + dir + list.length) % list.length;
  list[next].focus();
  return true;
}
