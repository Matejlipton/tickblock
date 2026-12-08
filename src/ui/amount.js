// "Ask each time" box: on a money tracker that asks for every +1, the +1 button
// opens this box above itself, pre-filled with the last amount; on a tracker with
// NAME EACH +1 it also has a NAME field (ALWAYS opens it on every +1, name only when
// money doesn't ask). Enter / ADD (or the +1 button again) records it, Esc or a click
// elsewhere cancels; a blank name is fine. After a focus session's SAVE +1 it opens `modal` instead: in the middle
// of the window over the shade, like the END SESSION box, with a ×; Esc, the × or a
// click on the shade cancels (the title bar and tabs don't). The amount can be in another
// currency (currency.js). UI only: the result goes out through handlers.
import { centsToInput, parseMoney } from '../money.js';
import { toTracker } from '../rates.js';
import { store } from '../store.js';
import { currencyPicker } from './currency.js';
import { $, el, retrigger } from './dom.js';
import { nameField } from './namefield.js';

/**
 * @typedef {{ onCurrency: () => void, onNoRate: () => void }} MoneyHandlers   the currency was switched / an amount can't be converted yet
 * @typedef {MoneyHandlers & { onSubmit: (got: { paid?: import('../rates.js').Paid, name: string }) => void, onCancel?: () => void }} AmountHandlers
 * @typedef {{
 *   money: { cents: number, currency: string } | null,
 *   names: import('../model.js').Tracker | null,
 * }} AskInfo   money = ask the amount (pre-filled); names = show the NAME field, with this tracker's recent names
 */

const box = $('amount');
box.innerHTML =
  '<div class="amount-label">HOW MUCH FOR THIS ONE?</div>' +
  '<div class="amount-row"><button class="amount-symbol"></button>' +
  '<input class="amount-input" inputmode="decimal" spellcheck="false" aria-label="amount for this +1">' +
  '<button class="amount-add">ADD</button></div>' +
  '<button class="box-x" title="Close (Esc)" aria-label="Close">' +
  '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8"/></svg></button>';
const input = /** @type {HTMLInputElement} */ (box.querySelector('.amount-input'));
const currency = currencyPicker(/** @type {HTMLElement} */ (box.querySelector('.amount-symbol')), input, () => handlers?.onCurrency());
const addBtn = /** @type {HTMLElement} */ (box.querySelector('.amount-add'));
const label = /** @type {HTMLElement} */ (box.querySelector('.amount-label'));
const moneyRow = /** @type {HTMLElement} */ (box.querySelector('.amount-row'));
const nameBox = nameField('amount-name');
box.insertBefore(nameBox.row, moneyRow.nextSibling);
const closeX = /** @type {HTMLElement} */ (box.querySelector('.box-x'));

let open = false;
/** @type {AmountHandlers | null} */
let handlers = null;
/** The tracker's own currency: what the amount is recorded in. */
let home = 'USD';

export const isAmountOpen = () => open;

/**
 * @param {AmountHandlers} hs @param {AskInfo} info
 * @param {{ modal?: boolean }} [opts] modal = centred over the shade (after a focus session)
 */
export function openAmount(hs, info, opts = {}) {
  handlers = hs;
  open = true;
  moneyRow.hidden = !info.money;
  if (info.money) {
    home = info.money.currency;
    currency.set(home);
    input.value = centsToInput(info.money.cents);
  }
  nameBox.row.hidden = !info.names;
  if (info.names) nameBox.fill(info.names);
  label.textContent = info.money ? 'HOW MUCH FOR THIS ONE?' : 'NAME THIS ONE';
  (info.money ? moneyRow : nameBox.row).append(addBtn); // ADD sits on the top row
  box.classList.toggle('modal', !!opts.modal);
  if (opts.modal) box.removeAttribute('style'); // style.css centres it
  else {
    const r = el.add.getBoundingClientRect();
    box.style.left = `${r.left}px`;
    box.style.width = `${r.width}px`;
    box.style.bottom = `${innerHeight - r.top + 8}px`;
  }
  box.classList.add('open');
  const first = info.money ? input : nameBox.input;
  requestAnimationFrame(() => { first.focus(); first.select(); });
}

export function closeAmount() {
  if (!open) return;
  open = false;
  handlers = null;
  box.classList.remove('open', 'shake');
  if (box.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
}

/** Record what's typed; a value that isn't an amount (or has no exchange rate yet) shakes the box and keeps it open. */
export function submitAmount() {
  /** @type {import('../rates.js').Paid | undefined} */
  let paid;
  if (!moneyRow.hidden) {
    const cents = parseMoney(input.value);
    paid = cents === undefined ? undefined : toTracker(cents, currency.get(), home, store.state.settings.rates);
    if (!paid) {
      if (cents !== undefined) handlers?.onNoRate();
      retrigger(box, 'shake');
      input.focus();
      input.select();
      return;
    }
  }
  const name = nameBox.row.hidden ? '' : nameBox.get();
  const h = handlers;
  closeAmount();
  h?.onSubmit({ paid, name });
}

function cancel() {
  const h = handlers;
  closeAmount();
  h?.onCancel?.();
}

box.addEventListener('keydown', (e) => {
  if (!(e.target instanceof HTMLInputElement)) return;
  if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submitAmount(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
});
addBtn.addEventListener('click', submitAmount);
closeX.addEventListener('click', cancel);
$('shade').addEventListener('click', () => { if (open && box.classList.contains('modal')) cancel(); });
// A click anywhere else cancels — except the +1 button, which accepts the amount instead.
// The modal box only closes from the shade (above), so a click on a tab keeps its session waiting.
document.addEventListener('pointerdown', (e) => {
  if (!open || box.classList.contains('modal') || !(e.target instanceof Node)) return;
  if (box.contains(e.target) || el.add.contains(e.target)) return;
  cancel();
});
