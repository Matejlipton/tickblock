// @ts-check
// Exchange rates: an amount typed in another currency is converted to the tracker's
// own when it's logged, so totals stay one sum of `cents`. The entry keeps what was
// typed (`orig`), and later rate changes never touch it. Pure; tested in tests/rates.test.js.
import { addDays, dayKey, isDayKey, parseDayKey } from './model.js';
import { CURRENCIES, MAX_CENTS, isCurrency } from './money.js';

/** @typedef {{ checked: string, perEur: Record<string, number> }} Rates   checked = the day they were fetched; perEur = how much of each currency 1 EUR buys */
/** @typedef {{ cents: number, orig?: import('./model.js').Orig }} Paid   cents in the tracker's currency; orig = what was typed, if in another one */

/**
 * Rates loaded from disk, or null unless there's a usable one for every currency.
 * @param {any} raw @returns {Rates | null}
 */
export function cleanRates(raw) {
  if (!raw || typeof raw !== 'object' || !isDayKey(raw.checked)) return null;
  /** @type {Record<string, number>} */
  const perEur = {};
  for (const { code } of CURRENCIES) {
    const n = raw.perEur?.[code];
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null;
    perEur[code] = n;
  }
  return { checked: raw.checked, perEur };
}

/**
 * The rate service's reply, a list of `{ base: 'EUR', quote: 'USD', rate: 1.08 }`, or null if it isn't one.
 * @param {unknown} reply @param {string} today
 */
export function parseRates(reply, today) {
  if (!Array.isArray(reply)) return null;
  /** @type {Record<string, unknown>} */
  const perEur = { EUR: 1 };
  for (const r of reply) if (r?.base === 'EUR' && isCurrency(r.quote)) perEur[r.quote] = r.rate;
  return cleanRates({ checked: today, perEur });
}

const MAX_JUMP = 0.2;
const TRUST_DAYS = 7;

/**
 * Can new rates replace the last ones? Not if a currency moved more than 20%: that's
 * a mistake at the service, so the last rates stay in use. Rates older than a week no
 * longer count, so a wrong one can't keep the right ones out for good.
 * @param {Rates} next @param {Rates | null} last
 */
export function plausibleRates(next, last) {
  if (!last || dayKey(addDays(parseDayKey(last.checked), TRUST_DAYS)) < next.checked) return true;
  return CURRENCIES.every(({ code }) => Math.abs(next.perEur[code] / last.perEur[code] - 1) <= MAX_JUMP);
}

/**
 * An amount typed in `from`, as a tracker in `to` records it. Undefined when it
 * needs a rate and there is none.
 * @param {number} cents @param {string} from @param {string} to @param {Rates | null} rates
 * @returns {Paid | undefined}
 */
export function toTracker(cents, from, to, rates) {
  if (from === to) return { cents };
  if (!rates) return undefined;
  const converted = Math.round((cents * rates.perEur[to]) / rates.perEur[from]);
  return { cents: Math.min(converted, MAX_CENTS), orig: { cents, currency: from } };
}
