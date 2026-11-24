// @ts-check
// Pixel digits for the card: the big count (BIG) and the focus timer (SMALL).
// Both are the same square-pixel look as the blocks, heatmap and focus well.
// Pure (no DOM) — drawn by ui/pixels.js, tested in tests/pixelfont.test.js.

/** @typedef {Record<string, string[]>} Font one glyph per character, rows of '0' / '1' */

/** 3×5 digits for the timer (`24:37`). */
export const SMALL = {
  0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '001', '001', '001'],
  8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'],
  ':': ['0', '1', '0', '1', '0'],
  // for the focus well's side numbers ("1h 40m", "16/42")
  h: ['100', '100', '111', '101', '101'], m: ['000', '111', '111', '101', '101'],
  s: ['000', '111', '100', '011', '111'],
  '/': ['001', '001', '010', '100', '100'], ' ': ['0', '0', '0', '0', '0'],
};

// BIG: 7×13 with 2-pixel strokes, the SMALL shapes made chunky. Built from five
// bands: top bar (2 rows), upper sides (3), middle bar (2), lower sides (4), bottom bar (2),
// so 13 rows of 6 px = the count row's 78 px band.
const FULL = '1111111', LEFT = '1100000', RIGHT = '0000011', BOTH = '1100011';
/** @param {string} t @param {string} u @param {string} m @param {string} l @param {string} b */
const bands = (t, u, m, l, b) => [t, t, u, u, u, m, m, l, l, l, l, b, b];

/** 7×13 digits for the big count. */
export const BIG = {
  0: bands(FULL, BOTH, BOTH, BOTH, FULL),
  1: ['0001100', '0011100', '0111100', '1101100', ...Array(7).fill('0001100'), FULL, FULL],
  2: bands(FULL, RIGHT, FULL, LEFT, FULL),
  3: bands(FULL, RIGHT, FULL, RIGHT, FULL),
  4: bands(BOTH, BOTH, FULL, RIGHT, RIGHT),
  5: bands(FULL, LEFT, FULL, RIGHT, FULL),
  6: bands(FULL, LEFT, FULL, BOTH, FULL),
  7: bands(FULL, RIGHT, RIGHT, RIGHT, RIGHT),
  8: bands(FULL, BOTH, FULL, BOTH, FULL),
  9: bands(FULL, BOTH, FULL, RIGHT, FULL),
};

/**
 * Where every pixel of `text` goes, one blank column between glyphs. Unlit pixels
 * inside a digit come back with `on: false` (drawn faintly, like the empty glass);
 * a colon has none. Characters the font lacks are skipped.
 * @param {string} text @param {Font} font
 * @returns {{ cells: { r: number, c: number, on: boolean }[], cols: number, rows: number }}
 */
export function layout(text, font) {
  /** @type {{ r: number, c: number, on: boolean }[]} */
  const cells = [];
  let x = 0;
  let rows = 0;
  for (const ch of text) {
    const g = font[ch];
    if (!g) continue;
    rows = Math.max(rows, g.length);
    g.forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit === '1') cells.push({ r, c: x + c, on: true });
      else if (ch !== ':') cells.push({ r, c: x + c, on: false });
    }));
    x += g[0].length + 1;
  }
  return { cells, cols: Math.max(0, x - 1), rows };
}

/**
 * The biggest whole pixel size (max…min) at which `cols` pixels fit in `avail` px,
 * so long counts shrink instead of overflowing. Never below `min`.
 * @param {number} cols @param {number} avail @param {number} [max] @param {number} [min]
 */
export function fitPixel(cols, avail, max = 6, min = 3) {
  for (let px = max; px > min; px--) if (cols * px <= avail) return px;
  return min;
}
