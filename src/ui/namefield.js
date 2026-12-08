// The NAME field for a +1 (trackers with NAME EACH +1 on): a label + a one-line input
// whose native suggestion list holds the tracker's recent names. Used by the amount box,
// the LOG +1 box and END SESSION; each box places the row and reads it on submit.
// UI only: cleaning the name is cleanEntryName in model.js (addEntry does it).
import { ENTRY_NAME_MAX, recentEntryNames } from '../model.js';

let made = 0;

/**
 * @param {string} cls extra class for the row, so each box can size it
 * @returns {{ row: HTMLElement, input: HTMLInputElement, fill: (t: import('../model.js').Tracker, value?: string) => void, get: () => string }}
 */
export function nameField(cls) {
  const id = `nameList${++made}`;
  const row = document.createElement('label');
  row.className = `nm-row ${cls}`;
  row.innerHTML =
    '<span class="nm-label">NAME</span>' +
    `<input class="nm-input" maxlength="${ENTRY_NAME_MAX}" spellcheck="false" autocomplete="off" placeholder="optional" list="${id}" aria-label="name for this +1">` +
    `<datalist id="${id}"></datalist>`;
  const input = /** @type {HTMLInputElement} */ (row.querySelector('.nm-input'));
  const list = /** @type {HTMLDataListElement} */ (row.querySelector('datalist'));
  let shown = '';
  return {
    row,
    input,
    /** Empty the field (or set it to `value`) and load this tracker's recent names as suggestions. */
    fill(t, value = '') {
      input.value = value;
      const names = recentEntryNames(t);
      const key = names.join('\n');
      if (key === shown) return;
      shown = key;
      list.replaceChildren(...names.map((n) => Object.assign(document.createElement('option'), { value: n })));
    },
    get: () => input.value,
  };
}
