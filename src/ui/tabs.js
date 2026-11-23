// Tab strip: one tab per visible tracker, each a tiny progress meter
// (bottom line = today's %, ✔ when the goal is hit), plus a "+" tab.
// Read-only: clicks are wired in main.js; renaming calls back with the new name.
import { activeTracker, tabProgress } from '../model.js';
import { store } from '../store.js';
import { NAME_MAX, visibleTrackers } from '../trackers.js';
import { $, retrigger } from './dom.js';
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
  b.innerHTML = '<span class="sq"></span><span class="tab-name"></span><span class="tab-val"></span><i class="tab-line"></i>';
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
    b.style.setProperty('--c', hexOf(t.color));
    b.classList.toggle('active', t.id === active.id);
    b.classList.toggle('done', done);
    b.setAttribute('aria-selected', String(t.id === active.id));
    b.title = `${t.name}${i < 9 ? ` · Ctrl+${i + 1}` : ''} · double-click to rename`;
    const name = /** @type {HTMLElement} */ (b.querySelector('.tab-name'));
    if (!name.querySelector('input')) name.textContent = t.name;
    /** @type {HTMLElement} */ (b.querySelector('.tab-val')).textContent = goal === null ? String(count) : `${count}/${goal}`;
    /** @type {HTMLElement} */ (b.querySelector('.tab-line')).style.width = `${pct ?? 0}%`;
  });
  if (strip.lastElementChild !== addBtn) strip.appendChild(addBtn);

  if (active.id !== lastActive) {
    lastActive = active.id;
    tabs.get(active.id)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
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
