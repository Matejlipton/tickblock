// Tracker editor sheet. It always edits the active tracker and draws whatever
// src/fields.js declares, through the `controls` registry below — one entry per
// field kind. To add a setting, add a descriptor in fields.js; to add a new kind
// of control, add it here (and to KINDS in fields.js).
// Read-only toward state: every change goes out through the handlers that
// actions.js passes in, so this module never imports actions.
import { FIELDS, SECTIONS } from '../fields.js';
import { activeTracker } from '../model.js';
import { centsToInput, currencySymbol } from '../money.js';
import { store } from '../store.js';
import { PRESETS, visibleTrackers } from '../trackers.js';
import { $ } from './dom.js';
import { hexOf } from './theme.js';

/** @typedef {import('../model.js').Tracker} Tracker @typedef {import('../fields.js').Field} Field */
/**
 * @typedef {{
 *   onField: (fieldId: string, value: unknown) => void,
 *   onPreset: (presetId: string) => void,
 *   onDelete: () => void,
 *   onClose: () => void,
 * }} Handlers
 * @typedef {{ node: HTMLElement, update: (value: any, t: Tracker) => void, focus?: () => void }} Control
 */

const sheet = $('editor');

/** Tiny element helper. @param {string} tag @param {string} [cls] @param {string} [text] */
function h(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

/* ---------- control registry: one creator per field kind ---------- */

/** @type {Record<string, (f: Field, emit: (v: unknown) => void, current: () => Tracker) => Control>} */
const controls = {
  text(f, emit) {
    const input = /** @type {HTMLInputElement} */ (h('input', 'f-input'));
    input.maxLength = f.maxLength ?? 64;
    input.spellcheck = false;
    input.setAttribute('aria-label', f.label.toLowerCase());
    input.addEventListener('change', () => emit(input.value));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    return {
      node: input,
      focus: () => { input.focus(); input.select(); },
      update: (v) => { if (document.activeElement !== input) input.value = v; },
    };
  },

  number(f, emit, current) {
    const wrap = h('div', 'f-number');
    const minus = h('button', 'f-step', '−');
    const input = /** @type {HTMLInputElement} */ (h('input', 'f-input'));
    const plus = h('button', 'f-step', '+');
    input.inputMode = 'numeric';
    input.setAttribute('aria-label', f.label.toLowerCase());
    minus.setAttribute('aria-label', `Lower ${f.label.toLowerCase()}`);
    plus.setAttribute('aria-label', `Raise ${f.label.toLowerCase()}`);
    wrap.append(minus, input, plus);
    /** last non-null value, restored when "no value" is switched off */
    let last = /** @type {number | null} */ (null);
    const stepOf = () => (f.stepBy ? f.stepBy(current()) : 1);
    const value = () => f.get(current());
    const nudge = (dir) => {
      const v = value();
      emit(v === null ? Math.max(f.min ?? 0, stepOf()) : v + dir * stepOf());
    };
    minus.addEventListener('click', () => nudge(-1));
    plus.addEventListener('click', () => nudge(+1));
    input.addEventListener('change', () => { if (input.value.trim() !== '') emit(input.value); else emit(value()); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(+1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(-1); }
    });
    let none = /** @type {HTMLElement | null} */ (null);
    if (f.nullable) {
      none = h('button', 'f-toggle', f.nullable.label);
      none.addEventListener('click', () => emit(value() === null ? (last ?? Math.max(f.min ?? 0, stepOf())) : null));
      wrap.append(none);
    }
    return {
      node: wrap,
      focus: () => { input.focus(); input.select(); },
      update: (v) => {
        if (v !== null) last = v;
        if (document.activeElement !== input) input.value = v === null ? '—' : String(v);
        input.disabled = v === null;
        /** @type {HTMLButtonElement} */ (minus).disabled = v === null || v <= (f.min ?? -Infinity);
        /** @type {HTMLButtonElement} */ (plus).disabled = v === null || v >= (f.max ?? Infinity);
        if (none) { none.classList.toggle('on', v === null); none.setAttribute('aria-pressed', String(v === null)); }
      },
    };
  },

  color(f, emit) {
    const row = h('div', 'f-colors');
    const swatches = (f.options || []).map((c) => {
      const b = h('button', 'f-swatch');
      b.dataset.color = c;
      b.title = c;
      b.setAttribute('aria-label', `Colour ${c}`);
      b.style.setProperty('--c', hexOf(c));
      b.addEventListener('click', () => emit(c));
      row.append(b);
      return b;
    });
    return {
      node: row,
      update: (v) => swatches.forEach((b) => {
        b.classList.toggle('on', b.dataset.color === v);
        b.setAttribute('aria-pressed', String(b.dataset.color === v));
      }),
    };
  },

  choice(f, emit) {
    const row = h('div', 'f-choices');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', f.label.toLowerCase());
    const buttons = (f.choices || []).map((c) => {
      const b = h('button', 'f-choice', c.label);
      b.dataset.value = c.value;
      b.addEventListener('click', () => emit(c.value));
      row.append(b);
      return b;
    });
    return {
      node: row,
      update: (v) => buttons.forEach((b) => {
        b.classList.toggle('on', b.dataset.value === v);
        b.setAttribute('aria-pressed', String(b.dataset.value === v));
      }),
    };
  },

  /** Amount in the tracker's currency; the value is integer cents, typed as "1.75". */
  money(f, emit) {
    const wrap = h('div', 'f-money');
    const symbol = h('span', 'f-symbol');
    const input = /** @type {HTMLInputElement} */ (h('input', 'f-input'));
    input.inputMode = 'decimal';
    input.spellcheck = false;
    input.setAttribute('aria-label', f.label.toLowerCase());
    wrap.append(symbol, input);
    input.addEventListener('change', () => emit(input.value));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    return {
      node: wrap,
      focus: () => { input.focus(); input.select(); },
      update: (v, t) => {
        symbol.textContent = currencySymbol(t.money.currency);
        if (document.activeElement !== input) input.value = centsToInput(v);
      },
    };
  },

  toggle(f, emit, current) {
    const b = h('button', 'f-toggle solo');
    b.setAttribute('aria-label', f.label.toLowerCase());
    b.addEventListener('click', () => emit(!f.get(current())));
    return {
      node: b,
      update: (v) => {
        b.textContent = v ? 'ON' : 'OFF';
        b.classList.toggle('on', !!v);
        b.setAttribute('aria-pressed', String(!!v));
      },
    };
  },
};

/* ---------- the sheet ---------- */

let open = false;
let builtFor = '';
/** @type {Handlers | null} */
let handlers = null;
/** @type {{ field: Field, row: HTMLElement, control: Control }[]} */
let rows = [];
let titleNode = /** @type {HTMLElement | null} */ (null);
let presetSection = /** @type {HTMLElement | null} */ (null);
let deleteBtn = /** @type {HTMLButtonElement | null} */ (null);
let deleteHint = /** @type {HTMLElement | null} */ (null);
let armTimer = 0;

export const isEditorOpen = () => open;

/** @param {Handlers} hs @param {{ focus?: string }} [opts] focus = a field id to focus (e.g. 'name' for a new tracker) */
export function openEditor(hs, opts = {}) {
  handlers = hs;
  open = true;
  build();
  sheet.classList.add('open');
  refreshEditor();
  const target = rows.find((r) => r.field.id === opts.focus);
  requestAnimationFrame(() => (target?.control.focus ? target.control.focus() : sheet.querySelector('.sheet-done')?.focus()));
}

export function closeEditor() {
  if (!open) return;
  // Leaving a text field fires its change event, so a half-typed edit is kept.
  if (document.activeElement instanceof HTMLElement && sheet.contains(document.activeElement)) document.activeElement.blur();
  open = false;
  disarmDelete();
  sheet.classList.remove('open');
  handlers?.onClose();
}

/** Redraw values for the active tracker (rebuilds if another tracker became active). */
export function refreshEditor() {
  if (!open) return;
  const t = activeTracker(store.state);
  if (builtFor !== t.id) build();
  if (titleNode) titleNode.textContent = `EDIT · ${t.name}`;
  for (const { field, row, control } of rows) {
    row.hidden = !!field.visible && !field.visible(t);
    control.update(field.get(t), t);
  }
  if (presetSection) presetSection.hidden = Object.keys(t.days).length > 0;
  const onlyOne = visibleTrackers(store.state).length <= 1;
  if (deleteBtn && deleteHint) {
    deleteBtn.disabled = onlyOne;
    if (!deleteBtn.classList.contains('armed')) {
      deleteHint.textContent = onlyOne ? 'Your only tracker can’t be deleted.' : 'Removes it and its history. A backup is saved first.';
    }
  }
}

function build() {
  const t = activeTracker(store.state);
  builtFor = t.id;
  disarmDelete();
  rows = [];
  const emit = (fieldId) => (value) => handlers?.onField(fieldId, value);
  const current = () => activeTracker(store.state);

  const band = h('div', 'sheet-band');
  titleNode = h('span', 'sheet-title');
  const done = h('button', 'sheet-done', 'DONE');
  done.title = 'Close (Esc)';
  done.addEventListener('click', closeEditor);
  band.append(h('span', 'sq'), titleNode, done);

  const body = h('div', 'sheet-body');

  presetSection = h('div', 'sheet-section');
  presetSection.append(h('h3', '', 'START FROM'));
  const presets = h('div', 'presets');
  for (const p of PRESETS) {
    const b = h('button', 'preset');
    b.append(h('b', '', p.label), h('span', '', p.hint));
    b.addEventListener('click', () => handlers?.onPreset(p.id));
    presets.append(b);
  }
  presetSection.append(presets);
  body.append(presetSection);

  for (const s of SECTIONS) {
    const sec = h('div', 'sheet-section');
    sec.append(h('h3', '', s.title));
    for (const field of FIELDS.filter((f) => f.section === s.id)) {
      const create = controls[field.kind];
      if (!create) throw new Error(`editor has no control for kind "${field.kind}"`);
      const control = create(field, emit(field.id), current);
      const row = h('div', 'f-row');
      const label = h('label', 'f-label', field.label);
      row.append(label, control.node);
      if (field.hint) row.append(h('div', 'f-hint', field.hint));
      sec.append(row);
      rows.push({ field, row, control });
    }
    body.append(sec);
  }

  const danger = h('div', 'sheet-section danger');
  deleteBtn = /** @type {HTMLButtonElement} */ (h('button', 'btn-delete', 'DELETE TRACKER'));
  deleteHint = h('div', 'f-hint');
  deleteBtn.addEventListener('click', onDeleteClick);
  danger.append(deleteBtn, deleteHint);
  body.append(danger);

  sheet.replaceChildren(band, body);
}

/** Two-step delete: the first click arms the button for 4 s, the second confirms. */
function onDeleteClick() {
  if (!deleteBtn || !deleteHint) return;
  if (!deleteBtn.classList.contains('armed')) {
    const t = activeTracker(store.state);
    const entries = Object.values(t.days).reduce((n, d) => n + d.events.length, 0);
    deleteBtn.classList.add('armed');
    deleteBtn.textContent = entries ? `CONFIRM · DELETE ${entries} ${entries === 1 ? 'ENTRY' : 'ENTRIES'}` : 'CONFIRM DELETE';
    deleteHint.textContent = 'Click again to delete. A backup is saved first.';
    armTimer = window.setTimeout(() => { disarmDelete(); refreshEditor(); }, 4000);
    return;
  }
  disarmDelete();
  handlers?.onDelete();
}

function disarmDelete() {
  clearTimeout(armTimer);
  if (deleteBtn) {
    deleteBtn.classList.remove('armed');
    deleteBtn.textContent = 'DELETE TRACKER';
  }
}
