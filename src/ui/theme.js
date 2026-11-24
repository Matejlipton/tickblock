// Tracker colours → CSS. The whole UI reads `--accent`; switching trackers
// changes it, and style.css animates the change (registered @property).

export const COLOR_HEX = {
  green: '#6bff1f',
  cyan: '#3dd6f5',
  magenta: '#f066f0',
  orange: '#ff6a1a',
  amber: '#ffb800',
  white: '#ffffff',
};

/** @param {string} color a tracker colour name */
export const hexOf = (color) => COLOR_HEX[color] || COLOR_HEX.green;

let current = '';

/**
 * Set the app accent. `--super` (150%+ heatmap days) and `--glass` (the focus
 * well's falling piece, white) stay distinct from it: on a white tracker it turns
 * grey so it still stands out from the white blocks. @param {string} color
 */
export function applyAccent(color) {
  if (color === current) return;
  current = color;
  const root = document.documentElement.style;
  root.setProperty('--accent', hexOf(color));
  root.setProperty('--super', color === 'amber' ? COLOR_HEX.white : COLOR_HEX.amber);
  root.setProperty('--glass', color === 'white' ? '#6e6e6e' : COLOR_HEX.white);
}
