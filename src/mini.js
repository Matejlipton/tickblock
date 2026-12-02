// @ts-check
// Entry point of the mini timer window (mini.html). It keeps no state of its own: the
// main page sends what to show (`mini-view`, see miniview.js) and runs its buttons
// (`mini-action`). Between updates it ticks the clock itself from `endsAt`, once a
// second and only while a session runs. Opened in a normal browser it shows a demo.
import { miniPage } from './api.js';
import { miniDisplay, miniNextTickMs, stepOpacity } from './miniview.js';
import { SMALL } from './pixelfont.js';
import { ICONS, drawPixels, drawWord, pixelIcon, pixelSvg } from './ui/pixels.js';
import { hexOf } from './ui/theme.js';

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const root = $('mini');
const nameEl = $('name');
const stateIcon = $('stateIcon');
const btns = $('btns');
const timeBox = $('time');
const fill = $('fill');
const vfill = $('vfill');
const closeBtn = $('closeBtn');
closeBtn.append(pixelIcon(ICONS.close));
const timeSvg = pixelSvg('clock');
const TIME_PX = 4;

/** `word` = a label in pixel letters instead of an icon. @type {Record<import('./miniview.js').MiniButton, { icon?: string[], word?: string, label?: string, title: string }>} */
const BUTTONS = {
  start: { icon: ICONS.play, label: 'START', title: 'Start a focus run' },
  pause: { icon: ICONS.pause, title: 'Pause' },
  resume: { icon: ICONS.play, title: 'Resume' },
  stop: { icon: ICONS.stop, title: 'End session (opens SAVE / DISCARD in the main window)' },
  save: { word: '+1', title: 'Save +1' },
  discard: { icon: ICONS.close, title: 'Discard the session' },
};
/** These bring the main window up: asked of Rust straight from here, so it works even while the main page sleeps (minimized). */
const SHOWS_MAIN = new Set(['stop', 'show']);
const STATE_ICONS = { play: ICONS.play, pause: ICONS.pause, check: ICONS.check };

/** @type {import('./miniview.js').MiniView | null} */
let view = null;
let shown = { icon: '', buttons: '', color: '', name: '' };
let tickTimer = 0;

function draw() {
  if (!view) return;
  const now = Date.now();
  const d = miniDisplay(view, now);
  root.dataset.state = d.state;
  if (view.color !== shown.color) {
    shown.color = view.color;
    document.documentElement.style.setProperty('--accent', hexOf(view.color));
  }
  if (view.name !== shown.name) {
    shown.name = view.name;
    nameEl.textContent = view.name;
    root.title = view.name;
  }
  const icon = d.icon ?? '';
  if (icon !== shown.icon) {
    shown.icon = icon;
    stateIcon.replaceChildren(...(d.icon ? [pixelIcon(STATE_ICONS[d.icon])] : []));
  }
  const keys = d.buttons.join(',');
  if (keys !== shown.buttons) {
    shown.buttons = keys;
    btns.replaceChildren(...d.buttons.map((b) => {
      const spec = BUTTONS[b];
      const el = document.createElement('button');
      el.dataset.act = b;
      el.title = spec.title;
      el.setAttribute('aria-label', spec.title);
      if (spec.icon) el.append(pixelIcon(spec.icon));
      if (spec.word) {
        const w = document.createElement('span');
        drawWord(w, spec.word, SMALL, 2);
        el.append(w);
      }
      if (spec.label) el.append(spec.label);
      return el;
    }));
  }
  if (d.clock) {
    drawPixels(timeSvg, d.clock, SMALL, TIME_PX);
    if (timeBox.firstChild !== timeSvg) timeBox.replaceChildren(timeSvg);
  } else if (!timeBox.querySelector('.txt')) {
    const txt = document.createElement('span');
    txt.className = 'txt';
    txt.textContent = 'NO TIMER';
    timeBox.replaceChildren(txt);
  }
  fill.style.width = `${(d.fraction * 100).toFixed(2)}%`;
  vfill.style.height = fill.style.width;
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
  b.classList.remove('press');
  void b.offsetWidth;
  b.classList.add('press');
  setTimeout(() => b.classList.remove('press'), 140);
  if (e.detail > 0) b.blur();
  const act = /** @type {import('./miniview.js').MiniButton} */ (b.dataset.act);
  if (SHOWS_MAIN.has(act)) showMain();
  miniPage.send(act);
});

// × closes the mini timer (the main page closes the window and updates ≡ MINI).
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
