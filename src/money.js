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

/**
 * Display an amount, e.g. formatMoney(175, 'GBP') → "£1.75".
 * @param {number} cents @param {string} code
 */
export function formatMoney(cents, code) {
  const currency = isCurrency(code) ? code : 'USD';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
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
