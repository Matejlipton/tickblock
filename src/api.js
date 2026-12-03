// Backend bridge: Tauri commands when running as the app, localStorage when
// src/ is opened in a normal browser (handy for design work).
// The backend only moves text around; all data rules live in the JS modules.

/**
 * Today's public exchange rates (read by parseRates in rates.js). The app's only request
 * to the internet; it sends nothing about the user. The address is also in the CSP in tauri.conf.json.
 * @returns {Promise<unknown>}
 */
async function fetchRates() {
  const res = await fetch('https://api.frankfurter.dev/v2/rates?base=EUR&quotes=USD,GBP', { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function tauriApi(core, events) {
  const call = (cmd, args) => core.invoke(cmd, args);
  return {
    isPreview: false,
    fetchRates,
    /** @returns {Promise<{ text: string | null, dataDir: string, warning: string | null, readOnly: boolean }>} */
    load: (today) => call('load', { today }),
    /** @param {string} text full JSON of the state */
    save: (text) => call('save', { text }),
    /** Copy history.json to backups/<label>-<time>.json. @param {string} label */
    backup: (label) => call('backup', { label }),
    /** Save dialog; writes `json` or `csv` depending on the chosen extension. Resolves to the path or null. */
    exportData: (fileName, json, csv) => call('export_data', { fileName, json, csv }),
    /** Open dialog; resolves to { name, text } or null. */
    pickImportFile: () => call('pick_import_file'),
    openFolder: () => call('open_data_folder'),
    setPinned: (on) => call('set_pinned', { on }),
    /** Make the window `dy` CSS px taller (negative = shorter) in fine steps over `ms` (0 = at once); the top edge stays. */
    animateHeight: (dy, ms) => call('animate_height', { dy, ms }),
    /** Make the window exactly `h` CSS px tall and lock its height (the bottom edge can't be dragged). */
    fitHeight: (h) => call('fit_height', { h }),
    minimize: () => call('win_minimize'),
    close: () => call('win_close'),
    /** Hide the window into the tray (the X button set to TO TRAY). */
    hideToTray: () => call('win_hide'),
    /** Exit the app (Quit in the tray menu, after saving). */
    quit: () => call('win_quit'),
    /** Quit was picked in the tray menu: save, then call quit(). @param {() => void} cb */
    onTrayQuit: (cb) => events.listen('tray-quit', () => cb()),
    /** Mirror the focus timer onto the taskbar (title + progress bar). @param {import('./timer.js').Snapshot} snapshot */
    timerSync: (snapshot) => call('timer_sync', { snapshot }),
    /** Time's up, noticed by the Rust side (it keeps time while the window is minimized). @param {() => void} cb */
    onTimerFinished: (cb) => events.listen('focus-finished', () => cb()),
    /** Something the Rust side couldn't do (e.g. show a notification). @param {(msg: string) => void} cb */
    onTimerWarning: (cb) => events.listen('focus-warning', (/** @type {{ payload: string }} */ e) => cb(e.payload)),
    /** A click on the "focus done" notification: its SAVE +1 / DISCARD buttons, or the toast itself (`open`). @param {(action: 'save' | 'discard' | 'open') => void} cb */
    onFocusAction: (cb) => events.listen('focus-action', (/** @type {{ payload: 'save' | 'discard' | 'open' }} */ e) => cb(e.payload)),
    /** Bring the window back from the tray / minimized. */
    showWindow: () => call('win_show'),
    /** Open / close the mini timer window (remembered across restarts by the Rust side). */
    miniOpen: () => call('mini_open'),
    miniClose: () => call('mini_close'),
    /** @returns {Promise<boolean>} */
    miniIsOpen: () => call('mini_is_open'),
    /** What the mini window should show. @param {import('./miniview.js').MiniView} view */
    sendMiniView: (view) => events.emit('mini-view', view),
    /** A mini window button (or its double-click: `show`). @param {(action: MiniAction) => void} cb */
    onMiniAction: (cb) => events.listen('mini-action', (/** @type {{ payload: MiniAction }} */ e) => cb(e.payload)),
    /** The mini window (re)loaded and needs the current view. @param {() => void} cb */
    onMiniHello: (cb) => events.listen('mini-hello', () => cb()),
    /** The mini window was closed some other way than the menu (e.g. Alt+F4). @param {() => void} cb */
    onMiniClosed: (cb) => events.listen('mini-closed', () => cb()),
  };
}

/** @typedef {import('./miniview.js').MiniButton | 'show' | 'close'} MiniAction */

function previewApi() {
  const KEY = 'tickblock-preview-v2';
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
  return {
    isPreview: true,
    fetchRates,
    load: async () => ({ text: get(KEY), dataDir: 'browser preview', warning: null, readOnly: false }),
    save: async (text) => set(KEY, text),
    backup: async (label) => { const t = get(KEY); if (t !== null) set(`${KEY}-backup-${label}`, t); return t === null ? null : label; },
    exportData: async () => { throw new Error('Export works in the desktop app'); },
    pickImportFile: async () => { throw new Error('Import works in the desktop app'); },
    openFolder: async () => {},
    setPinned: async () => {},
    animateHeight: async () => {},
    fitHeight: async () => {},
    minimize: async () => {},
    close: async () => {},
    hideToTray: async () => {},
    quit: async () => {},
    onTrayQuit: async () => {},
    timerSync: async () => {},
    onTimerFinished: async () => {},
    onTimerWarning: async () => {},
    onFocusAction: async () => {},
    showWindow: async () => {},
    miniOpen: async () => { throw new Error('The mini timer works in the desktop app'); },
    miniClose: async () => {},
    miniIsOpen: async () => false,
    sendMiniView: async () => {},
    onMiniAction: async () => {},
    onMiniHello: async () => {},
    onMiniClosed: async () => {},
  };
}

const core = window.__TAURI__ && window.__TAURI__.core;
export const api = core ? tauriApi(core, window.__TAURI__.event) : previewApi();

/**
 * The mini timer window's side (src/mini.js): it hears `mini-view` from the main page and
 * answers with `mini-hello` (on load) and `mini-action` (its buttons). In a browser it
 * does nothing, and the page shows a demo.
 */
/** @typedef {{ edge: 'top' | 'left' | 'right' | null, hidden: boolean }} MiniDock */
export const miniPage = core
  ? {
    isPreview: false,
    hello: () => window.__TAURI__.event.emit('mini-hello'),
    /** @param {(view: import('./miniview.js').MiniView) => void} cb */
    onView: (cb) => window.__TAURI__.event.listen('mini-view', (/** @type {{ payload: any }} */ e) => cb(e.payload)),
    /** @param {MiniAction} action */
    send: (action) => window.__TAURI__.event.emit('mini-action', action),
    /** Move the window with the mouse (native move loop). */
    drag: () => window.__TAURI__.window.getCurrentWindow().startDragging(),
    /** @returns {Promise<number>} saved resting opacity, % */
    getOpacity: () => core.invoke('mini_get_opacity'),
    /** @param {number} pct */
    setOpacity: (pct) => core.invoke('mini_set_opacity', { pct }),
    /** @returns {Promise<MiniDock>} which screen edge it's docked to, and whether it's slid under it */
    getDock: () => core.invoke('mini_get_dock'),
    /** @param {(dock: MiniDock) => void} cb */
    onDock: (cb) => window.__TAURI__.event.listen('mini-dock', (/** @type {{ payload: any }} */ e) => cb(e.payload)),
    /** Slide the docked window out from under its edge (or back). @param {boolean} out @param {boolean} instant */
    slide: (out, instant) => core.invoke('mini_slide', { out, instant }),
    /** Bring the main window back (out of the tray / minimized) and to the front. */
    showMain: () => core.invoke('mini_show_main'),
  }
  : {
    isPreview: true,
    hello: async () => {},
    onView: async () => {},
    send: async (/** @type {MiniAction} */ action) => console.log('mini-action', action),
    drag: async () => {},
    getOpacity: async () => { try { return Number(localStorage.getItem('tickblock-mini-opacity') ?? 100); } catch { return 100; } },
    setOpacity: async (/** @type {number} */ pct) => { try { localStorage.setItem('tickblock-mini-opacity', String(pct)); } catch { /* private mode */ } },
    getDock: async () => (/** @type {MiniDock} */ ({ edge: null, hidden: false })),
    onDock: async () => {},
    slide: async () => {},
    showMain: async () => {},
  };
