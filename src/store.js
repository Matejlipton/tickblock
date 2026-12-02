// App state + saving. Saves are queued so they reach disk in order, and are
// blocked entirely until history has loaded — otherwise a failed load would
// let the next click save an empty history over the real one.
import { api } from './api.js';
import { toJson } from './io.js';
import { dayKey } from './model.js';
import { newState, normalizeState } from './trackers.js';

const nowIso = () => new Date().toISOString();

export const store = {
  /** @type {import('./model.js').State} */
  state: newState(nowIso()),
  today: dayKey(new Date()),
  loaded: false,
  /** The next run's one-off length, picked with ‹ › before starting. Never saved. @type {import('./timer.js').NextRun | null} */
  nextRun: null,
  /** Whether the mini timer window is open (the Rust side remembers it). Never saved here. */
  miniOpen: false,
};

/** Celebrations already shown, as `kind:trackerId:day`, so confetti never repeats. */
const celebrated = new Set();

/**
 * True the first time it's called for this kind/tracker/day, false afterwards.
 * @param {'goal' | 'best'} kind @param {string} trackerId @param {string} day
 */
export function celebrateOnce(kind, trackerId, day) {
  const k = `${kind}:${trackerId}:${day}`;
  if (celebrated.has(k)) return false;
  celebrated.add(k);
  return true;
}

let saveChain = Promise.resolve();
/** Backup label to write before the next save (set when replacing an old-format file). */
let pendingBackup = /** @type {string | null} */ (null);
let onError = (/** @type {string} */ _msg) => {};
let warnedNotSaving = false;

/** Where save problems are reported (a toast). @param {(msg: string) => void} fn */
export function onStoreError(fn) { onError = fn; }

/** Queue a save of the current state. Resolves when it has been written (or failed). */
export function persist() {
  if (!store.loaded) {
    if (!warnedNotSaving) {
      warnedNotSaving = true;
      onError("History didn't load, so changes aren't being saved. Restart the app.");
    }
    return saveChain;
  }
  const text = toJson(store.state);
  saveChain = saveChain
    .then(async () => {
      if (pendingBackup) {
        await api.backup(pendingBackup); // if this fails, the save below is skipped
        pendingBackup = null;
      }
      await api.save(text);
    })
    .catch((e) => onError(`Save failed: ${e}`));
  return saveChain;
}

/** Wait for every queued save to finish. */
export const flushSaves = () => saveChain;

/** Copy the history file to backups/<label>-<time>.json, after pending saves. Throws on failure. @param {string} label */
export async function backupNow(label) {
  await saveChain;
  return api.backup(label);
}

/**
 * Load history from disk. Throws (and leaves saving disabled) if the file can't be read.
 * A file in an older format is backed up and replaced by a fresh state (no conversion
 * while the app is in development). Returns messages worth showing the user.
 */
export async function loadState() {
  const res = await api.load(store.today);
  if (res.readOnly) throw new Error(res.warning || 'history file is unreadable');
  /** @type {string[]} */
  const notes = res.warning ? [res.warning] : [];
  let replaceOld = false;

  if (res.text === null || res.text === undefined) {
    store.state = newState(nowIso());
  } else {
    let raw = null;
    try { raw = JSON.parse(res.text); } catch { /* handled below */ }
    const state = normalizeState(raw, nowIso());
    if (state) {
      store.state = state;
    } else {
      store.state = newState(nowIso());
      replaceOld = true;
    }
  }

  store.loaded = true;
  if (replaceOld) {
    pendingBackup = 'pre-v2';
    notes.push('History was in an old format: it was saved to backups and a fresh one started');
    persist();
  }
  return { notes, dataDir: res.dataDir };
}
