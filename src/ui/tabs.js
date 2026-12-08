// Tab strip: one fixed-width tab per visible tracker, each a tiny progress meter
// (bottom line = today's %, striped once the goal is hit), plus a "+" tab.
// Hovering (or keyboard focus) widens a tab in place to its full name and
// today's count, pushing the tabs after it aside — all in CSS (style.css).
// Read-only: clicks are wired in main.js; renaming calls back with the new name.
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
let lastActive = '';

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

  for (const [id, node] of tabs) {
    if (!visible.some((t) => t.id === id)) { node.remove(); tabs.delete(id); }
  }
  visible.forEach((t, i) => {
    let b = tabs.get(t.id);
    if (!b) { b = makeTab(t.id); tabs.set(t.id, b); }
    if (strip.children[i] !== b) strip.insertBefore(b, strip.children[i] || null);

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
  });
  if (strip.lastElementChild !== addBtn) strip.appendChild(addBtn);
  renderTabTimer();

  if (active.id !== lastActive) {
    lastActive = active.id;
    tabs.get(active.id)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
}

let timingId = '';
/** @param {string} text */
const setTitle = (text) => { if (document.title !== text) document.title = text; };

/** "▶ 12:04" / "❚❚ 12:04" / "✓ DONE" on the session's tab, and in the window title. Cheap: called every tick. */
export function renderTabTimer(nowMs = Date.now()) {
  const timer = store.state.timer;
  const id = timer ? timer.trackerId : '';
  if (timingId && timingId !== id) tabs.get(timingId)?.classList.remove('timing', 'paused');
  timingId = id;
  if (!timer) { setTitle('Tickblock'); return; }
  const b = tabs.get(id);
  const done = isDone(timer);
  const paused = isPaused(timer) && !done; // done pulses, to ask for a decision
  const text = done ? '✓ DONE' : `${paused ? '❚❚' : '▶'} ${formatClock(remainingSec(timer, nowMs))}`;
  setTitle(`${text} · Tickblock`);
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
  const name = /** @type {HTMLElement | null} */ (b?.querySelector('.tab-name'));
  if (!b || !name || name.querySelector('input')) return;
  const old = name.textContent || '';
  b.classList.add('renaming'); // a fixed-width tab can't fit the input; widen it while editing
  const input = document.createElement('input');
  input.className = 'tab-input';
  input.value = old;
  input.maxLength = NAME_MAX;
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
}

export const tabStrip = strip;
export const tabAddButton = addBtn;
