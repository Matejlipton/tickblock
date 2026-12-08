// Tab strip: one fixed-width tab per visible tracker, each a tiny progress meter
// (bottom line = today's %, striped once the goal is hit), plus a "+" tab.
// Hovering (or keyboard focus) widens a tab in place to its full name and
// today's count, pushing the tabs after it aside — all in CSS (style.css).
// Tab groups (groups.js): a `.grp` holds a group tab (`.gtab`: a mosaic of its members'
// colours + the name) and its members' tabs in `.mem`, which slides open / shut (CSS).
// Read-only: clicks are wired in main.js; renaming calls back with the new name.
import { GROUP_NAME_MAX, findGroup, groupProgress, stripItems } from '../groups.js';
import { activeTracker, tabProgress } from '../model.js';
import { store } from '../store.js';
import { formatClock, isDone, isPaused, remainingSec } from '../timer.js';
import { NAME_MAX, visibleTrackers } from '../trackers.js';
import { $, retrigger, setAttr, setStyle, setText } from './dom.js';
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
  g.innerHTML = '<button class="gtab" aria-expanded="false"><span class="gring-box"><span class="mosaic"></span>'
    + '<svg class="gring" viewBox="0 0 16 16" aria-hidden="true"><path class="track" d="M1 1H15V15H1Z" pathLength="100"/>'
    + '<path class="prog" d="M1 1H15V15H1Z" pathLength="100" stroke-dasharray="0 100"/></svg></span>'
    + '<span class="tab-name"></span><span class="tab-time"></span></button><div class="mem"><div class="mem-in" role="group"></div></div>';
  const b = /** @type {HTMLElement} */ (g.firstElementChild);
  b.dataset.group = gid;
  b.addEventListener('transitionend', (e) => {
    if (e.propertyName === 'width' && b.matches(':hover, :focus-visible')) b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  });
  return g;
}

/** The group tab's square: one cell per member colour (2 side by side, 2×2 up to 4, bands past that). @param {HTMLElement} box @param {string[]} colors */
function drawMosaic(box, colors) {
  const key = colors.join(',');
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const n = colors.length;
  box.style.gridTemplate = n <= 1 ? '1fr / 1fr' : n === 2 ? '1fr / 1fr 1fr' : n <= 4 ? '1fr 1fr / 1fr 1fr' : `1fr / repeat(${n}, 1fr)`;
  box.replaceChildren(...colors.map((c, i) => {
    const cell = document.createElement('i');
    cell.style.background = hexOf(c);
    if (n === 3 && i === 2) cell.style.gridColumn = '1 / 3';
    return cell;
  }));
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
    setAttr(/** @type {Element} */ (btn.querySelector('.gring .prog')), 'stroke-dasharray', `${Math.round((pct ?? 0) * 10) / 10} 100`);
    // Every member's goal just hit (not on the first draw, so loading the app doesn't pop it)
    if (done && groupDone.get(item.id) === false) retrigger(btn, 'hit');
    groupDone.set(item.id, done);
    setAttr(btn, 'aria-expanded', String(item.open));
    const progressText = pct === null ? '' : done ? ', every goal hit' : `, ${Math.round(pct)}% of today's goals`;
    setAttr(btn, 'aria-label', `${group.name} group, ${item.members.length} tracker${item.members.length === 1 ? '' : 's'}${progressText}, ${item.open ? 'open' : 'folded'}`);
    setAttr(btn, 'title', `${item.open ? 'Click to fold' : 'Click to open'} · double-click to rename · right-click for more · drag to move`);
    drawMosaic(/** @type {HTMLElement} */ (btn.querySelector('.mosaic')), item.members.map((id) => /** @type {any} */ (byId.get(id)).color));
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
