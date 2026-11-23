// END SESSION popover: stopping a focus session asks what to do with the time
// so far — SAVE +1, DISCARD, or (small link) save the time only. It opens under
// the hourglass, small like the heatmap day popover. Esc or a click elsewhere
// goes back to the timer. UI only: choices go out through handlers from actions.js.
import { $ } from './dom.js';

/** @typedef {{ onSave: () => void, onTimeOnly: () => void, onDiscard: () => void, onCancel: () => void }} EndHandlers */

const panel = $('endPanel');
panel.innerHTML =
  '<div class="end-label"><span class="sq"></span><span class="end-title"></span></div>' +
  '<div class="end-row"><button class="end-save">SAVE +1</button><button class="end-discard">DISCARD</button></div>' +
  '<button class="end-time">SAVE TIME ONLY</button>';
const title = /** @type {HTMLElement} */ (panel.querySelector('.end-title'));
const save = /** @type {HTMLButtonElement} */ (panel.querySelector('.end-save'));

let open = false;
/** @type {EndHandlers | null} */
let handlers = null;

export const isEndOpen = () => open;

/** Time focused, short: "12 MIN", "40 SEC". @param {number} sec */
export const focusedLabel = (sec) => (sec < 60 ? `${Math.round(sec)} SEC` : `${Math.round(sec / 60)} MIN`);

/**
 * Open under `anchor` (the hourglass), right edges lined up.
 * @param {EndHandlers} hs @param {{ sec: number, anchor: DOMRect }} info
 */
export function openEnd(hs, info) {
  handlers = hs;
  open = true;
  title.textContent = `${focusedLabel(info.sec)} FOCUSED`;
  panel.style.right = `${innerWidth - info.anchor.right}px`;
  panel.style.top = `${info.anchor.bottom + 8}px`;
  panel.classList.add('open');
  requestAnimationFrame(() => save.focus());
}

/** Close without choosing (back to the timer). */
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

/** @param {keyof EndHandlers} which */
const choose = (which) => () => {
  const h = handlers;
  close();
  h?.[which]();
};
save.addEventListener('click', choose('onSave'));
/** @type {HTMLElement} */ (panel.querySelector('.end-discard')).addEventListener('click', choose('onDiscard'));
/** @type {HTMLElement} */ (panel.querySelector('.end-time')).addEventListener('click', choose('onTimeOnly'));
document.addEventListener('pointerdown', (e) => {
  if (open && e.target instanceof Node && !panel.contains(e.target)) cancelEnd();
});
