// "LOG +1" box: Shift+click on +1 opens it above the button to record a +1 by hand,
// stamped with a time of day earlier today (AT). Focus trackers also get a FOCUS
// TIME switch with a minutes field (‹ ›, ↑ ↓); the switch starts from the tracker's
// LOG TIME setting and changes only this +1 (it used to change the setting too, which
// switched time logging off for later sessions, 2026-12-17), and money trackers that ask each
// time get the amount field, and trackers with NAME EACH +1 on a NAME field. Enter / ADD (or a click on +1) records, Esc or a click
// elsewhere cancels; a bad field shakes the box and keeps it open.
// UI only: it checks the fields with manualentry.js / money.js and hands the
// result to the handlers from actions.js.
import { MAX_MINUTES, MIN_MINUTES, checkManual } from '../manualentry.js';
import { centsToInput, parseMoney } from '../money.js';
import { toTracker } from '../rates.js';
import { store } from '../store.js';
import { currencyPicker } from './currency.js';
import { $, el, retrigger } from './dom.js';
import { nameField } from './namefield.js';
import { ICONS, pixelIcon } from './pixels.js';

/**
 * @typedef {import('./amount.js').MoneyHandlers & {
 *   onSubmit: (entry: { at: string, sec?: number, paid?: import('../rates.js').Paid, name: string }) => void,
 *   onCancel?: () => void,
 * }} LogHandlers
 * @typedef {{
 *   clock: string,
 *   focus: { minutes: number, logTime: boolean } | null,
 *   money: { cents: number, currency: string } | null,
 *   names: import('../model.js').Tracker | null,
 * }} LogInfo   clock = the AT box's start ("09:05"); focus / money / names = null when the tracker has none of it;
 *   focus.logTime = the tracker's LOG TIME setting, where FOCUS TIME starts
 */

const box = $('logEntry');
box.innerHTML =
  '<div class="lg-row lg-at"><label class="lg-at-field"><span class="lg-name">AT</span>' +
  '<input class="lg-input lg-clock" inputmode="numeric" maxlength="5" spellcheck="false" autocomplete="off" placeholder="HH:MM" aria-label="time of day, today"></label>' +
  '<button class="lg-add">ADD</button></div>' +
  '<div class="lg-row lg-focus">' +
  '<button class="lg-switch" role="checkbox" aria-checked="true" title="This +1 only · default in settings"><span class="lg-box"></span>FOCUS TIME</button>' +
  '<span class="lg-minutes"><button class="lg-step" data-dir="-1" aria-label="one minute less">‹</button>' +
  '<input class="lg-input lg-min" inputmode="numeric" maxlength="3" spellcheck="false" autocomplete="off" aria-label="focus minutes">' +
  '<button class="lg-step" data-dir="1" aria-label="one minute more">›</button><span class="lg-unit">MIN</span></span></div>' +
  '<div class="lg-row lg-money"><button class="lg-name lg-symbol"></button>' +
  '<input class="lg-input lg-amount" inputmode="decimal" spellcheck="false" autocomplete="off" aria-label="amount for this +1"></div>';
box.setAttribute('aria-label', 'log a +1 by hand');

/** @param {string} sel */
const q = (sel) => /** @type {HTMLElement} */ (box.querySelector(sel));
const clockInput = /** @type {HTMLInputElement} */ (q('.lg-clock'));
const focusRow = q('.lg-focus');
const switchBtn = q('.lg-switch');
const minutesWrap = q('.lg-minutes');
const minutesInput = /** @type {HTMLInputElement} */ (q('.lg-min'));
const moneyRow = q('.lg-money');
const amountInput = /** @type {HTMLInputElement} */ (q('.lg-amount'));
const currency = currencyPicker(q('.lg-symbol'), amountInput, () => handlers?.onCurrency());
const addBtn = q('.lg-add');
const nameBox = nameField('lg-row lg-entry-name');
box.insertBefore(nameBox.row, focusRow);
const stepBtns = /** @type {HTMLButtonElement[]} */ ([...box.querySelectorAll('.lg-step')]);
q('.lg-box').append(pixelIcon(ICONS.check));

let open = false;
/** @type {LogHandlers | null} */
let handlers = null;
/** The tracker's own currency: what the amount is recorded in. */
let home = 'USD';

export const isLogOpen = () => open;

/** @param {boolean} on */
function showSwitch(on) {
  switchBtn.setAttribute('aria-checked', String(on));
  switchBtn.classList.toggle('on', on);
  minutesWrap.classList.toggle('off', !on);
  minutesInput.disabled = !on;
  for (const b of stepBtns) b.disabled = !on;
}

/** @param {LogHandlers} hs @param {LogInfo} info */
export function openLog(hs, info) {
  handlers = hs;
  open = true;
  clockInput.value = info.clock;
  focusRow.hidden = !info.focus;
  if (info.focus) {
    minutesInput.value = String(info.focus.minutes);
    showSwitch(info.focus.logTime);
  }
  nameBox.row.hidden = !info.names;
  if (info.names) nameBox.fill(info.names);
  moneyRow.hidden = !info.money;
  if (info.money) {
    home = info.money.currency;
    currency.set(home);
    amountInput.value = centsToInput(info.money.cents);
  }
  const r = el.add.getBoundingClientRect();
  box.style.left = `${r.left}px`;
  box.style.width = `${r.width}px`;
  box.style.bottom = `${innerHeight - r.top + 8}px`;
  box.classList.add('open');
  requestAnimationFrame(() => { clockInput.focus(); clockInput.select(); });
}

export function closeLog() {
  if (!open) return;
  open = false;
  handlers = null;
  box.classList.remove('open', 'shake');
  if (box.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
}

/** @param {HTMLInputElement} input */
function complain(input) {
  retrigger(box, 'shake');
  input.focus();
  input.select();
}

/** Record what's typed; a field that doesn't check out shakes the box and keeps it open. */
export function submitLog() {
  const withFocus = !focusRow.hidden && switchBtn.getAttribute('aria-checked') === 'true';
  const typedMinutes = minutesInput.value.trim();
  const checked = checkManual({
    clock: clockInput.value,
    minutes: withFocus ? (/^\d+$/.test(typedMinutes) ? Number(typedMinutes) : Number.NaN) : undefined,
    today: store.today,
    nowMs: Date.now(),
  });
  if (!checked.ok) {
    complain(checked.error === 'minutes' ? minutesInput : clockInput);
    return;
  }
  /** @type {import('../rates.js').Paid | undefined} */
  let paid;
  if (!moneyRow.hidden) {
    const cents = parseMoney(amountInput.value);
    if (cents === undefined) { complain(amountInput); return; }
    paid = toTracker(cents, currency.get(), home, store.state.settings.rates);
    if (!paid) { handlers?.onNoRate(); complain(amountInput); return; }
  }
  const name = nameBox.row.hidden ? '' : nameBox.get();
  const h = handlers;
  closeLog();
  h?.onSubmit({ at: checked.at, sec: checked.sec, paid, name });
}

function cancel() {
  const h = handlers;
  closeLog();
  h?.onCancel?.();
}

/** ‹ › / ↑ ↓: a minute less or more, kept between the limits. @param {number} dir */
function stepMinutes(dir) {
  const n = /^\d+$/.test(minutesInput.value.trim()) ? Number(minutesInput.value.trim()) : MIN_MINUTES;
  minutesInput.value = String(Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, n + dir)));
}

box.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); return; }
  const inInput = e.target instanceof HTMLInputElement;
  if (e.key === 'Enter' && inInput) { e.preventDefault(); e.stopPropagation(); submitLog(); return; }
  if (e.target === minutesInput && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    e.stopPropagation();
    stepMinutes(e.key === 'ArrowUp' ? 1 : -1);
  }
});
// Clicks stay inside the box, so a button there keeps keyboard focus (main.js would blur it)
// and Space / Enter then press that button instead of recording the +1.
box.addEventListener('click', (e) => e.stopPropagation());
addBtn.addEventListener('click', submitLog);
// ‹ › step on press and repeat while held (like the focus timer's arrows); a keyboard
// press (Enter / Space, detail 0) arrives as a click instead.
let holdTimer = 0;
const stopHold = () => { clearTimeout(holdTimer); holdTimer = 0; };
for (const b of stepBtns) {
  b.addEventListener('click', (e) => { if (e.detail === 0) stepMinutes(Number(b.dataset.dir)); });
  b.addEventListener('pointerdown', (e) => {
    if (b.disabled || e.button !== 0) return;
    stopHold();
    const dir = Number(b.dataset.dir);
    stepMinutes(dir);
    const repeat = (/** @type {number} */ delay) => { holdTimer = window.setTimeout(() => { stepMinutes(dir); repeat(90); }, delay); };
    repeat(420);
  });
  b.addEventListener('pointerleave', stopHold);
}
addEventListener('pointerup', stopHold);
addEventListener('pointercancel', stopHold);
switchBtn.addEventListener('click', () => showSwitch(switchBtn.getAttribute('aria-checked') !== 'true'));
// A click anywhere else cancels — except the +1 button, which records instead.
document.addEventListener('pointerdown', (e) => {
  if (!open || !(e.target instanceof Node)) return;
  if (box.contains(e.target) || el.add.contains(e.target)) return;
  cancel();
});
