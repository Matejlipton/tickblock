// END SESSION box: opens when you press ■, or by itself when time is up.
// SAVE +1 adds +1 (with the session's time when LOG TIME is ticked), DISCARD
// drops the session. The LOG TIME box starts from the tracker's LOG TIME setting and
// changes only this session's +1 (only the settings change the default: a remembered
// box used to switch time logging off for later sessions, 2026-12-17); the choice
// stays through Esc / a tab switch until the session ends (resetEndName). It sits in the
// middle of the window over the shade (style.css), which dims everything under the
// tabs: only the title bar and the tabs stay usable. Esc, the × or a click on the
// shade just closes it: the session stays paused (a finished one stays done) until
// ■ / ✓ opens it again. A tab switch hides it (hideEnd) without that. Trackers with
// NAME EACH +1 on get a NAME field above the buttons (focused first with ALWAYS; Enter
// in it saves); what's typed stays through Esc / a tab switch until the session ends
// (resetEndName). UI only: choices go out through handlers.
import { $ } from './dom.js';
import { nameField } from './namefield.js';

/**
 * @typedef {{
 *   onSave: (name: string, logTime: boolean) => void, onDiscard: () => void, onCancel: () => void,
 * }} EndHandlers
 */

const SVG = 'http://www.w3.org/2000/svg';
/** A 5×5 pixel tick for the checkbox. */
const TICK = ['00000', '00001', '00010', '10100', '01000'];

const panel = $('endPanel');
panel.innerHTML =
  '<div class="end-label"><span class="sq"></span><span class="end-title"></span></div>' +
  '<div class="end-row"><button class="end-save">SAVE +1</button><button class="end-discard">DISCARD</button></div>' +
  '<button class="end-log" role="checkbox" aria-checked="true" title="This +1 only · default in settings">' +
  '<span class="end-box"></span>LOG TIME</button>' +
  '<button class="box-x" title="Close (Esc)" aria-label="Close">' +
  '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>';
const title = /** @type {HTMLElement} */ (panel.querySelector('.end-title'));
const save = /** @type {HTMLButtonElement} */ (panel.querySelector('.end-save'));
const log = /** @type {HTMLButtonElement} */ (panel.querySelector('.end-log'));
const nameBox = nameField('end-name');
panel.insertBefore(nameBox.row, panel.querySelector('.end-row'));
/** The name typed for the waiting session, kept while the box is closed without an answer. */
let draft = '';
/** LOG TIME clicked for the waiting session (null = not touched: follow the setting), kept like the name. @type {boolean | null} */
let logChoice = null;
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
 * @param {{ sec: number, done: boolean, logTime: boolean, names: import('../model.js').Tracker | null, askName: boolean }} info
 *   logTime = the tracker's LOG TIME setting (the box starts from it unless clicked for this session);
 *   names = show the NAME field (with this tracker's recent names); askName = focus it instead of SAVE +1
 */
export function openEnd(hs, info) {
  handlers = hs;
  open = true;
  title.textContent = info.done ? `TIME'S UP · ${focusedLabel(info.sec)}` : `${focusedLabel(info.sec)} FOCUSED`;
  showLogTime(logChoice ?? info.logTime);
  nameBox.row.hidden = !info.names;
  if (info.names) nameBox.fill(info.names, draft);
  panel.classList.toggle('done', info.done);
  panel.classList.add('open');
  requestAnimationFrame(() => (info.names && info.askName ? nameBox.input : save).focus());
}

/** The session was saved or discarded (here or elsewhere): forget its typed name and LOG TIME click. */
export function resetEndName() {
  draft = '';
  logChoice = null;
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
  if (!nameBox.row.hidden) draft = nameBox.get();
  open = false;
  handlers = null;
  panel.classList.remove('open');
  if (panel.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
}

/** @param {'onSave' | 'onDiscard'} which */
const choose = (which) => () => {
  const h = handlers;
  const name = nameBox.row.hidden ? '' : nameBox.get();
  const logTime = log.getAttribute('aria-checked') === 'true';
  close();
  draft = '';
  if (which === 'onSave') h?.onSave(name, logTime);
  else h?.onDiscard();
};
save.addEventListener('click', choose('onSave'));
/** @type {HTMLElement} */ (panel.querySelector('.end-discard')).addEventListener('click', choose('onDiscard'));
log.addEventListener('click', () => {
  logChoice = log.getAttribute('aria-checked') !== 'true';
  showLogTime(logChoice);
});
/** @type {HTMLElement} */ (panel.querySelector('.box-x')).addEventListener('click', cancelEnd);
// A click on the shade closes it (the title bar and tabs are above the shade, so
// minimizing or switching tabs doesn't). Pressing on the shade doesn't move focus.
const shade = $('shade');
shade.addEventListener('mousedown', (e) => e.preventDefault());
shade.addEventListener('click', cancelEnd);

/** What Tab / ← → move between: the NAME field (when shown) and the buttons. */
const stops = () => /** @type {HTMLElement[]} */ ([...panel.querySelectorAll('input, button')].filter((b) => !b.closest('[hidden]')));

/** Move focus to the next / previous stop, staying inside the box. @param {number} dir */
function cycle(dir) {
  const list = stops();
  const at = list.indexOf(/** @type {HTMLElement} */ (document.activeElement));
  list[at < 0 ? list.indexOf(save) : (at + dir + list.length) % list.length].focus();
}

// Typing in NAME: main.js leaves the keys to the field, so Enter (save) and Tab are handled here.
nameBox.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); save.click(); }
  else if (e.key === 'Tab') { e.preventDefault(); cycle(e.shiftKey ? -1 : 1); }
});
/**
 * Keys while the box is open (main.js sends them all here; other shortcuts are off).
 * Enter presses the focused button, or SAVE +1 when none is focused; Space only a focused one. Tab / Shift+Tab
 * and ← → move between the buttons and stay inside the box. Returns whether it used the key.
 * @param {KeyboardEvent} e
 */
export function endKey(e) {
  if (e.ctrlKey || e.altKey || e.metaKey) return false; // Ctrl+Tab etc. switch tabs (main.js)
  const focused = panel.contains(document.activeElement) && document.activeElement instanceof HTMLButtonElement
    ? /** @type {HTMLButtonElement} */ (document.activeElement) : null;
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!e.repeat) (focused || save).click();
    return true;
  }
  if (e.key === ' ') return focused ? false : (e.preventDefault(), true); // Space presses a focused button only
  const dir = e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!dir) return false;
  e.preventDefault();
  cycle(dir);
  return true;
}
