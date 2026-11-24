// @ts-check
// The focus well: falling blocks that fill it exactly as a session runs. Pure (no
// DOM) — drawn by ui/game.js, tested in tests/blocks.test.js.
//
// The well is COLS × ROWS cells, tiled by four-cell pieces in drop order (bottom
// up). Pieces landed = floor(N × fraction), so the fill is exact: a 25-minute
// session lands one piece about every 36 s and the last one at 0:00. Meanwhile the
// next piece steps down one cell at a time from above the walls to its spot.
// Every piece drops straight down onto the floor or earlier pieces (no overhangs),
// so the path it falls along is always clear.

export const COLS = 12;
export const ROWS = 14;
/** Empty rows between a new piece and the wall tops (kept small so a tall piece stays inside the card). */
export const SPAWN_GAP = 1;

/** @typedef {[number, number]} Cell [row, col]; row 0 = the top of the well */
/** @typedef {'I' | 'O' | 'T' | 'L' | 'J' | 'S' | 'Z'} Kind */
/** @typedef {{ kind: Kind, cells: Cell[] }} Piece */

/** @type {Record<Kind, Cell[]>} */
const SHAPES = {
  I: [[0, 0], [0, 1], [0, 2], [0, 3]], O: [[0, 0], [0, 1], [1, 0], [1, 1]], T: [[0, 0], [0, 1], [0, 2], [1, 1]],
  L: [[0, 0], [1, 0], [2, 0], [2, 1]], J: [[0, 1], [1, 1], [2, 1], [2, 0]], S: [[0, 1], [0, 2], [1, 0], [1, 1]],
  Z: [[0, 0], [0, 1], [1, 1], [1, 2]],
};

/** Shift to the top-left corner and sort, so equal rotations compare equal. @param {Cell[]} cs @returns {Cell[]} */
function normalize(cs) {
  const r0 = Math.min(...cs.map((c) => c[0]));
  const c0 = Math.min(...cs.map((c) => c[1]));
  return cs.map(([r, c]) => /** @type {Cell} */ ([r - r0, c - c0])).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** Every distinct rotation of every shape. */
const ORIENTATIONS = /** @type {{ kind: Kind, cells: Cell[] }[]} */ ([]);
for (const [kind, shape] of Object.entries(SHAPES)) {
  const seen = new Set();
  let cs = shape;
  for (let i = 0; i < 4; i++) {
    const n = normalize(cs);
    const key = JSON.stringify(n);
    if (!seen.has(key)) {
      seen.add(key);
      ORIENTATIONS.push({ kind: /** @type {Kind} */ (kind), cells: n });
    }
    cs = cs.map(([r, c]) => /** @type {Cell} */ ([c, -r]));
  }
}

/** Small seeded random numbers, so the layout is the same on every run. @param {number} seed */
function random(seed) {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

/**
 * Tile a cols × rows well with pieces, each droppable straight down when its turn
 * comes. Fills the lowest, leftmost empty cell first and backtracks on dead ends.
 * @param {number} cols @param {number} rows @param {number} seed
 * @returns {Piece[]}
 */
export function tileWell(cols, rows, seed) {
  const rand = random(seed);
  /** @type {number[][]} piece index per cell, -1 = empty */
  const grid = Array.from({ length: rows }, () => Array(cols).fill(-1));
  /** @type {Piece[]} */
  const pieces = [];
  const firstEmpty = () => {
    for (let r = rows - 1; r >= 0; r--) for (let c = 0; c < cols; c++) if (grid[r][c] < 0) return [r, c];
    return null;
  };
  const shuffled = () => {
    const a = [...ORIENTATIONS];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const fill = () => {
    const target = firstEmpty();
    if (!target) return true;
    for (const o of shuffled()) {
      for (const [ar, ac] of o.cells) {
        const cells = o.cells.map(([r, c]) => /** @type {Cell} */ ([target[0] + r - ar, target[1] + c - ac]));
        if (!cells.every(([r, c]) => r >= 0 && r < rows && c >= 0 && c < cols && grid[r][c] < 0)) continue;
        const own = new Set(cells.map((x) => `${x}`));
        // resting on the floor, an earlier piece or itself: nothing hangs over an empty cell
        if (!cells.every(([r, c]) => r === rows - 1 || grid[r + 1][c] >= 0 || own.has(`${r + 1},${c}`))) continue;
        for (const [r, c] of cells) grid[r][c] = pieces.length;
        pieces.push({ kind: o.kind, cells });
        if (fill()) return true;
        pieces.pop();
        for (const [r, c] of cells) grid[r][c] = -1;
      }
    }
    return false;
  };
  if (!fill()) throw new Error(`no tiling for ${cols}×${rows}`);
  return pieces;
}

/** The well's pieces in the order they land. */
export const PIECES = tileWell(COLS, ROWS, 11);
/** Pieces in a full well. */
export const PIECE_COUNT = PIECES.length;

/** Pieces landed at this fraction of the session (0…1). @param {number} f */
export const landedCount = (f) =>
  Math.max(0, Math.min(PIECE_COUNT, Math.floor(PIECE_COUNT * Math.max(0, Math.min(1, f)) + 1e-9)));

/**
 * The piece on its way down at this fraction: which one and where its cells are now
 * (rows above the walls are negative). It appears SPAWN_GAP rows above the walls and
 * steps one row down at a time, reaching its spot as it lands. null once the well is full.
 * @param {number} f
 * @returns {{ index: number, cells: Cell[] } | null}
 */
export function fallingPiece(f) {
  const index = landedCount(f);
  if (index >= PIECE_COUNT) return null;
  const p = PIECES[index];
  const top = Math.min(...p.cells.map((c) => c[0]));
  const height = Math.max(...p.cells.map((c) => c[0])) - top + 1;
  const start = -SPAWN_GAP - height; // its top row when it appears
  const dist = top - start;
  const progress = Math.max(0, Math.min(1, PIECE_COUNT * Math.max(0, f) - index));
  const lift = dist - Math.floor(dist * progress + 1e-9); // rows above its spot
  return { index, cells: p.cells.map(([r, c]) => /** @type {Cell} */ ([r - lift, c])) };
}
