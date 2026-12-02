// Tickblock — Rust side: a small, safe storage layer. It reads and writes the
// history file as text, keeps backups, recovers a damaged file, shows file
// dialogs and controls the window (and hides the page while minimized).
// All rules about trackers live in JS (src/).
// focus.rs mirrors the focus timer onto the taskbar and ends it on time in the background;
// tray.rs is the tray icon (Show · Quit) and hiding the window into it.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod focus;
mod mini;
mod tray;

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const DATA_FOLDER: &str = "Tickblock Data";
const KEEP_DAILY_BACKUPS: usize = 30;
/// Oldest data format this build will write. Guards against saving something unexpected.
const MIN_SAVE_VERSION: u64 = 2;
const MAX_IMPORT_BYTES: u64 = 20 * 1024 * 1024;

struct Store {
    dir: PathBuf,
    /// Set when history.json exists but can't be read: then nothing may overwrite it.
    read_only: AtomicBool,
}

impl Store {
    fn file(&self) -> PathBuf { self.dir.join("history.json") }
    fn backups(&self) -> PathBuf { self.dir.join("backups") }
}

// ---------- helpers ----------

fn unix_now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// True only for real calendar dates in `YYYY-MM-DD` form (rejects `2026-13-45`, `2026-02-30`).
fn is_day_key(k: &str) -> bool {
    let b = k.as_bytes();
    let shape_ok = b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit());
    if !shape_ok {
        return false;
    }
    let num = |r: std::ops::Range<usize>| k[r].parse::<u32>().unwrap_or(0);
    let (y, m, d) = (num(0..4), num(5..7), num(8..10));
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let days_in_month = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    (1..=days_in_month).contains(&d)
}

/// Daily snapshots are named exactly `history-YYYY-MM-DD.json`; other backups
/// (`pre-import-…`, `pre-v2-…`) are never pruned.
fn is_daily_backup_name(name: &str) -> bool {
    name.len() == "history-YYYY-MM-DD.json".len()
        && name.starts_with("history-")
        && name.ends_with(".json")
        && is_day_key(&name[8..18])
}

/// Text the UI may save: a JSON object with a numeric `version` >= MIN_SAVE_VERSION.
fn check_saveable(text: &str) -> Result<(), String> {
    let v: serde_json::Value = serde_json::from_str(text).map_err(|e| format!("not valid JSON: {e}"))?;
    match v.get("version").and_then(|x| x.as_u64()) {
        Some(n) if n >= MIN_SAVE_VERSION => Ok(()),
        _ => Err(format!("refusing to save: data must have version >= {MIN_SAVE_VERSION}")),
    }
}

fn is_json(text: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(text).is_ok()
}

fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn daily_backups(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| p.file_name().and_then(|n| n.to_str()).map(is_daily_backup_name).unwrap_or(false))
                .collect()
        })
        .unwrap_or_default();
    v.sort(); // chronological, thanks to the date in the name
    v
}

fn file_name(p: &Path) -> String {
    p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string()
}

// ---------- commands ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadResult {
    /// File contents, or None when there's no history yet (or it couldn't be recovered).
    text: Option<String>,
    data_dir: String,
    warning: Option<String>,
    /// true = the file exists but can't be read; the UI must not save.
    read_only: bool,
}

/// Called once by the UI at start. `today` (the UI's local date) names the daily backup.
#[tauri::command]
fn load(store: State<'_, Store>, today: String) -> LoadResult {
    let file = store.file();
    let data_dir = store.dir.to_string_lossy().into_owned();
    let text = match fs::read_to_string(&file) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return LoadResult { text: None, data_dir, warning: None, read_only: false };
        }
        Err(e) => {
            store.read_only.store(true, Ordering::SeqCst);
            return LoadResult {
                text: None,
                data_dir,
                warning: Some(format!("Couldn't open history.json ({e}). Nothing will be saved until this is fixed.")),
                read_only: true,
            };
        }
    };

    if is_json(&text) {
        // Once-a-day snapshot of a good file; keep the newest KEEP_DAILY_BACKUPS.
        if is_day_key(&today) {
            let target = store.backups().join(format!("history-{today}.json"));
            if !target.exists() {
                let _ = fs::copy(&file, &target);
            }
            let all = daily_backups(&store.backups());
            if all.len() > KEEP_DAILY_BACKUPS {
                for old in &all[..all.len() - KEEP_DAILY_BACKUPS] {
                    let _ = fs::remove_file(old);
                }
            }
        }
        return LoadResult { text: Some(text), data_dir, warning: None, read_only: false };
    }

    // Damaged file: keep a copy, then fall back to the newest readable daily backup.
    let aside = store.dir.join(format!("history.corrupt-{}.json", unix_now()));
    let _ = fs::copy(&file, &aside);
    let kept = file_name(&aside);
    for b in daily_backups(&store.backups()).iter().rev() {
        if let Ok(t) = fs::read_to_string(b) {
            if is_json(&t) {
                return LoadResult {
                    text: Some(t),
                    data_dir,
                    warning: Some(format!("history.json was damaged — restored from {}. The damaged file was kept as {kept}.", file_name(b))),
                    read_only: false,
                };
            }
        }
    }
    LoadResult {
        text: None,
        data_dir,
        warning: Some(format!("history.json was damaged and was kept as {kept}. Starting fresh.")),
        read_only: false,
    }
}

#[tauri::command]
fn save(store: State<'_, Store>, text: String) -> Result<(), String> {
    if store.read_only.load(Ordering::SeqCst) {
        return Err("history.json couldn't be opened, so changes aren't being saved.".into());
    }
    check_saveable(&text)?;
    write_atomic(&store.file(), &text)
}

/// Copy the current history.json to `backups/<label>-<timestamp>.json` before a risky change.
/// Returns the backup's file name, or None if there was no file to back up.
#[tauri::command]
fn backup(store: State<'_, Store>, label: String) -> Result<Option<String>, String> {
    let file = store.file();
    if !file.exists() {
        return Ok(None);
    }
    let clean: String = label.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(32).collect();
    let label = if clean.is_empty() { "backup".to_string() } else { clean };
    fs::create_dir_all(store.backups()).map_err(|e| e.to_string())?;
    let target = store.backups().join(format!("{label}-{}.json", unix_now()));
    fs::copy(&file, &target).map_err(|e| format!("backup failed: {e}"))?;
    Ok(Some(file_name(&target)))
}

/// Save dialog offering JSON and CSV; writes whichever content matches the chosen extension.
#[tauri::command(async)]
fn export_data(app: tauri::AppHandle, file_name: String, json: String, csv: String) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Export history")
        .set_file_name(&file_name)
        .add_filter("JSON backup", &["json"])
        .add_filter("CSV for spreadsheets", &["csv"])
        .blocking_save_file();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let is_csv = path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("csv")).unwrap_or(false);
    fs::write(&path, if is_csv { csv } else { json }).map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[derive(Serialize)]
struct PickedFile {
    name: String,
    text: String,
}

/// Open dialog for JSON/CSV; returns the file's name and text for the UI to parse and merge.
#[tauri::command(async)]
fn pick_import_file(app: tauri::AppHandle) -> Result<Option<PickedFile>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Import history")
        .add_filter("History (JSON or CSV)", &["json", "csv"])
        .blocking_pick_file();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let size = fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > MAX_IMPORT_BYTES {
        return Err("That file is too big to be a history file.".into());
    }
    let text = fs::read_to_string(&path).map_err(|e| format!("Couldn't read that file: {e}"))?;
    Ok(Some(PickedFile { name: file_name(&path), text }))
}

#[tauri::command]
fn open_data_folder(store: State<'_, Store>) -> Result<(), String> {
    std::process::Command::new("explorer").arg(&store.dir).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_pinned(window: WebviewWindow, on: bool) -> Result<(), String> {
    window.set_always_on_top(on).map_err(|e| e.to_string())
}

/// The window's height is locked to the page's (see `fit_height`): min = max height, so the
/// bottom edge can't be dragged and the footer stays at the window's end. The width stays free.
const MIN_WIDTH: f64 = 364.0;
const MAX_WIDTH: u32 = 100_000;

fn lock_height(window: &WebviewWindow, h: u32) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let min_w = (MIN_WIDTH * scale).round() as u32;
    let _ = window.set_min_size(Some(tauri::PhysicalSize::new(min_w, h)));
    let _ = window.set_max_size(Some(tauri::PhysicalSize::new(MAX_WIDTH, h)));
}

fn unlock_height(window: &WebviewWindow) {
    let _ = window.set_max_size(None::<tauri::PhysicalSize<u32>>);
    let _ = window.set_min_size(Some(tauri::LogicalSize::new(MIN_WIDTH, 1.0)));
}

/// Make the window exactly `h` CSS px tall (the page's natural height) and lock it there.
/// Stops a running fold resize. Maximized / fullscreen windows are left alone.
#[tauri::command]
fn fit_height(window: WebviewWindow, h: f64) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return Ok(());
    }
    RESIZE_GEN.fetch_add(1, Ordering::Relaxed);
    RESIZE_TARGET.store(0, Ordering::Relaxed);
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let width = window.inner_size().map_err(|e| e.to_string())?.width;
    let to = (h * scale).ceil().max(1.0) as u32;
    unlock_height(&window);
    window.set_size(tauri::PhysicalSize::new(width, to)).map_err(|e| e.to_string())?;
    lock_height(&window, to);
    Ok(())
}

static RESIZE_GEN: AtomicU64 = AtomicU64::new(0);
/// Where a running resize is heading (physical px + 1; 0 = none running).
static RESIZE_TARGET: AtomicU64 = AtomicU64::new(0);
const RESIZE_STEP_MS: u64 = 12;

/// Height at step `i` of `steps` when going `from` → `to` (ease-out), whole px.
fn eased_height(from: f64, to: f64, i: u64, steps: u64) -> f64 {
    let t = i as f64 / steps.max(1) as f64;
    let e = 1.0 - (1.0 - t).powi(3);
    (from + (to - from) * e).round()
}

/// Folding the stat tiles: make the window `dy` CSS px taller (negative = shorter) in fine
/// steps over `ms` (0 = at once). The top edge stays put. Worked out in physical px from the
/// running resize's target (or the current height), so fold + unfold lands exactly where it
/// started, even mid-animation and at any display scale. A newer call stops a running one.
/// Maximized / fullscreen windows keep their size (only the row folds).
#[tauri::command]
fn animate_height(window: WebviewWindow, dy: f64, ms: u64) -> Result<(), String> {
    if window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false) {
        return Ok(());
    }
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let size = window.inner_size().map_err(|e| e.to_string())?;
    let (width, from) = (size.width, size.height as f64);
    let base = match RESIZE_TARGET.load(Ordering::Relaxed) {
        0 => from,
        t => (t - 1) as f64,
    };
    let to = (base + (dy * scale).round()).max(1.0);
    let gen = RESIZE_GEN.fetch_add(1, Ordering::Relaxed) + 1;
    unlock_height(&window);
    if ms == 0 {
        RESIZE_TARGET.store(0, Ordering::Relaxed);
        window.set_size(tauri::PhysicalSize::new(width, to as u32)).map_err(|e| e.to_string())?;
        lock_height(&window, to as u32);
        return Ok(());
    }
    RESIZE_TARGET.store(to as u64 + 1, Ordering::Relaxed);
    std::thread::spawn(move || {
        let steps = (ms / RESIZE_STEP_MS).max(1);
        for i in 1..=steps {
            if RESIZE_GEN.load(Ordering::Relaxed) != gen {
                return;
            }
            let h = eased_height(from, to, i, steps);
            let _ = window.set_size(tauri::PhysicalSize::new(width, h as u32));
            if i == steps {
                lock_height(&window, h as u32);
            }
            if i < steps {
                std::thread::sleep(std::time::Duration::from_millis(RESIZE_STEP_MS));
            }
        }
        let _ = RESIZE_TARGET.compare_exchange(to as u64 + 1, 0, Ordering::Relaxed, Ordering::Relaxed);
    });
    Ok(())
}

#[tauri::command]
fn win_minimize(window: WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn win_close(window: WebviewWindow) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

/// The X button set to "to tray": hide the window, keep running.
#[tauri::command]
fn win_hide(window: WebviewWindow) -> Result<(), String> {
    tray::hide(&window)
}

/// Bring the window back (SAVE +1 on the focus toast, when it needs the amount box).
#[tauri::command]
fn win_show(app: tauri::AppHandle) {
    tray::show_main(&app);
}

/// Quit in the tray menu, once the page has saved.
#[tauri::command]
fn win_quit(app: tauri::AppHandle) {
    app.exit(0);
}

static PAGE_SHOWN: AtomicBool = AtomicBool::new(true);

/// Tell WebView2 whether the page is in sight. wry never does, so a minimized window
/// kept painting (looping CSS animations, the focus well redrawn every 250 ms) at ~5% GPU.
/// Hidden, it stops painting, and the page's `visibilitychange` stops the JS tick;
/// focus.rs keeps time meanwhile. Shown again, the page catches up.
fn show_page(app: &tauri::AppHandle, shown: bool) {
    if PAGE_SHOWN.swap(shown, Ordering::Relaxed) == shown {
        return;
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.with_webview(move |page| unsafe {
            let _ = page.controller().SetIsVisible(shown);
        });
    }
}

/// Events of every window. The mini timer handles its own (mini.rs).
fn on_window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    if window.label() != "main" {
        return;
    }
    if matches!(event, tauri::WindowEvent::Destroyed) {
        mini::main_closed(window.app_handle());
    }
    sleep_when_minimized(window, event);
}

/// Minimized: hide the page. Restored: show it again.
fn sleep_when_minimized(window: &tauri::Window, event: &tauri::WindowEvent) {
    if !matches!(event, tauri::WindowEvent::Resized(_)) {
        return;
    }
    let minimized = window.is_minimized().unwrap_or(false);
    // Hidden into the tray but not minimized (the X button): a resize there changes nothing.
    if !minimized && !window.is_visible().unwrap_or(true) {
        return;
    }
    show_page(window.app_handle(), !minimized);
}

fn main() {
    tauri::Builder::default()
        // Must be the first plugin. A second launch (e.g. double-clicking the
        // shortcut again) focuses the running window instead of starting a copy
        // that would save its own state over this one's.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| tray::show_main(app)))
        .plugin(tauri_plugin_dialog::init())
        .on_window_event(on_window_event)
        .setup(|app| {
            let dir = app.path().document_dir()?.join(DATA_FOLDER);
            fs::create_dir_all(dir.join("backups"))?;
            app.manage(Store { dir, read_only: AtomicBool::new(false) });
            app.manage(focus::start(app.handle().clone()));
            tray::build(app.handle())?;
            app.manage(mini::start(app.handle()));
            mini::restore(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load,
            save,
            backup,
            export_data,
            pick_import_file,
            open_data_folder,
            set_pinned,
            animate_height,
            fit_height,
            win_minimize,
            win_close,
            win_hide,
            win_show,
            win_quit,
            focus::timer_sync,
            mini::mini_open,
            mini::mini_close,
            mini::mini_is_open,
            mini::mini_get_opacity,
            mini::mini_set_opacity,
            mini::mini_get_dock,
            mini::mini_slide,
            mini::mini_show_main
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tickblock");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_height_eases_out_and_lands_exactly() {
        assert_eq!(eased_height(740.0, 644.0, 0, 13), 740.0);
        assert_eq!(eased_height(740.0, 644.0, 13, 13), 644.0);
        assert_eq!(eased_height(644.0, 740.0, 13, 13), 740.0);
        // ease-out: the first step moves further than the last one
        let first = 740.0 - eased_height(740.0, 644.0, 1, 13);
        let last = eased_height(740.0, 644.0, 12, 13) - 644.0;
        assert!(first > last);
        assert_eq!(eased_height(740.0, 644.0, 1, 0), 644.0); // no steps = straight there
    }

    #[test]
    fn day_keys_must_be_real_dates() {
        assert!(is_day_key("2026-11-22"));
        assert!(is_day_key("2024-02-29")); // leap year
        assert!(!is_day_key("2026-02-29"));
        assert!(!is_day_key("2026-13-01"));
        assert!(!is_day_key("2026-04-31"));
        assert!(!is_day_key("2026-11-00"));
        assert!(!is_day_key("2026-1-22"));
        assert!(!is_day_key("22-11-2026"));
    }

    #[test]
    fn only_dated_snapshots_count_as_daily_backups() {
        assert!(is_daily_backup_name("history-2026-11-22.json"));
        assert!(!is_daily_backup_name("pre-v2-1795372013.json"));
        assert!(!is_daily_backup_name("pre-import-1795372013.json"));
        assert!(!is_daily_backup_name("history-2026-13-01.json"));
        assert!(!is_daily_backup_name("history-2026-11-22.json.tmp"));
    }

    #[test]
    fn only_current_format_json_can_be_saved() {
        assert!(check_saveable(r#"{"version": 2, "trackers": []}"#).is_ok());
        assert!(check_saveable(r#"{"version": 3}"#).is_ok());
        assert!(check_saveable(r#"{"version": 1, "days": {}}"#).is_err());
        assert!(check_saveable(r#"{"goal": 10}"#).is_err());
        assert!(check_saveable(r#"[1, 2]"#).is_err());
        assert!(check_saveable("not json").is_err());
    }
}
