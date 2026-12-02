// A stat tile's value split into number runs and unit parts, so the units ($, h, m, d, k…)
// can be drawn dimmer than the numbers (ui/stats.js). Pure: no DOM.

/**
 * "$30" → [{ text: '$', unit: true }, { text: '30', unit: false }]; "1h 30m" → 1 · "h " · 30 · "m".
 * A number run is a digit followed by digits, "." or ","; everything else is unit (spaces too).
 * @param {string} text
 * @returns {{ text: string, unit: boolean }[]}
 */
export function valueParts(text) {
  return text.split(/(\d[\d.,]*)/).filter((p) => p !== '').map((p) => ({ text: p, unit: !/^\d/.test(p) }));
}
