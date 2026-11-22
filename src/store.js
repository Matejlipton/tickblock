// App state + saving. Saves are queued so they reach disk in order, and are
// blocked entirely until history has loaded — otherwise a failed load would
// let the next click save an empty history over the real one.
import { api } from './api.js';
import { dayKey, defaultState, looksLikeState, pinMissingGoals } from './model.js';

export const store = {
  /** @type {import('./model.js').State} */
  state: defaultState(),
  today: dayKey(new Date()),
  /** Day we already celebrated the goal / a personal best on (no repeat confetti). */
  celebrated: { goal: /** @type {string|null} */ (null), best: /** @type {string|null} */ (null) },
  loaded: false,
};

let saveChain = Promise.resolve();
let onError = (/** @type {string} */ _msg) => {};
let warnedNotSaving = false;

/** Where save problems are reported (a toast). @param {(msg: string) => void} fn */
export function onStoreError(fn) { onError = fn; }

/** Queue a save of the current state. Resolves when it has been written (or failed). */
export function persist() {
  if (!store.loaded) {
    if (!warnedNotSaving) {
      warnedNotSaving = true;
      onError("HISTORY DIDN'T LOAD, SO CHANGES AREN'T BEING SAVED. RESTART THE APP.");
    }
    return saveChain;
  }
  const snapshot = JSON.parse(JSON.stringify(store.state));
  saveChain = saveChain
    .then(() => api.save(snapshot))
    .catch((e) => onError(`SAVE FAILED: ${String(e)}`));
  return saveChain;
}

/** Wait for every queued save to finish. */
export const flushSaves = () => saveChain;

/** Load history from disk. Throws (and leaves saving disabled) if it can't. */
export async function loadState() {
  const res = await api.load(store.today);
  if (!looksLikeState(res && res.data)) throw new Error('history file has an unexpected format');
  store.state = res.data;
  pinMissingGoals(store.state);
  store.loaded = true;
  return res;
}

/** Replace state after an import (data already merged and saved by the backend). @param {any} data */
export function replaceState(data) {
  if (!looksLikeState(data)) throw new Error('imported data has an unexpected format');
  store.state = data;
  pinMissingGoals(store.state);
  return persist();
}
