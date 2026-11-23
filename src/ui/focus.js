// The focus timer on the card: a pixel hourglass (solid square pixels, like the
// blocks and heatmap) whose sand shows exactly how far the session is, with the
// time beside it. Controls appear on hover: ▶ when idle, ❚❚ / ■ while running,
// ▶ / ■ while paused (and ‹ › beside PAUSED to change the time left), and a tick
// when time is up (DONE) to open the SAVE +1 / DISCARD popup again.
// Read-only: it draws store.state; clicks are wired in main.js via `data-act`.
import { activeTracker } from '../model.js';
import { CENTER, COLS, GRID, NECK_ROW, ROWS, fallRows, sandCells } from '../sand.js';
import { store } from '../store.js';
import { formatClock, fraction, isDone, isPaused, remainingSec } from '../timer.js';
import { $, retrigger } from './dom.js';

const SVG = 'http://www.w3.org/2000/svg';

/** 3×5 pixel digits for the time, drawn with the same square pixels as the glass. */
const FONT = {
  0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '001', '001', '001'],
  8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'],
  ':': ['0', '1', '0', '1', '0'],
};
const CLOCK_PX = 4; // one pixel of a digit, in screen px

/** 5×5 pixel icons for the hover buttons. */
const ICONS = {
  play: ['01000', '01100', '01110', '01100', '01000'],
  pause: ['11011', '11011', '11011', '11011', '11011'],
  stop: ['11111', '11111', '11111', '11111', '11111'],
  check: ['00000', '00001', '00010', '10100', '01000'],
};

/** @param {string} tag @param {Record<string, string | number>} attrs */
function svgEl(tag, attrs) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}
/** One square pixel. @param {number} r @param {number} c @param {string} cls */
const px = (r, c, cls) => svgEl('rect', { x: c, y: r, width: 1, height: 1, class: cls });

/** @param {string[]} rows */
function pixelIcon(rows) {
  const s = svgEl('svg', { viewBox: `0 0 ${rows[0].length} ${rows.length}`, class: 'icon', 'shape-rendering': 'crispEdges', 'aria-hidden': 'true' });
  rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === '1') s.append(px(r, c, 'on')); }));
  return s;
}

/* ---------- build once ---------- */
const root = $('focus');
root.innerHTML =
  '<div class="ft">' +
  '<div class="ft-clock" role="timer"></div>' +
  '<div class="ft-row">' +
  '<button class="ft-arrow" data-act="less" aria-label="One minute less" title="−1 min (←)">‹</button>' +
  '<span class="ft-label"></span>' +
  '<button class="ft-arrow" data-act="more" aria-label="One minute more" title="+1 min (→)">›</button>' +
  '</div></div>' +
  '<div class="hg-wrap">' +
  '<div class="hg-ctrl">' +
  '<button class="hg-btn" data-act="primary"></button>' +
  '<button class="hg-btn stop" data-act="stop" aria-label="Stop focus session" title="Stop"></button>' +
  '</div></div>';
const timeCol = /** @type {HTMLElement} */ (root.querySelector('.ft'));
const clock = /** @type {HTMLElement} */ (root.querySelector('.ft-clock'));
const label = /** @type {HTMLElement} */ (root.querySelector('.ft-label'));
const wrap = /** @type {HTMLElement} */ (root.querySelector('.hg-wrap'));
const primary = /** @type {HTMLButtonElement} */ (root.querySelector('[data-act="primary"]'));
const stopBtn = /** @type {HTMLButtonElement} */ (root.querySelector('[data-act="stop"]'));
stopBtn.append(pixelIcon(ICONS.stop));
const icons = { play: pixelIcon(ICONS.play), pause: pixelIcon(ICONS.pause), check: pixelIcon(ICONS.check) };

// Two layers: the glass (white frame, dark empty chambers) and the sand on top,
// which glows in the tracker's colour. Lit grains are shown, unlit ones hidden.
const glass = svgEl('svg', { viewBox: `0 0 ${COLS} ${ROWS}`, class: 'hg', 'shape-rendering': 'crispEdges', 'aria-hidden': 'true' });
const base = svgEl('g', { class: 'hg-base' });
const sandLayer = svgEl('g', { class: 'hg-sand' });
/** @type {Map<string, SVGRectElement>} sand pixels by "row,col" */
const sand = new Map();
GRID.forEach((row, r) => [...row].forEach((ch, c) => {
  if (ch === '#') base.append(px(r, c, 'fr'));
  else if (ch === '|' || ch === 't' || ch === 'b') base.append(px(r, c, 'em'));
  if (ch === 't' || ch === 'b') {
    const d = /** @type {SVGRectElement} */ (px(r, c, 's'));
    sand.set(`${r},${c}`, d);
    sandLayer.append(d);
  }
}));
const grain = px(NECK_ROW, CENTER, 'grain');
sandLayer.append(grain);
glass.append(base, sandLayer);
wrap.prepend(glass);

const clockSvg = svgEl('svg', { class: 'ft-digits', 'shape-rendering': 'crispEdges', 'aria-hidden': 'true' });
clock.append(clockSvg);

/* ---------- drawing ---------- */
let lastMoved = -1;
let lastText = '';

/** "24:37" in pixel digits; the unlit pixels of each digit show faintly, like the empty glass. @param {string} text */
function drawClock(text) {
  if (text === lastText) return;
  lastText = text;
  clockSvg.replaceChildren();
  let x = 0;
  for (const ch of text) {
    const g = FONT[ch];
    if (!g) continue;
    g.forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit === '1') clockSvg.append(px(r, x + c, 'on'));
      else if (ch !== ':') clockSvg.append(px(r, x + c, 'off'));
    }));
    x += g[0].length + 1;
  }
  const w = Math.max(1, x - 1);
  clockSvg.setAttribute('viewBox', `0 0 ${w} 5`);
  clockSvg.style.width = `${w * CLOCK_PX}px`;
  clockSvg.style.height = `${5 * CLOCK_PX}px`;
  clock.setAttribute('aria-label', text);
}
let lastIcon = '';
let prevBottom = new Set();

/** Light the sand for this fraction of the session (0 = all on top). @param {number} f */
function drawSand(f) {
  const { moved, top, bottom } = sandCells(f);
  if (moved === lastMoved) return;
  const oneFell = lastMoved >= 0 && moved === lastMoved + 1;
  lastMoved = moved;
  for (const [k, d] of sand) d.classList.toggle('on', top.has(k) || bottom.has(k));
  const fall = fallRows(moved);
  grain.style.setProperty('--steps', String(fall + 1));
  grain.classList.toggle('none', top.size === 0 || fall === 0);
  // The grain that just landed flashes white, like a block on +1.
  if (oneFell) {
    for (const k of bottom) {
      const d = sand.get(k);
      if (prevBottom.has(k) || !d) continue;
      d.classList.remove('land');
      requestAnimationFrame(() => d.classList.add('land'));
    }
  }
  prevBottom = bottom;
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

/**
 * What the hourglass shows for the active tracker right now.
 * @returns {{ show: boolean, mode: 'idle' | 'running' | 'paused' | 'done' | 'busy', f: number, text: string }}
 */
function view(nowMs = Date.now()) {
  const { state } = store;
  const t = activeTracker(state);
  if (!t.focus.enabled) return { show: false, mode: 'idle', f: 0, text: '' };
  const timer = state.timer;
  if (timer && timer.trackerId === t.id) {
    if (isDone(timer)) return { show: true, mode: 'done', f: 1, text: formatClock(0) };
    return { show: true, mode: isPaused(timer) ? 'paused' : 'running', f: fraction(timer, nowMs), text: formatClock(remainingSec(timer, nowMs)) };
  }
  if (timer) return { show: true, mode: 'busy', f: 0, text: formatClock(remainingSec(timer, nowMs)) };
  return { show: true, mode: 'idle', f: 0, text: formatClock(t.focus.minutes * 60) };
}

const LABELS = { idle: 'FOCUS', running: 'FOCUS', paused: 'PAUSED', done: 'DONE', busy: 'OTHER TAB' };

/** Redraw the hourglass + time. Cheap: called every tick while a timer runs. */
export function renderFocus() {
  const v = view();
  root.hidden = !v.show;
  if (!v.show) return;
  for (const m of ['idle', 'running', 'paused', 'done', 'busy']) root.classList.toggle(m, v.mode === m);
  drawSand(v.mode === 'busy' ? 0 : v.f);
  drawClock(v.text);
  label.textContent = LABELS[v.mode];
  if (v.mode === 'running') setPrimary('pause', 'Pause');
  else if (v.mode === 'paused') setPrimary('play', 'Resume');
  else if (v.mode === 'done') setPrimary('check', 'Save or discard the session');
  else setPrimary('play', v.mode === 'busy' ? 'Go to the running session' : 'Start focus');
  stopBtn.hidden = v.mode !== 'running' && v.mode !== 'paused';
  root.setAttribute('aria-label', v.mode === 'running' ? `Focus, ${v.text} left` : v.mode === 'paused' ? `Focus paused, ${v.text} left`
    : v.mode === 'done' ? "Focus session done, waiting to be saved" : `Focus timer, ${v.text}`);
}

/** Session finished: the glass turns over (CSS starts it upside down, so the full bottom becomes the full top). */
export function flipHourglass() {
  lastMoved = -1;
  renderFocus();
  retrigger(wrap, 'flip');
  setTimeout(() => wrap.classList.remove('flip'), 900);
}

/** ‹ › refused (already at the limit): shake the time. */
export const shakeTime = () => retrigger(timeCol, 'shake');
/** Started / resumed: a little pop, in place. */
export const kickHourglass = () => retrigger(wrap, 'kick');

/** Centre of the hourglass on screen, for confetti. */
export function hourglassCenter() {
  const r = wrap.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** The hourglass box on screen (the END SESSION popover sits under it). */
export const hourglassRect = () => root.getBoundingClientRect();

export const focusRoot = root;
