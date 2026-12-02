// The focus well: while the active tracker has a session, the history card turns
// into a little game screen. Blocks fall into a well and fill it exactly as the
// session runs (src/blocks.js), the time sits on top, a cat stands on the right
// wall watching, and the side shows SESSION / TODAY / BLOCKS and the NEXT piece.
// Hovering the well shows ❚❚ / ▶ / ■ (or ✓ once time is up); ‹ › either side of
// the time change it while paused. Read-only: it draws store.state; clicks are
// wired in main.js via `data-act`, like the start button in ui/focus.js.
import { COLS, PIECES, PIECE_COUNT, ROWS, fallingPiece, landedCount } from '../blocks.js';
import { activeTracker, daySessions, focusSecOn } from '../model.js';
import { SMALL } from '../pixelfont.js';
import { store } from '../store.js';
import { elapsedSec, formatClock, formatDuration, fraction, isDone, isPaused, remainingSec } from '../timer.js';
import { retrigger } from './dom.js';
import { miniButton, syncMiniButton } from './minibtn.js';
import { ICONS, drawPixels, pixelIcon, pixelSvg } from './pixels.js';

const SVG = 'http://www.w3.org/2000/svg';

/* ---------- geometry (screen px; the well is 350 × 212, centred in the card in style.css) ---------- */
const P = 2;                                   // one sprite pixel
const CELL = 5 * P;                            // one block: a 5 × 5 sprite
const WALL = 3 * P;
const PW = 350;
const PH = 212;
const WELL_W = COLS * CELL;
const WELL_X = Math.round((PW - (WELL_W + 2 * WALL)) / 2); // the left wall's outer edge
const IN_X = WELL_X + WALL;                    // the first column of blocks
const WELL_TOP = 58;                           // top of the walls
const FLOOR_Y = WELL_TOP + ROWS * CELL;
const CLOCK_PX = 4;
const SIDE_PX = 3;
const NEXT_X = IN_X + WELL_W + WALL + 20;
const NEXT_Y = 122;

/* ---------- sprites: '#' accent, 'x' light accent, 'w' white ---------- */
/** Block faces, by piece kind. */
const FACES = {
  frame: ['#####', '#...#', '#.#.#', '#...#', '#####'],
  lit: ['#####', '#xxx#', '#xxx#', '#xxx#', '#####'],
  orb: ['.###.', '#xxx#', '#xxw#', '#xxx#', '.###.'],
  corner: ['#####', '#..##', '#...#', '#.#.#', '#####'],
  ghost: ['wwwww', 'w...w', 'w...w', 'w...w', 'wwwww'], // the falling piece
};
/** @type {Record<string, keyof FACES>} */
const FACE_OF = { I: 'frame', O: 'lit', T: 'orb', S: 'corner', Z: 'frame', L: 'corner', J: 'lit' };
/** One wall segment per block row: a bracket ticking inward at its foot. */
const WALL_L = ['#..', '#..', '#..', '#..', '###'];
const WALL_R = WALL_L.map((r) => [...r].reverse().join(''));
/**
 * The cat, an outline standing on the ledge on top of the right wall, its head a
 * little left of its body and its eyes to the left: watching the well.
 * '#' body, 'e' eye (white, 2 tall from its first row), 't' tail (flicks).
 */
const CAT = [
  '.#...#....',
  '.##.##....',
  '#.....#...',
  '#e..e.#...',
  '#.....#...',
  '.#####....',
  '..#...#...',
  '..#...#..t',
  '..#...#.t.',
  '..#.#.#t..',
  '..#.#.#...',
  '.##...##..',
];
const CAT_FEET = 4; // the column its feet are centred on
const LEDGE_W = WALL + 2 * P;
const LEDGE_X = IN_X + WELL_W - P;
const CAT_X = Math.round(LEDGE_X + LEDGE_W / 2 - (CAT_FEET + 0.5) * P);
const CAT_Y = WELL_TOP - P - CAT.length * P;

const CLS = /** @type {Record<string, string>} */ ({ '#': 'a', x: 'l', w: 'w' });

/** @param {string} tag @param {Record<string, string | number>} attrs */
function svgEl(tag, attrs) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}
/** Draw a sprite's pixels into `g` with its top-left at x, y. @param {Element} g @param {string[]} rows @param {number} x @param {number} y */
function sprite(g, rows, x, y) {
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    if (CLS[ch]) g.append(svgEl('rect', { x: x + c * P, y: y + r * P, width: P, height: P, class: CLS[ch] }));
  }));
}

/* ---------- build once ---------- */
const card = /** @type {HTMLElement} */ (document.querySelector('.card.history'));
const root = document.createElement('div');
root.className = 'game';
root.id = 'game';
root.hidden = true;
root.setAttribute('role', 'group');
root.innerHTML =
  '<div class="gm-stage">' +
  '<div class="gm-side">' +
  '<div class="gm-stat"><span class="gm-lbl">SESSION</span><span class="gm-num" data-n="session"></span></div>' +
  '<div class="gm-stat"><span class="gm-lbl">TODAY</span><span class="gm-num" data-n="today"></span></div>' +
  '<div class="gm-stat"><span class="gm-lbl">BLOCKS</span><span class="gm-num" data-n="blocks"></span></div>' +
  '</div>' +
  '<span class="gm-lbl gm-next">NEXT</span>' +
  '<div class="gm-time">' +
  '<button class="ft-arrow" data-act="less" aria-label="One minute less" title="−1 min (←)">‹</button>' +
  '<div class="gm-clock" role="timer"></div>' +
  '<button class="ft-arrow" data-act="more" aria-label="One minute more" title="+1 min (→)">›</button>' +
  '</div>' +
  '<div class="gm-ctrl">' +
  '<button class="gm-btn" data-act="primary"></button>' +
  '<button class="gm-btn stop" data-act="stop" aria-label="Stop focus session" title="Stop"></button>' +
  '</div></div>';
card.append(root);

const stage = /** @type {HTMLElement} */ (root.querySelector('.gm-stage'));
const timeBox = /** @type {HTMLElement} */ (root.querySelector('.gm-time'));
const clock = /** @type {HTMLElement} */ (root.querySelector('.gm-clock'));
const ctrl = /** @type {HTMLElement} */ (root.querySelector('.gm-ctrl'));
const primary = /** @type {HTMLButtonElement} */ (root.querySelector('[data-act="primary"]'));
const stopBtn = /** @type {HTMLButtonElement} */ (root.querySelector('[data-act="stop"]'));
stopBtn.append(pixelIcon(ICONS.stop));
// The mini timer button in the top-right corner (the START unit, which has the other one, hides during the run).
const mini = miniButton('gm-mini');
root.append(mini);
const icons = { play: pixelIcon(ICONS.play), pause: pixelIcon(ICONS.pause), check: pixelIcon(ICONS.check) };

// Where the controls sit: over the well (CSS can't see the geometry constants).
Object.assign(ctrl.style, { left: `${IN_X}px`, top: `${WELL_TOP}px`, width: `${WELL_W}px`, height: `${ROWS * CELL}px` });
Object.assign(timeBox.style, { left: `${IN_X + WELL_W / 2}px` });
/** @type {HTMLElement} */ (root.querySelector('.gm-next')).style.left = `${NEXT_X}px`;

const clockSvg = pixelSvg('gm-digits');
clock.append(clockSvg);
/** @type {Record<string, SVGSVGElement>} */
const nums = {};
root.querySelectorAll('[data-n]').forEach((n) => {
  const s = pixelSvg('gm-n');
  n.append(s);
  nums[/** @type {HTMLElement} */ (n).dataset.n || ''] = s;
});

const svg = svgEl('svg', { class: 'gm-svg', viewBox: `0 0 ${PW} ${PH}`, width: PW, height: PH, 'shape-rendering': 'crispEdges', 'aria-hidden': 'true' });
const frame = svgEl('g', { class: 'gm-frame' });
for (let r = 0; r < ROWS; r++) {
  sprite(frame, WALL_L, WELL_X, WELL_TOP + r * CELL);
  sprite(frame, WALL_R, IN_X + WELL_W, WELL_TOP + r * CELL);
}
// floor: one dash per block, wall to wall
frame.append(svgEl('rect', { x: WELL_X, y: FLOOR_Y, width: WALL, height: P, class: 'a' }));
for (let c = 0; c < COLS; c++) frame.append(svgEl('rect', { x: IN_X + c * CELL, y: FLOOR_Y, width: CELL - P, height: P, class: 'a' }));
frame.append(svgEl('rect', { x: IN_X + WELL_W, y: FLOOR_Y, width: WALL, height: P, class: 'a' }));
frame.append(svgEl('rect', { x: LEDGE_X, y: WELL_TOP - P, width: LEDGE_W, height: P, class: 'a' })); // the cat's ledge

const blocks = svgEl('g', { class: 'gm-blocks' });
const landedG = svgEl('g', { class: 'gm-landed' });
const fallG = svgEl('g', { class: 'gm-fall' });
blocks.append(landedG, fallG);
const nextG = svgEl('g', { class: 'gm-nextp' });

const cat = svgEl('g', { class: 'gm-cat' });
sprite(cat, CAT.map((r) => r.replace(/[et]/g, '.')), CAT_X, CAT_Y);
const tail = svgEl('g', { class: 'gm-tail' });
sprite(tail, CAT.map((r) => r.replace(/[^t]/g, '.').replace(/t/g, '#')), CAT_X, CAT_Y);
const eyes = svgEl('g', { class: 'gm-eyes' });
CAT.forEach((row, r) => [...row].forEach((ch, c) => {
  if (ch === 'e' && CAT[r - 1]?.[c] !== 'e') eyes.append(svgEl('rect', { x: CAT_X + c * P, y: CAT_Y + r * P, width: P, height: 2 * P, class: 'w' }));
}));
cat.append(tail, eyes);

svg.append(frame, blocks, nextG, cat);
stage.prepend(svg);

/* ---------- drawing ---------- */
let shown = false;
let lastLanded = -1;
let lastFall = '';
let lastNext = -2;
let lastIcon = '';
/** @type {DOMRect | null} */
let lastWellRect = null;

/** One piece's block faces into a new group. @param {number} i @param {number} [dx] @param {number} [dy] */
function pieceGroup(i, dx = IN_X, dy = WELL_TOP) {
  const g = svgEl('g', {});
  const face = FACES[FACE_OF[PIECES[i].kind]];
  for (const [r, c] of PIECES[i].cells) sprite(g, face, dx + c * CELL, dy + r * CELL);
  return g;
}

/** @param {number} f */
function drawBlocks(f) {
  const landed = landedCount(f);
  if (landed !== lastLanded) {
    if (landed === lastLanded + 1 && lastLanded >= 0) {
      const g = pieceGroup(landed - 1);
      landedG.append(g);
      retrigger(g, 'land'); // the piece that just landed flashes, like a block on +1
    } else {
      landedG.replaceChildren(...Array.from({ length: landed }, (_, i) => pieceGroup(i)));
    }
    lastLanded = landed;
  }
  const falling = fallingPiece(f);
  const fallKey = falling ? JSON.stringify(falling.cells) : '';
  if (fallKey !== lastFall) {
    lastFall = fallKey;
    fallG.replaceChildren();
    if (falling) for (const [r, c] of falling.cells) sprite(fallG, FACES.ghost, IN_X + c * CELL, WELL_TOP + r * CELL);
  }
  // NEXT: the piece after the falling one, drawn from its own top-left corner
  const next = falling && falling.index + 1 < PIECE_COUNT ? falling.index + 1 : -1;
  if (next !== lastNext) {
    lastNext = next;
    nextG.replaceChildren();
    if (next >= 0) {
      const cells = PIECES[next].cells;
      const r0 = Math.min(...cells.map((c) => c[0]));
      const c0 = Math.min(...cells.map((c) => c[1]));
      nextG.append(pieceGroup(next, NEXT_X - c0 * CELL, NEXT_Y - r0 * CELL));
    }
  }
  // The cat watches the piece: eyes left while it's on the left two thirds, else ahead.
  const right = falling ? Math.min(...falling.cells.map((c) => c[1])) >= COLS * 0.6 : true;
  eyes.setAttribute('transform', right ? `translate(${P} 0)` : '');
  return landed;
}

/** @param {'play' | 'pause' | 'check'} which @param {string} text */
function setPrimary(which, text) {
  if (lastIcon !== which) {
    lastIcon = which;
    primary.replaceChildren(icons[which]);
  }
  primary.setAttribute('aria-label', text);
  primary.title = `${text} (F)`;
}

/** Redraw the well for the active tracker's session (hidden without one). Cheap: called every tick. */
export function renderGame() {
  const { state, today } = store;
  const t = activeTracker(state);
  const tm = state.timer;
  const show = !!tm && tm.trackerId === t.id && t.focus.enabled;
  if (show !== shown) {
    shown = show;
    root.hidden = !show;
    card.classList.toggle('playing', show);
    retrigger(show ? stage : card, show ? 'in' : 'back');
    if (show) lastLanded = -1;
  }
  if (show) syncMiniButton(mini);
  if (!show || !tm) {
    document.documentElement.classList.remove('focusing');
    return;
  }
  const now = Date.now();
  const done = isDone(tm);
  const paused = !done && isPaused(tm);
  const f = done ? 1 : fraction(tm, now);
  const landed = drawBlocks(f);
  const text = formatClock(done ? 0 : remainingSec(tm, now));
  drawPixels(clockSvg, text, SMALL, CLOCK_PX);
  clock.setAttribute('aria-label', text);
  clock.title = done ? 'DONE' : paused ? 'PAUSED' : 'FOCUS';

  const saved = daySessions(t, today).sessions.filter((s) => !s.timeOnly).length;
  drawPixels(nums.session, String(saved + 1), SMALL, SIDE_PX);
  drawPixels(nums.today, formatDuration(focusSecOn(t, today) + (t.focus.logTime ? elapsedSec(tm, now) : 0)), SMALL, SIDE_PX);
  drawPixels(nums.blocks, `${landed}/${PIECE_COUNT}`, SMALL, SIDE_PX);

  for (const [cls, on] of /** @type {const} */ ([['running', !paused && !done], ['paused', paused], ['done', done]])) root.classList.toggle(cls, on);
  document.documentElement.classList.toggle('focusing', !paused && !done); // dims the rest of the app (style.css)
  if (done) setPrimary('check', 'Save or discard the session');
  else if (paused) setPrimary('play', 'Resume');
  else setPrimary('pause', 'Pause');
  stopBtn.hidden = done;
  root.setAttribute('aria-label', done ? 'Focus session done, waiting to be saved' : paused ? `Focus paused, ${text} left` : `Focus, ${text} left`);
  lastWellRect = ctrl.getBoundingClientRect();
}

/** Started / resumed: a little pop of the well. */
export const kickGame = () => retrigger(stage, 'kick');
/** ‹ › refused (already at the limit): shake the time. */
export const shakeGameTime = () => retrigger(timeBox, 'shake');
/** The time on top (the END SESSION popover opens centred under it). */
export const gameTimeRect = () => timeBox.getBoundingClientRect();
/** Centre of the well on screen, for confetti; remembered, so it still works right after the session ends. */
export function gameCenter() {
  const r = lastWellRect || ctrl.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

export const gameRoot = root;
