// Backend bridge: Tauri commands when running as the app, localStorage when
// src/ is opened in a normal browser (handy for design work).
import { defaultState } from './model.js';

function tauriApi(core) {
  const call = (cmd, args) => core.invoke(cmd, args);
  return {
    isPreview: false,
    load: (today) => call('load', { today }),
    save: (data) => call('save', { data }),
    exportData: (today) => call('export_data', { today }),
    importData: () => call('import_data'),
    openFolder: () => call('open_data_folder'),
    setPinned: (on) => call('set_pinned', { on }),
    minimize: () => call('win_minimize'),
    close: () => call('win_close'),
  };
}

function previewApi() {
  const KEY = 'tickblock-preview';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  return {
    isPreview: true,
    load: async () => ({ data: read() || defaultState(), dataDir: 'browser preview', warning: null }),
    save: async (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private mode */ } },
    exportData: async () => { throw new Error('Export works in the desktop app'); },
    importData: async () => { throw new Error('Import works in the desktop app'); },
    openFolder: async () => {},
    setPinned: async () => {},
    minimize: async () => {},
    close: async () => {},
  };
}

const core = window.__TAURI__ && window.__TAURI__.core;
export const api = core ? tauriApi(core) : previewApi();
