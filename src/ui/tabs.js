// Tab strip: one fixed-width tab per visible tracker, each a tiny progress meter
// (bottom line = today's %, striped once the goal is hit), plus a "+" tab.
// Hovering (or keyboard focus) widens a tab in place to its full name and
// today's count, pushing the tabs after it aside — all in CSS (style.css).
// Tab groups (groups.js): a `.grp` holds a group tab (`.gtab`: a mosaic of its members'
// colours in a progress ring, a ✓ once every goal is hit, + the name) and its members' tabs in `.mem`, which slides open / shut (CSS).
// Read-only: clicks are wired in main.js; renaming calls back with the new name.
import { GROUP_NAME_MAX, findGroup, groupProgress, stripItems } from '../groups.js';
import { activeTracker, tabProgress } from '../model.js';
import { store } from '../store.js';
import { formatClock, isDone, isPaused, remainingSec } from '../timer.js';
import { NAME_MAX, visibleTrackers } from '../trackers.js';
import { $, retrigger, setAttr, setStyle, setText } from './dom.js';
import { ICONS } from './pixels.js';
import { hexOf } from './theme.js';

const strip = $('tabs');
const addBtn = document.createElement('button');
addBtn.className = 'tab-add';
addBtn.title = 'New tracker (Ctrl+T)';
addBtn.setAttribute('aria-label', 'New tracker');
addBtn.textContent = '+';

/** @type {Map<string, HTMLButtonElement>} kept between renders so the progress line animates */
const tabs = new Map();
/** @type {Map<string, HTMLElement>} group id → its `.grp` (group tab + members) */
const groups = new Map();
/** @type {Map<string, boolean>} whether each group was done at the last render, to pop it the moment it gets there */
const groupDone = new Map();
let lastActive = '';

function makeGroup(gid) {
  const g = document.createElement('div');
  g.className = 'grp';
  g.dataset.group = gid;
  // The mosaic sits in a square ring that fills with the group's combined progress (look R1, like the mini timer's ring).
  // One canvas for both, drawn by drawGroupIcon.
  g.innerHTML = '<button class="gtab" aria-expanded="false"><canvas class="gicon" aria-hidden="true"></canvas>'
    + '<span class="tab-name"></span><span class="tab-time"></span></button><div class="mem"><div class="mem-in" role="group"></div></div>';
  const b = /** @type {HTMLElement} */ (g.firstElementChild);
  b.dataset.group = gid;
  b.addEventListener('transitionend', (e) => {
    if (e.propertyName === 'width' && b.matches(':hover, :focus-visible')) b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  });
  return g;
}

/** Splits `len` screen pixels into `k` whole-pixel spans: the k + 1 edges. @param {number} len @param {number} k */
const cuts = (len, k) => Array.from({ length: k + 1 }, (_, i) => Math.round((i * len) / k));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
/** A soft overshoot for the ring filling up (like --pop; clamped when drawn). @param {number} k 0..1 */
const easePop = (k) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2;
/** @type {{ track: string, fill: string, green: string } | null} read from the CSS once */
let palette = null;

/**
 * @typedef {{ key: string, colors: string[], done: boolean, ring: boolean, shown: number, raf: number }} IconState
 * @type {WeakMap<HTMLCanvasElement, IconState>}
 */
const icons = new WeakMap();

/**
 * The group tab's icon: a square ring (grey track, white fill growing clockwise from the
 * top-left with the group's progress; none when no member has a goal) around a square of
 * member colours (2 side by side, 2×2 up to 4, bands past that), or a green pixel ✓ once
 * every goal is hit. A canvas in whole screen pixels: at 125 % / 150 % scaling a 1 px gap
 * is 1.25 / 1.5 screen px, so an svg / css version snapped its parts to different sides
 * (one gap thicker) and looked soft. Cheap when nothing changed (called on every render).
 * @param {HTMLCanvasElement} cv @param {string[]} colors @param {boolean} done @param {number | null} pct
 */
function drawGroupIcon(cv, colors, done, pct) {
  const dpr = window.devicePixelRatio || 1;
  const key = `${colors.join(',')}|${done}|${pct}|${dpr}`;
  const old = icons.get(cv);
  if (old?.key === key) return;
  const target = pct ?? 0;
  /** @type {IconState} */
  const st = old ?? { key, colors, done, ring: pct !== null, shown: target, raf: 0 };
  Object.assign(st, { key, colors, done, ring: pct !== null });
  icons.set(cv, st);
  cancelAnimationFrame(st.raf);
  const from = st.shown;
  if (!old || from === target || reducedMotion.matches || document.hidden) {
    st.shown = target;
    paintGroupIcon(cv, st, dpr);
    return;
  }
  const t0 = performance.now();
  /** @param {number} now */
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 450);
    st.shown = from + (target - from) * easePop(k);
    paintGroupIcon(cv, st, dpr);
    if (k < 1) st.raf = requestAnimationFrame(step);
    else st.shown = target;
  };
  st.raf = requestAnimationFrame(step);
}

/** @param {HTMLCanvasElement} cv @param {IconState} st @param {number} dpr */
function paintGroupIcon(cv, st, dpr) {
  if (!palette) {
    const css = getComputedStyle(document.documentElement);
    palette = { track: css.getPropertyValue('--line-2').trim() || '#333', fill: css.getPropertyValue('--text').trim() || '#fff', green: css.getPropertyValue('--green').trim() || '#6bff1f' };
  }
  const ring = Math.max(1, Math.round(2 * dpr)); // ring width
  const gap = Math.max(1, Math.round(dpr)); // between the ring and the square
  const px = Math.max(1, Math.round(2 * dpr)); // one ✓ pixel; the square is 5 of them
  const sq = 5 * px;
  const o = ring + gap; // where the square starts
  const size = sq + 2 * o;
  if (cv.width !== size) {
    cv.width = cv.height = size;
    cv.style.width = cv.style.height = `${size / dpr}px`;
  }
  const ctx = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
  ctx.clearRect(0, 0, size, size);
  if (st.ring) {
    // Four sides of `side` px each, clockwise from the top-left; each starts at its corner.
    const side = size - ring;
    ctx.fillStyle = palette.track;
    ctx.fillRect(0, 0, size, ring); ctx.fillRect(size - ring, 0, ring, size);
    ctx.fillRect(0, size - ring, size, ring); ctx.fillRect(0, 0, ring, size);
    let left = Math.round((Math.min(100, Math.max(0, st.shown)) / 100) * 4 * side);
    ctx.fillStyle = palette.fill;
    const run = () => { const n = Math.min(side, left); left -= n; return n; };
    let n = run(); if (n) ctx.fillRect(0, 0, n, ring); // top, left → right
    n = run(); if (n) ctx.fillRect(size - ring, 0, ring, n); // right, top → bottom
    n = run(); if (n) ctx.fillRect(size - n, size - ring, n, ring); // bottom, right → left
    n = run(); if (n) ctx.fillRect(0, size - n, ring, n); // left, bottom → top
  }
  const n = st.colors.length;
  if (st.done) {
    ctx.fillStyle = palette.green;
    ICONS.check.forEach((row, r) => [...row].forEach((on, c) => { if (on === '1') ctx.fillRect(o + c * px, o + r * px, px, px); }));
  } else if (n > 0) {
    const cols = n <= 1 ? 1 : n <= 4 ? 2 : n;
    const rows = n <= 2 || n > 4 ? 1 : 2;
    const xs = cuts(sq, cols);
    const ys = cuts(sq, rows);
    st.colors.forEach((c, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const wide = n === 3 && i === 2; // the third of three spans the bottom row
      const x0 = wide ? 0 : xs[col];
      const x1 = wide ? sq : xs[col + 1];
      ctx.fillStyle = hexOf(c);
      ctx.fillRect(o + x0, o + ys[row], x1 - x0, ys[row + 1] - ys[row]);
    });
  }
}

function makeTab(id) {
  const b = document.createElement('button');
  b.className = 'tab';
  b.setAttribute('role', 'tab');
  b.dataset.id = id;
  b.innerHTML = '<span class="sq"></span><span class="tab-name"></span><span class="tab-time"></span><span class="tab-val"></span><i class="tab-line"></i>';
  // Once a hovered tab has finished widening, make sure it isn't cut off at the strip's edge.
  b.addEventListener('transitionend', (e) => {
    if (e.propertyName === 'width' && b.matches(':hover, :focus-visible')) b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  });
  return b;
}

export function renderTabs() {
  const { state, today } = store;
  const active = activeTracker(state);
  const visible = visibleTrackers(state);
  const items = stripItems(state);

  for (const [id, node] of tabs) {
    if (!visible.some((t) => t.id === id)) { node.remove(); tabs.delete(id); }
  }
  /** @param {import('../model.js').Tracker} t */
  const tabOf = (t) => {
    let b = tabs.get(t.id);
    if (!b) { b = makeTab(t.id); tabs.set(t.id, b); }
    return b;
  };
  const byId = new Map(visible.map((t) => [t.id, t]));
  const shortcut = new Map(visible.map((t, i) => [t.id, i]));

  items.forEach((item, i) => {
    if (item.kind === 'tracker') {
      const b = tabOf(/** @type {any} */ (byId.get(item.id)));
      if (strip.children[i] !== b) strip.insertBefore(b, strip.children[i] || null);
      return;
    }
    let g = groups.get(item.id);
    if (!g) { g = makeGroup(item.id); groups.set(item.id, g); }
    if (strip.children[i] !== g) strip.insertBefore(g, strip.children[i] || null);
    const inner = /** @type {HTMLElement} */ (g.querySelector('.mem-in'));
    item.members.forEach((id, j) => {
      const b = tabOf(/** @type {any} */ (byId.get(id)));
      if (inner.children[j] !== b) inner.insertBefore(b, inner.children[j] || null);
    });
    const group = /** @type {import('../model.js').Group} */ (findGroup(state, item.id));
    const btn = /** @type {HTMLElement} */ (g.firstElementChild);
    const holdsActive = item.members.includes(active.id);
    const { pct, done } = groupProgress(state, item.id, today);
    g.classList.toggle('open', item.open);
    g.classList.toggle('has-active', holdsActive);
    g.classList.toggle('no-goal', pct === null);
    g.classList.toggle('done', done);
    // Every member's goal just hit (not on the first draw, so loading the app doesn't pop it)
    if (done && groupDone.get(item.id) === false) retrigger(btn, 'hit');
    groupDone.set(item.id, done);
    setAttr(btn, 'aria-expanded', String(item.open));
    const progressText = pct === null ? '' : done ? ', every goal hit' : `, ${Math.round(pct)}% of today's goals`;
    setAttr(btn, 'aria-label', `${group.name} group, ${item.members.length} tracker${item.members.length === 1 ? '' : 's'}${progressText}, ${item.open ? 'open' : 'folded'}`);
    setAttr(btn, 'title', `${item.open ? 'Click to fold' : 'Click to open'} · double-click to rename · right-click for more · drag to move`);
    drawGroupIcon(/** @type {HTMLCanvasElement} */ (btn.querySelector('.gicon')), item.members.map((id) => /** @type {any} */ (byId.get(id)).color), done, pct);
    const name = /** @type {HTMLElement} */ (btn.querySelector('.tab-name'));
    if (!name.querySelector('input')) setText(name, group.name);
  });
  for (const [gid, node] of groups) {
    if (!items.some((it) => it.kind === 'group' && it.id === gid)) { node.remove(); groups.delete(gid); groupDone.delete(gid); }
  }
  strip.classList.toggle('has-groups', groups.size > 0);

  for (const t of visible) {
    const b = tabOf(t);
    const i = /** @type {number} */ (shortcut.get(t.id));
    const { count, goal, done, pct } = tabProgress(t, today);
    setStyle(b, '--c', hexOf(t.color));
    b.classList.toggle('active', t.id === active.id);
    b.classList.toggle('done', done);
    setAttr(b, 'aria-selected', String(t.id === active.id));
    // The lens shows name + count on hover; screen readers get them here.
    setAttr(b, 'aria-label', `${t.name}, ${goal === null ? count : `${count} of ${goal}`}${done ? ', goal hit' : ''}`);
    setAttr(b, 'title', i < 9 ? `Ctrl+${i + 1} · double-click to rename · drag to move` : 'Double-click to rename · drag to move');
    const name = /** @type {HTMLElement} */ (b.querySelector('.tab-name'));
    if (!name.querySelector('input')) setText(name, t.name);
    setText(/** @type {HTMLElement} */ (b.querySelector('.tab-val')), goal === null ? String(count) : `${count}/${goal}`);
    setStyle(/** @type {HTMLElement} */ (b.querySelector('.tab-line')), 'width', `${pct ?? 0}%`);
  }
  if (strip.lastElementChild !== addBtn) strip.appendChild(addBtn);
  renderTabTimer();

  if (active.id !== lastActive) {
    lastActive = active.id;
    // A tab in a group that's just opening is still sliding in: wait for it before scrolling to it.
    const b = tabs.get(active.id);
    const opening = b?.closest('.grp');
    if (opening) setTimeout(() => b?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }), 280);
    else b?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
}

let timingId = '';
let timingGroup = '';
/** @param {string} text */
const setTitle = (text) => { if (document.title !== text) document.title = text; };

/** "▶ 12:04" / "❚❚ 12:04" / "✓ DONE" on the session's tab, and in the window title. Cheap: called every tick. */
export function renderTabTimer(nowMs = Date.now()) {
  const timer = store.state.timer;
  const id = timer ? timer.trackerId : '';
  if (timingId && timingId !== id) tabs.get(timingId)?.classList.remove('timing', 'paused');
  timingId = id;
  // A folded group shows its member's session on the group tab (CSS shows it only while folded).
  const gid = (timer && store.state.trackers.find((t) => t.id === id)?.group) || '';
  if (timingGroup && timingGroup !== gid) groups.get(timingGroup)?.firstElementChild?.classList.remove('timing', 'paused');
  timingGroup = gid;
  if (!timer) { setTitle('Tickblock'); return; }
  const b = tabs.get(id);
  const done = isDone(timer);
  const paused = isPaused(timer) && !done; // done pulses, to ask for a decision
  const text = done ? '✓ DONE' : `${paused ? '❚❚' : '▶'} ${formatClock(remainingSec(timer, nowMs))}`;
  setTitle(`${text} · Tickblock`);
  const gb = groups.get(gid)?.firstElementChild;
  if (gb) {
    gb.classList.toggle('timing', true);
    gb.classList.toggle('paused', paused);
    setText(/** @type {HTMLElement} */ (gb.querySelector('.tab-time')), text);
  }
  if (!b) return;
  b.classList.toggle('timing', true); // unlike add(), writes nothing when it's already there (this runs every tick)
  b.classList.toggle('paused', paused);
  setText(/** @type {HTMLElement} */ (b.querySelector('.tab-time')), text);
}

/** Goal just hit: flash the tab white and pop it (CSS `.tab.hit`). @param {string} id */
export function flashTab(id) {
  const b = tabs.get(id);
  if (b) retrigger(b, 'hit');
}

/** Position of a tracker among the tabs (for slide direction / shortcuts). @param {string} id */
export const tabIndex = (id) => visibleTrackers(store.state).findIndex((t) => t.id === id);

/**
 * Inline rename: swap the tab's name for an input. Enter or leaving the field
 * commits, Esc cancels. @param {string} id @param {(name: string) => void} commit
 */
export function beginRename(id, commit) {
  const b = tabs.get(id);
  if (b) renameIn(b, NAME_MAX, commit);
}

/** The same for a group tab. @param {string} gid @param {(name: string) => void} commit */
export function beginGroupRename(gid, commit) {
  const b = /** @type {HTMLElement | null | undefined} */ (groups.get(gid)?.firstElementChild);
  if (b) renameIn(b, GROUP_NAME_MAX, commit);
}

/** @param {HTMLElement} b @param {number} max @param {(name: string) => void} commit */
function renameIn(b, max, commit) {
  const name = /** @type {HTMLElement | null} */ (b.querySelector('.tab-name'));
  if (!name || name.querySelector('input')) return;
  const old = name.textContent || '';
  b.classList.add('renaming'); // a fixed-width tab can't fit the input; widen it while editing
  const input = document.createElement('input');
  input.className = 'tab-input';
  input.value = old;
  input.maxLength = max;
  input.size = Math.max(6, old.length);
  name.replaceChildren(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    const value = input.value;
    name.textContent = old;
    b.classList.remove('renaming');
    if (save) commit(value);
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('input', () => { input.size = Math.max(6, input.value.length); });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('dblclick', (e) => e.stopPropagation());
  input.addEventListener('pointerdown', (e) => e.stopPropagation()); // no tab drag from inside the field
}

/** The group tab's node (for anchoring its menu). @param {string} gid */
export const groupTab = (gid) => /** @type {HTMLElement | undefined} */ (groups.get(gid)?.firstElementChild ?? undefined);

export const tabStrip = strip;
export const tabAddButton = addBtn;
