// END SESSION popover: opens when you press ■, or by itself when time is up.
// SAVE +1 adds +1 (with the session's time when LOG TIME is ticked), DISCARD
// drops the session. The LOG TIME box is remembered per tracker. It sits under
// the time on top of the focus well, small like the heatmap day popover. Esc or a
// click elsewhere just closes it: the session stays paused (a finished one stays
// done) until ■ / ✓ opens it again. UI only: choices go out through handlers.
import { $ } from './dom.js';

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
  '<span class="end-box"></span>LOG TIME</button>';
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
 * Open centred under `anchor` (the well's time), kept inside the window.
 * @param {EndHandlers} hs
 * @param {{ sec: number, done: boolean, logTime: boolean, anchor: DOMRect }} info
 */
export function openEnd(hs, info) {
  handlers = hs;
  open = true;
  title.textContent = info.done ? `TIME'S UP · ${focusedLabel(info.sec)}` : `${focusedLabel(info.sec)} FOCUSED`;
  showLogTime(info.logTime);
  panel.classList.toggle('done', info.done);
  panel.style.top = `${info.anchor.bottom + 8}px`;
  panel.classList.add('open');
  const w = panel.offsetWidth;
  const left = info.anchor.left + info.anchor.width / 2 - w / 2;
  panel.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, left)))}px`;
  requestAnimationFrame(() => save.focus());
}

/** Close without choosing. */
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
document.addEventListener('pointerdown', (e) => {
  if (open && e.target instanceof Node && !panel.contains(e.target)) cancelEnd();
});
