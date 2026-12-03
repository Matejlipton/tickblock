// @ts-check
// Money amounts: always stored as integer cents (no float rounding), shown with
// the tracker's currency. Pure; tested in tests/money.test.js.

/** Currencies a tracker can use, with the symbol shown in the UI. */
export const CURRENCIES = [
  { code: 'USD', symbol: '$' },
  { code: 'GBP', symbol: '£' },
  { code: 'EUR', symbol: '€' },
];

/** Biggest amount a single entry or rate may hold: 10 000.00. */
export const MAX_CENTS = 1_000_000;

/** @param {unknown} code */
export const isCurrency = (code) => CURRENCIES.some((c) => c.code === code);

/** @param {string} code */
export const currencySymbol = (code) => (CURRENCIES.find((c) => c.code === code) || CURRENCIES[0]).symbol;

/** The currency whose symbol is in the text ("£4" → GBP), if any. @param {string} text */
export const typedCurrency = (text) => CURRENCIES.find((c) => text.includes(c.symbol))?.code;

/** The next currency in the list, back to the first after the last. @param {string} code */
export const nextCurrency = (code) => CURRENCIES[(CURRENCIES.findIndex((c) => c.code === code) + 1) % CURRENCIES.length].code;

/**
 * Display an amount, e.g. formatMoney(175, 'GBP') → "£1.75".
 * @param {number} cents @param {string} code
 */
export function formatMoney(cents, code) {
  const currency = isCurrency(code) ? code : 'USD';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}

/**
 * Compact amount for small tiles: "£9.75", "£123.45", "£20" (whole amounts drop ".00"),
 * "£1,235" (no pence from 1,000), "£12.3k" from 10,000, "£123k" from 100,000.
 * @param {number} cents @param {string} code
 */
export function formatMoneyShort(cents, code) {
  const currency = isCurrency(code) ? code : 'USD';
  const units = cents / 100;
  if (units < 1000 && cents % 100 !== 0) return formatMoney(cents, currency);
  if (units < 10000) return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(units);
  const k = units / 1000;
  return `${currencySymbol(currency)}${k < 100 ? (Math.floor(k * 10) / 10).toString() : Math.floor(k).toString()}k`;
}

/**
 * A per-hour rate for a small tile: rounded to whole money ("£19.99" → "£20"), since pence
 * on a rate say little and would shrink the whole stat row. Under 1 it keeps them ("£0.40").
 * @param {number} cents @param {string} code
 */
export function formatRateShort(cents, code) {
  return formatMoneyShort(cents < 100 ? cents : Math.round(cents / 100) * 100, code);
}

/** Plain "1.75" for an input field. @param {number} cents */
export const centsToInput = (cents) => (cents / 100).toFixed(2);

/**
 * Read what someone typed: "1.75", "1,75", "£2", " 3 ", "1,234.50" → cents.
 * The last `.` or `,` followed by 1–2 digits is the decimal point; other separators
 * are thousands marks. Returns undefined for no number or a negative one.
 * @param {string} text
 */
export function parseMoney(text) {
  if (/-/.test(text)) return undefined;
  const raw = text.replace(/[^\d.,]/g, '');
  if (!/\d/.test(raw)) return undefined;
  const m = raw.match(/^(.*?)[.,](\d{1,2})$/);
  const whole = (m ? m[1] : raw).replace(/[.,]/g, '');
  const frac = m ? m[2].padEnd(2, '0') : '00';
  const cents = Number(whole || '0') * 100 + Number(frac);
  return Number.isFinite(cents) ? Math.min(cents, MAX_CENTS) : undefined;
}
