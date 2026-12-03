// The currency symbol next to an amount field, as a button: a click steps through the
// currencies, and typing a symbol ("£4") picks that one. Used by the amount box and the
// LOG +1 box. UI only: converting is in rates.js.
import { currencySymbol, nextCurrency, typedCurrency } from '../money.js';
import { retrigger } from './dom.js';

/**
 * @param {HTMLElement} button @param {HTMLInputElement} input
 * @param {() => void} onSwitch called when the user changes the currency
 */
export function currencyPicker(button, input, onSwitch) {
  let code = 'USD';
  /** @param {string} next */
  const set = (next) => {
    code = next;
    button.textContent = currencySymbol(next);
    button.setAttribute('aria-label', `currency: ${next}`);
  };
  /** @param {string} next */
  const pick = (next) => {
    if (next === code) return;
    set(next);
    retrigger(button, 'swap');
    onSwitch();
  };
  button.title = 'Change currency (exchange rates come from the internet)';
  button.addEventListener('mousedown', (e) => e.preventDefault()); // keep the cursor in the amount
  button.addEventListener('click', () => pick(nextCurrency(code)));
  input.addEventListener('input', () => {
    const typed = typedCurrency(input.value);
    if (!typed) return;
    input.value = input.value.replace(currencySymbol(typed), ''); // it's on the button now
    pick(typed);
  });
  return { set, get: () => code };
}
