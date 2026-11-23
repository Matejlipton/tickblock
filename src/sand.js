// @ts-check
// The pixel hourglass: its dot grid and which sand dots are lit for a given
// fraction of the session. Pure (no DOM) — drawn by ui/focus.js, tested in
// tests/sand.test.js.
//
// Grains moved = floor(N × fraction), so the sand is exact: one grain per
// duration / N (27 grains: a 25-minute session moves one about every 56 s).
// 11 wide × 13 tall, walls stepping in every 2 rows, so it reads taller than wide.
// The top drains level by level from the top (centre of each level first, so
// the surface dips), and the bottom builds a mound (centre first, outward and up).

/** `#` frame, `t` top sand, `b` bottom sand, `|` the neck the grain falls through, `.` nothing. */
export const GRID = [
  '###########',
  '.#ttttttt#.',
  '.#ttttttt#.',
  '..#ttttt#..',
  '..#ttttt#..',
  '...#ttt#...',
  '....#|#....',
  '...#bbb#...',
  '..#bbbbb#..',
  '..#bbbbb#..',
  '.#bbbbbbb#.',
  '.#bbbbbbb#.',
  '###########',
];

export const ROWS = GRID.length;
export const COLS = GRID[0].length;
export const CENTER = (COLS - 1) / 2;
export const NECK_ROW = GRID.findIndex((r) => r.includes('|'));

/** @typedef {[number, number]} Cell [row, col] */

/** Every cell of one kind, top-left to bottom-right. @param {string} ch @returns {Cell[]} */
export function cellsOf(ch) {
  /** @type {Cell[]} */
  const out = [];
  GRID.forEach((row, r) => [...row].forEach((c, col) => { if (c === ch) out.push([r, col]); }));
  return out;
}

/**
 * Sort cells by `slope × depth + distance from the centre`, then depth, then left
 * before right. slope 2 = a 1:2 cone (each grain rests on one below it); a big
 * slope = strictly level by level. @param {(c: Cell) => number} depth @param {number} slope
 */
const coneSort = (depth, slope) => (/** @type {Cell} */ a, /** @type {Cell} */ b) =>
  (depth(a) * slope + Math.abs(a[1] - CENTER)) - (depth(b) * slope + Math.abs(b[1] - CENTER)) || depth(a) - depth(b) || a[1] - b[1];

const TOP = cellsOf('t');
const BOTTOM = cellsOf('b');
const topRow = Math.min(...TOP.map((c) => c[0]));
const bottomRow = Math.max(...BOTTOM.map((c) => c[0]));

/** Order the top grains leave in: the surface sinks level by level, centre first. */
export const DRAIN = [...TOP].sort(coneSort((c) => c[0] - topRow, 100));
/** Order the bottom fills in: a mound growing from the centre of the floor. */
export const PILE = [...BOTTOM].sort(coneSort((c) => bottomRow - c[0], 2));
/** Grains in a full chamber. */
export const GRAINS = TOP.length;

/** Grains that have fallen at this fraction (0…1). @param {number} f */
export const grainsMoved = (f) => Math.max(0, Math.min(GRAINS, Math.floor(GRAINS * Math.max(0, Math.min(1, f)) + 1e-9)));

/**
 * Lit sand at this fraction, as Sets of "row,col" keys.
 * @param {number} f
 * @returns {{ moved: number, top: Set<string>, bottom: Set<string> }}
 */
export function sandCells(f) {
  const moved = grainsMoved(f);
  const key = (/** @type {Cell} */ c) => `${c[0]},${c[1]}`;
  return {
    moved,
    top: new Set(DRAIN.slice(moved).map(key)),
    bottom: new Set(PILE.slice(0, moved).map(key)),
  };
}

/**
 * How many dots a falling grain drops below the neck before it lands on the
 * mound (the empty cells of the centre column). @param {number} moved
 */
export function fallRows(moved) {
  const filled = new Set(PILE.slice(0, moved).map((c) => `${c[0]},${c[1]}`));
  let n = 0;
  for (let r = NECK_ROW + 1; r < ROWS && GRID[r][CENTER] === 'b' && !filled.has(`${r},${CENTER}`); r++) n++;
  return n;
}
