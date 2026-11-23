// The focus timer on the card: a pixel hourglass (dots like an LED display)
// whose sand shows exactly how far the session is, an LCD readout under it, and
// controls that appear on hover: ▶ when idle, ❚❚ / ■ while running, ▶ / ■ while
// paused (plus ‹ › to change the time left). Read-only: it draws store.state;
// clicks are wired in main.js through the `data-act` attributes.
import { activeTracker } from '../model.js';
import { CENTER, COLS, GRID, NECK_ROW, ROWS, fallRows, sandCells } from '../sand.js';
import { store } from '../store.js';
import { formatClock, fraction, isPaused, remainingSec } from '../timer.js';
import { $, retrigger } from './dom.js';

const SVG = 'http://www.w3.org/2000/svg';
const DOT = 0.76; // dot size within its cell (the rest is the gap)

/** 3×5 dot-matrix digits. */
const FONT = {
  0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '001', '001', '001'],
  8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'],
  ':': ['0', '1', '0', '1', '0'],
};
/** 5×5 icons, drawn with the same dots. */
const ICONS = {
  play: ['01000', '01100', '01110', '01100', '01000'],
  pause: ['11011', '11011', '11011', '11011', '11011'],
  stop: ['00000', '01110', '01110', '01110', '00000'],
};

/** @param {string} tag @param {Record<string, string | number>} attrs */
function svgEl(tag, attrs) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}
const dot = (r, c, cls) => svgEl('rect', { x: c + (1 - DOT) / 2, y: r + (1 - DOT) / 2, width: DOT, height: DOT, class: cls });

/** An SVG of dots from rows of '0'/'1' (or any other char = lit). @param {string[]} rows @param {string} cls */
function dotIcon(rows, cls) {
  const s = svgEl('svg', { viewBox: `0 0 ${rows[0].length} ${rows.length}`, class: cls, 'aria-hidden': 'true' });
  rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== '0') s.append(dot(r, c, 'on')); }));
  return s;
}

/* ---------- build once ---------- */
const root = $('focus');
root.innerHTML =
  '<div class="hg-wrap">' +
  '<div class="hg-ctrl">' +
  '<button class="hg-btn" data-act="primary"></button>' +
  '<button class="hg-btn stop" data-act="stop" aria-label="Stop focus session" title="Stop"></button>' +
  '</div></div>' +
  '<div class="lcd-row">' +
  '<button class="lcd-arrow" data-act="less" aria-label="One minute less" title="−1 min (←)">‹</button>' +
  '<span class="lcd-wrap"></span>' +
  '<button class="lcd-arrow" data-act="more" aria-label="One minute more" title="+1 min (→)">›</button>' +
  '</div>';
const wrap = /** @type {HTMLElement} */ (root.querySelector('.hg-wrap'));
const primary = /** @type {HTMLButtonElement} */ (root.querySelector('[data-act="primary"]'));
const stopBtn = /** @type {HTMLButtonElement} */ (root.querySelector('[data-act="stop"]'));
const lcdWrap = /** @type {HTMLElement} */ (root.querySelector('.lcd-wrap'));
stopBtn.append(dotIcon(ICONS.stop, 'icon'));
const icons = { play: dotIcon(ICONS.play, 'icon'), pause: dotIcon(ICONS.pause, 'icon') };

const glass = svgEl('svg', { viewBox: `0 0 ${COLS} ${ROWS}`, class: 'hg', 'aria-hidden': 'true' });
/** @type {Map<string, SVGRectElement>} sand dots by "row,col" */
const sand = new Map();
GRID.forEach((row, r) => [...row].forEach((ch, c) => {
  if (ch === '#') glass.append(dot(r, c, 'fr'));
  else if (ch === '|') glass.append(dot(r, c, 'nk'));
  else if (ch === 't' || ch === 'b') {
    const d = /** @type {SVGRectElement} */ (dot(r, c, 's'));
    sand.set(`${r},${c}`, d);
    glass.append(d);
  }
}));
const grain = dot(NECK_ROW, CENTER, 'grain');
glass.append(grain);
wrap.prepend(glass);

const lcd = svgEl('svg', { class: 'lcd', 'aria-hidden': 'true' });
lcdWrap.append(lcd);

/* ---------- drawing ---------- */
let lastText = '';
let lastMoved = -1;
let lastIcon = '';

/** Draw "24:37" as dots; unlit dots of each digit show faintly, like an LCD. @param {string} text */
function drawLcd(text) {
  if (text === lastText) return;
  lastText = text;
  lcd.replaceChildren();
  let x = 0;
  for (const ch of text) {
    const g = FONT[ch];
    if (!g) continue;
    g.forEach((row, r) => [...row].forEach((bit, c) => lcd.append(dot(r, x + c, bit === '1' ? 'on' : 'off'))));
    x += g[0].length + 1;
  }
  lcd.setAttribute('viewBox', `0 0 ${Math.max(1, x - 1)} 5`);
  lcd.style.width = `${(x - 1) * 2.4}px`;
}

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

/** @param {'play' | 'pause'} which @param {string} label */
function setPrimary(which, label) {
  if (lastIcon !== which) {
    lastIcon = which;
    primary.replaceChildren(icons[which]);
  }
  primary.setAttribute('aria-label', label);
  primary.title = `${label} (F)`;
}

/**
 * What the hourglass shows for the active tracker right now.
 * @returns {{ show: boolean, mode: 'idle' | 'running' | 'paused' | 'busy', f: number, text: string }}
 */
function view(nowMs = Date.now()) {
  const { state } = store;
  const t = activeTracker(state);
  if (!t.focus.enabled) return { show: false, mode: 'idle', f: 0, text: '' };
  const timer = state.timer;
  if (timer && timer.trackerId === t.id) {
    return { show: true, mode: isPaused(timer) ? 'paused' : 'running', f: fraction(timer, nowMs), text: formatClock(remainingSec(timer, nowMs)) };
  }
  return { show: true, mode: timer ? 'busy' : 'idle', f: 0, text: formatClock(t.focus.minutes * 60) };
}

/** Redraw the hourglass + readout. Cheap: called every tick while a timer runs. */
export function renderFocus() {
  const v = view();
  root.hidden = !v.show;
  if (!v.show) return;
  for (const m of ['idle', 'running', 'paused', 'busy']) root.classList.toggle(m, v.mode === m);
  drawSand(v.f);
  drawLcd(v.text);
  if (v.mode === 'running') setPrimary('pause', 'Pause');
  else if (v.mode === 'paused') setPrimary('play', 'Resume');
  else setPrimary('play', v.mode === 'busy' ? 'Go to the running session' : 'Start focus');
  stopBtn.hidden = v.mode === 'idle' || v.mode === 'busy';
  root.setAttribute('aria-label', v.mode === 'running' ? `Focus, ${v.text} left` : v.mode === 'paused' ? `Focus paused, ${v.text} left` : `Focus timer, ${v.text}`);
}

/** Session finished: the glass turns over (CSS starts it upside down, so the full bottom becomes the full top). */
export function flipHourglass() {
  lastMoved = -1;
  renderFocus();
  retrigger(wrap, 'flip');
  setTimeout(() => wrap.classList.remove('flip'), 900);
}

/** ◀ ▶ refused (already at the limit): shake the readout. */
export const shakeLcd = () => retrigger(lcdWrap, 'shake');
/** Started / resumed: a little kick. */
export const kickHourglass = () => retrigger(wrap, 'kick');

/** Centre of the hourglass on screen, for confetti. */
export function hourglassCenter() {
  const r = wrap.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

export const focusRoot = root;
