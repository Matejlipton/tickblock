// END SESSION box: opens when you press ■, or by itself when time is up.
// SAVE +1 adds +1 (with the session's time when LOG TIME is ticked), DISCARD
// drops the session. The LOG TIME box is remembered per tracker. It sits in the
// middle of the window over the shade (style.css), which dims everything under the
// tabs: only the title bar and the tabs stay usable. Esc, the × or a click on the
// shade just closes it: the session stays paused (a finished one stays done) until
// ■ / ✓ opens it again. A tab switch hides it (hideEnd) without that. UI only:
// choices go out through handlers.
import { $ } from './dom.js';
import { ICONS, pixelIcon } from './pixels.js';

/**
 * @typedef {{
 *   onSave: () => void, onDiscard: () => void, onCancel: () => void,
 *   onLogTime: (on: boolean) => void,
 * }} EndHandlers
 */

const SVG = 'http://www.w3.org/2000/svg';
/** A 5×5 pixel tick for the checkbox. */
const TICK = ['00000', '00001', '00010', '10100', '01000'];

const panel = $('endPanel');
panel.innerHTML =
  '<div class="end-label"><span class="sq"></span><span class="end-title"></span></div>' +
  '<div class="end-row"><button class="end-save">SAVE +1</button><button class="end-discard">DISCARD</button></div>' +
  '<button class="end-log" role="checkbox" aria-checked="true" title="Remembered for this tracker">' +
  '<span class="end-box"></span>LOG TIME</button>' +
  '<button class="box-x" title="Close (Esc)" aria-label="Close"></button>';
const title = /** @type {HTMLElement} */ (panel.querySelector('.end-title'));
const save = /** @type {HTMLButtonElement} */ (panel.querySelector('.end-save'));
const log = /** @type {HTMLButtonElement} */ (panel.querySelector('.end-log'));
const tick = document.createElementNS(SVG, 'svg');
tick.setAttribute('viewBox', '0 0 5 5');
tick.setAttribute('shape-rendering', 'crispEdges');
TICK.forEach((row, r) => [...row].forEach((bit, c) => {
  if (bit !== '1') return;
  const px = document.createElementNS(SVG, 'rect');
  for (const [k, v] of Object.entries({ x: c, y: r, width: 1, height: 1 })) px.setAttribute(k, String(v));
  tick.append(px);
}));
/** @type {HTMLElement} */ (log.querySelector('.end-box')).append(tick);
/** @type {HTMLElement} */ (panel.querySelector('.box-x')).append(pixelIcon(ICONS.close));

let open = false;
/** @type {EndHandlers | null} */
let handlers = null;

export const isEndOpen = () => open;

/** Time focused, short: "12 MIN", "40 SEC". @param {number} sec */
export const focusedLabel = (sec) => (sec < 60 ? `${Math.round(sec)} SEC` : `${Math.round(sec / 60)} MIN`);

/** @param {boolean} on */
function showLogTime(on) {
  log.setAttribute('aria-checked', String(on));
  log.classList.toggle('on', on);
}

/**
 * Open in the middle of the window (placed by style.css).
 * @param {EndHandlers} hs
 * @param {{ sec: number, done: boolean, logTime: boolean }} info
 */
export function openEnd(hs, info) {
  handlers = hs;
  open = true;
  title.textContent = info.done ? `TIME'S UP · ${focusedLabel(info.sec)}` : `${focusedLabel(info.sec)} FOCUSED`;
  showLogTime(info.logTime);
  panel.classList.toggle('done', info.done);
  panel.classList.add('open');
  requestAnimationFrame(() => save.focus());
}

/** Hide without choosing and without onCancel (a tab switch: it opens again on return). */
export function hideEnd() {
  if (open) close();
}

/** Close without choosing (Esc, ×, a click on the shade). */
export function cancelEnd() {
  if (!open) return;
  const h = handlers;
  close();
  h?.onCancel();
}

function close() {
  open = false;
  handlers = null;
  panel.classList.remove('open');
  if (panel.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
}

/** @param {'onSave' | 'onDiscard'} which */
const choose = (which) => () => {
  const h = handlers;
  close();
  h?.[which]();
};
save.addEventListener('click', choose('onSave'));
/** @type {HTMLElement} */ (panel.querySelector('.end-discard')).addEventListener('click', choose('onDiscard'));
log.addEventListener('click', () => {
  const on = log.getAttribute('aria-checked') !== 'true';
  showLogTime(on);
  handlers?.onLogTime(on);
});
/** @type {HTMLElement} */ (panel.querySelector('.box-x')).addEventListener('click', cancelEnd);
// A click on the shade closes it (the title bar and tabs are above the shade, so
// minimizing or switching tabs doesn't). Pressing on the shade doesn't move focus.
const shade = $('shade');
shade.addEventListener('mousedown', (e) => e.preventDefault());
shade.addEventListener('click', cancelEnd);

const buttons = () => /** @type {HTMLElement[]} */ ([...panel.querySelectorAll('button')]);
/**
 * Keys while the box is open (main.js sends them all here; other shortcuts are off).
 * Enter presses the focused button, or SAVE +1 when none is focused; Space only a focused one. Tab / Shift+Tab
 * and ← → move between the buttons and stay inside the box. Returns whether it used the key.
 * @param {KeyboardEvent} e
 */
export function endKey(e) {
  if (e.ctrlKey || e.altKey || e.metaKey) return false; // Ctrl+Tab etc. switch tabs (main.js)
  const list = buttons();
  const at = list.indexOf(/** @type {HTMLElement} */ (document.activeElement));
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!e.repeat) (at >= 0 ? list[at] : save).click();
    return true;
  }
  if (e.key === ' ') return at >= 0 ? false : (e.preventDefault(), true); // Space presses a focused button only
  const dir = e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!dir) return false;
  e.preventDefault();
  const next = at < 0 ? (dir > 0 ? 0 : 1) : (at + dir + list.length) % list.length;
  list[next].focus();
  return true;
}
