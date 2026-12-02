// @ts-check
// Pixel digits for the card: the big count (BIG) and the focus timer (SMALL), plus
// the mini timer's thin clock digits (THIN).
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
  // A–Z, + and a ▶ chevron for the button labels (START, +1 SESSIONS, UNDO; ui/card.js, ui/focus.js)
  ...letters({
    A: '111101111101101', B: '110101110101110', C: '111100100100111', D: '110101101101110', E: '111100111100111',
    F: '111100111100100', G: '111100101101111', H: '101101111101101', I: '111010010010111', J: '001001001101111',
    K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '111101101101111',
    P: '111101111100100', Q: '111101101111001', R: '110101110101101', S: '111100111001111', T: '111010010010010',
    U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101111010010',
    Z: '111001010100111', '+': '000010111010000', '>': '100110111110100',
  }),
};

/** 3×5 glyphs written as 15 bits, row by row. @param {Record<string, string>} bits */
function letters(bits) {
  /** @type {Font} */
  const out = {};
  for (const [ch, b] of Object.entries(bits)) out[ch] = [0, 3, 6, 9, 12].map((i) => b.slice(i, i + 3));
  return out;
}

/** Whether every character of `text` has a glyph (else the caller falls back to normal text). @param {string} text @param {Font} font */
export function canDraw(text, font) {
  return [...text].every((ch) => Object.hasOwn(font, ch));
}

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

/** 5×7 digits with thin 1-pixel strokes and rounded corners, for the mini timer's clock
    (look "G", picked from a mock 2026-12-02: the 3×5 ones felt cramped there). */
export const THIN = {
  0: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ':': ['0', '0', '1', '0', '1', '0', '0'],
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
 * The biggest pixel size (max, max − step, … down to min) at which `cols` pixels fit in
 * `avail` px, so long counts shrink instead of overflowing. Never below `min`. A step of
 * ⅔ keeps every size on whole screen pixels at 150% scaling.
 * @param {number} cols @param {number} avail @param {number} [max] @param {number} [min] @param {number} [step]
 */
export function fitPixel(cols, avail, max = 6, min = 3, step = 1) {
  for (let k = 0; max - k * step > min + 1e-9; k++) if (cols * (max - k * step) <= avail + 1e-9) return max - k * step;
  return min;
}
