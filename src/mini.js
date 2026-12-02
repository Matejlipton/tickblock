// @ts-check
// Entry point of the mini timer window (mini.html). It keeps no state of its own: the
// main page sends what to show (`mini-view`, see miniview.js) and runs its buttons
// (`mini-action`). Between updates it ticks the clock itself from `endsAt`, once a
// second and only while a session runs. Opened in a normal browser it shows a demo.
import { miniPage } from './api.js';
import { miniDisplay, miniNextTickMs, stepOpacity } from './miniview.js';
import { SMALL, THIN, fitPixel, layout } from './pixelfont.js';
import { ICONS, drawPixels, drawWord, pixelIcon, pixelSvg } from './ui/pixels.js';
import { hexOf } from './ui/theme.js';

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const root = $('mini');
const nameEl = $('name');
const btns = $('btns');
const mainBtn = /** @type {HTMLButtonElement} */ ($('mainBtn'));
const subBtn = /** @type {HTMLButtonElement} */ ($('subBtn'));
const timeBox = $('time');
const ring = $('ring');
const fill = $('fill');
const vfill = $('vfill');
const closeBtn = $('closeBtn');
const confirmBox = $('confirm');
closeBtn.append(pixelIcon(ICONS.close));
const timeSvg = pixelSvg('clock');
/** Pixel size of the time (THIN digits): 2⅔ px = 4 screen pixels at 150%, shrinking in ⅔ steps
    only when a long run ("105:00") wouldn't fit. */
const TIME_PX = { max: 8 / 3, min: 2, step: 2 / 3 };

/** `word` = a label in pixel letters instead of an icon. @type {Record<import('./miniview.js').MiniButton, { icon?: string[], word?: string, title: string }>} */
const BUTTONS = {
  start: { icon: ICONS.play, title: 'Start a focus run' },
  pause: { icon: ICONS.pause, title: 'Pause' },
  resume: { icon: ICONS.play, title: 'Resume' },
  stop: { icon: ICONS.stop, title: 'End session (opens SAVE / DISCARD in the main window)' },
  save: { word: '+1', title: 'Save +1' },
  discard: { icon: ICONS.close, title: 'Discard the session' },
};
/** These bring the main window up: asked of Rust straight from here, so it works even while the main page sleeps (minimized). */
const SHOWS_MAIN = new Set(['stop', 'show']);

/** @type {import('./miniview.js').MiniView | null} */
let view = null;
let shown = { main: '', sub: '', color: '', label: '' };
let tickTimer = 0;

/** Show `act` on a button (or hide it), redrawn only when it changes. @param {HTMLButtonElement} el @param {import('./miniview.js').MiniButton | null} act */
function setButton(el, act) {
  el.hidden = !act;
  if (!act || el.dataset.act === act) return;
  const spec = BUTTONS[act];
  el.dataset.act = act;
  el.title = spec.title;
  el.setAttribute('aria-label', spec.title);
  if (spec.word) {
    const w = document.createElement('span');
    drawWord(w, spec.word, SMALL, 2);
    el.replaceChildren(w);
  } else if (spec.icon) el.replaceChildren(pixelIcon(spec.icon));
}

function draw() {
  if (!view) return;
  const now = Date.now();
  const d = miniDisplay(view, now);
  root.dataset.state = d.state;
  if (d.state !== 'done' && !confirmBox.hidden) closeConfirm();
  if (view.color !== shown.color) {
    shown.color = view.color;
    document.documentElement.style.setProperty('--accent', hexOf(view.color));
  }
  const label = d.state === 'done' ? "Time's up" : view.name;
  if (label !== shown.label) {
    shown.label = label;
    nameEl.textContent = label;
    root.title = view.name;
  }
  setButton(mainBtn, d.main);
  setButton(subBtn, d.sub);
  if (d.clock) {
    if (timeBox.firstChild !== timeSvg) timeBox.replaceChildren(timeSvg);
    const avail = timeBox.clientWidth; // what's left beside the buttons
    drawPixels(timeSvg, d.clock, THIN, fitPixel(layout(d.clock, THIN).cols, avail, TIME_PX.max, TIME_PX.min, TIME_PX.step));
  } else if (!timeBox.querySelector('.txt-off')) {
    const txt = document.createElement('span');
    txt.className = 'txt-off';
    txt.textContent = 'NO TIMER';
    timeBox.replaceChildren(txt);
  }
  const pct = (d.fraction * 100).toFixed(2);
  ring.setAttribute('stroke-dasharray', `${pct} 100`);
  fill.style.width = `${pct}%`;
  vfill.style.height = `${pct}%`;
  schedule(now);
}

/** Wake when the clock's second changes (running only). @param {number} now */
function schedule(now) {
  clearTimeout(tickTimer);
  const ms = view ? miniNextTickMs(view, now) : null;
  if (ms !== null) tickTimer = window.setTimeout(draw, ms);
}

/** @param {import('./miniview.js').MiniView} v */
function show(v) {
  view = v;
  draw();
}

// Buttons: a quick press animation, then the main page does the work.
btns.addEventListener('click', (e) => {
  const b = e.target instanceof Element ? e.target.closest('button') : null;
  if (!(b instanceof HTMLButtonElement) || !b.dataset.act) return;
  pressFx(b);
  if (e.detail > 0) b.blur();
  const act = /** @type {import('./miniview.js').MiniButton} */ (b.dataset.act);
  if (act === 'discard') { openConfirm(); return; } // asks first: KEEP / DISCARD
  if (SHOWS_MAIN.has(act)) showMain();
  miniPage.send(act);
});

// Time's up + ✕: DISCARD SESSION? over the whole bar. KEEP, Esc, the mouse away for a few
// seconds, or the session being answered elsewhere (the view leaves "done") all go back.
const keepBtn = /** @type {HTMLButtonElement} */ ($('keepBtn'));
const dropBtn = /** @type {HTMLButtonElement} */ ($('dropBtn'));
drawWord(keepBtn.appendChild(document.createElement('span')), 'KEEP', SMALL, 2);
drawWord(dropBtn.appendChild(document.createElement('span')), 'DISCARD', SMALL, 2);
/** How long the question waits with the mouse elsewhere. */
const CONFIRM_AWAY_MS = 3000;
let awayTimer = 0;
function openConfirm() {
  confirmBox.hidden = false;
  if (!root.matches(':hover')) armAway();
}
function closeConfirm() {
  clearTimeout(awayTimer);
  confirmBox.hidden = true;
}
function armAway() {
  clearTimeout(awayTimer);
  awayTimer = window.setTimeout(closeConfirm, CONFIRM_AWAY_MS);
}
/** @param {HTMLButtonElement} b */
function pressFx(b) {
  b.classList.remove('press');
  void b.offsetWidth;
  b.classList.add('press');
  setTimeout(() => b.classList.remove('press'), 140);
}
keepBtn.addEventListener('click', () => { pressFx(keepBtn); closeConfirm(); });
dropBtn.addEventListener('click', () => {
  pressFx(dropBtn);
  closeConfirm();
  miniPage.send('discard');
});
root.addEventListener('mouseleave', () => { if (!confirmBox.hidden) armAway(); });
root.addEventListener('mouseenter', () => clearTimeout(awayTimer));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !confirmBox.hidden) closeConfirm(); });

// × closes the mini timer (the main page closes the window and updates its button on the card).
closeBtn.addEventListener('click', () => {
  closeBtn.classList.add('press');
  miniPage.send('close');
});

// Wheel over it: resting opacity (it's solid while hovered, mini.css). A short % readout
// shows the level; saved in mini.json shortly after the wheel stops.
const pctEl = $('pct');
let opacity = 100;
let pctTimer = 0;
let saveTimer = 0;
/** @param {number} pct */
function applyOpacity(pct) {
  opacity = pct;
  root.style.setProperty('--rest-opacity', String(pct / 100));
}
root.addEventListener('wheel', (e) => {
  e.preventDefault();
  const next = stepOpacity(opacity, e.deltaY);
  pctEl.textContent = `OPACITY ${next}%`;
  pctEl.classList.add('show');
  clearTimeout(pctTimer);
  pctTimer = window.setTimeout(() => pctEl.classList.remove('show'), 900);
  if (next === opacity) return;
  applyOpacity(next);
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    miniPage.setOpacity(opacity).catch((err) => console.error('mini opacity', err));
  }, 400);
}, { passive: false });
// Mouse leaves: drop the readout at once, so the bar fades back to its resting level clean.
root.addEventListener('mouseleave', () => {
  clearTimeout(pctTimer);
  pctEl.classList.add('gone');
  pctEl.classList.remove('show');
});
root.addEventListener('mouseenter', () => pctEl.classList.remove('gone'));
miniPage.getOpacity().then((p) => applyOpacity(stepOpacity(p, 0))).catch((err) => console.error('mini opacity', err));

// Drag by anything but a button; a double-click brings the main window back.
root.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.detail > 1) return;
  if (e.target instanceof Element && e.target.closest('button')) return;
  miniPage.drag();
});
root.addEventListener('dblclick', (e) => {
  if (e.target instanceof Element && e.target.closest('button')) return;
  showMain();
  miniPage.send('show');
});

/** Bring the main window to the front (this window was just clicked, so Windows lets it). */
function showMain() {
  miniPage.showMain().catch((err) => console.error('mini show main', err));
}
// Edge docking (mini.rs): dropped at the top / left / right edge of the screen it slides
// under it, leaving only the bar. The cursor on that strip slides it out; Rust slides it
// back once the cursor has been away a moment.
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
/** @param {import('./api.js').MiniDock} d */
function setDock(d) {
  if (d.edge) root.dataset.dock = d.edge;
  else delete root.dataset.dock;
  root.dataset.hidden = String(Boolean(d.edge && d.hidden));
  if (d.edge && d.hidden) closeConfirm();
}
root.addEventListener('mouseenter', () => {
  if (root.dataset.hidden === 'true') miniPage.slide(true, reduceMotion.matches).catch((err) => console.error('mini slide', err));
});
miniPage.onDock(setDock).then(() => miniPage.getDock()).then(setDock).catch((err) => console.error('mini dock', err));

// After the PC wakes up the page may have missed ticks: redraw at once.
document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });

// Ask for the view only once listening, or the answer could arrive before the listener.
miniPage.onView(show).then(() => miniPage.hello()).catch((e) => console.error('mini timer events', e));

if (miniPage.isPreview) {
  // Browser preview: a running demo session; try others from the console with __miniShow({...}).
  /** @type {any} */ (window).__miniShow = show;
  /** @type {any} */ (window).__miniDock = (/** @type {'top' | 'left' | 'right' | null} */ edge, hidden = true) => setDock({ edge, hidden });
  show({ kind: 'running', name: 'Studies', color: 'cyan', endsAt: Date.now() + 1477_000, remainingSec: 0, scaleSec: 1500, idleSec: 0 });
}
