// Tickblock — Rust side: owns the history file, backups, import/export.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const DATA_FOLDER: &str = "Tickblock Data";
const KEEP_DAILY_BACKUPS: usize = 30;

// ---------- data model ----------

#[derive(Serialize, Deserialize, Clone, Debug)]
struct Day {
    count: u32,
    #[serde(default)]
    times: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    goal: Option<u32>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct Data {
    version: u32,
    goal: u32,
    sound: bool,
    pinned: bool,
    days: BTreeMap<String, Day>,
}

impl Default for Data {
    fn default() -> Self {
        Data { version: 1, goal: 10, sound: true, pinned: false, days: BTreeMap::new() }
    }
}

/// Lenient input shape: accepts our own files, hand-edited files and
/// `"2026-11-22": 7` shorthand. Unknown fields are ignored.
#[derive(Deserialize)]
struct RawData {
    goal: Option<f64>,
    sound: Option<bool>,
    pinned: Option<bool>,
    #[serde(default)]
    days: BTreeMap<String, RawDay>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum RawDay {
    Num(f64),
    Full {
        count: f64,
        #[serde(default)]
        times: Vec<String>,
        goal: Option<f64>,
    },
}

fn clamp_goal(g: f64) -> Option<u32> {
    if g.is_finite() && g >= 1.0 { Some(g.round().min(500.0) as u32) } else { None }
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

fn normalize(raw: RawData) -> Data {
    let mut d = Data::default();
    if let Some(g) = raw.goal.and_then(clamp_goal) { d.goal = g; }
    if let Some(s) = raw.sound { d.sound = s; }
    if let Some(p) = raw.pinned { d.pinned = p; }
    for (k, v) in raw.days {
        if !is_day_key(&k) { continue; }
        let (count, times, goal) = match v {
            RawDay::Num(n) => (n, Vec::new(), None),
            RawDay::Full { count, times, goal } => (count, times, goal.and_then(clamp_goal)),
        };
        if !count.is_finite() || count < 1.0 { continue; }
        d.days.insert(k, Day { count: count.round() as u32, times, goal });
    }
    d
}

fn parse_json(text: &str) -> Result<Data, String> {
    serde_json::from_str::<RawData>(text).map(normalize).map_err(|e| e.to_string())
}

/// CSV / spreadsheet import: any line that starts with a date and a number.
fn parse_csv(text: &str) -> Data {
    let mut d = Data::default();
    for line in text.lines() {
        let mut parts = line.split(|c| c == ',' || c == ';' || c == '\t');
        let date = parts.next().unwrap_or("").trim().trim_matches('"').replace('/', "-");
        let count: f64 = match parts.next().and_then(|c| c.trim().trim_matches('"').parse().ok()) {
            Some(c) => c,
            None => continue,
        };
        let goal = parts.next().and_then(|g| g.trim().parse::<f64>().ok()).and_then(clamp_goal);
        if is_day_key(&date) && count.is_finite() && count >= 1.0 {
            d.days.insert(date, Day { count: count.round() as u32, times: Vec::new(), goal });
        }
    }
    d
}

fn to_csv(d: &Data) -> String {
    let mut out = String::from("date,count,goal\n");
    for (k, v) in &d.days {
        out.push_str(&format!("{},{},{}\n", k, v.count, v.goal.unwrap_or(d.goal)));
    }
    out
}

// ---------- disk ----------

struct Store {
    dir: PathBuf,
    data: Mutex<Data>,
    warning: Mutex<Option<String>>,
    /// Set when history.json exists but could not be read at all — we then
    /// refuse to overwrite it so nothing is lost.
    read_only: bool,
}

impl Store {
    fn file(&self) -> PathBuf { self.dir.join("history.json") }
    fn backups(&self) -> PathBuf { self.dir.join("backups") }
}

fn unix_now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn write_atomic(path: &Path, data: &Data) -> Result<(), String> {
    let json = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn daily_backups(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.starts_with("history-") && n.ends_with(".json"))
                        .unwrap_or(false)
                })
                .collect()
        })
        .unwrap_or_default();
    v.sort(); // names are history-YYYY-MM-DD.json, so this is chronological
    v
}

fn load_from_disk(dir: &Path) -> (Data, Option<String>, bool) {
    let file = dir.join("history.json");
    let text = match fs::read_to_string(&file) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return (Data::default(), None, false),
        Err(e) => {
            return (
                Data::default(),
                Some(format!("Couldn't open history.json ({e}). Nothing will be saved until this is fixed.")),
                true,
            )
        }
    };
    match parse_json(&text) {
        Ok(d) => (d, None, false),
        Err(_) => {
            let aside = dir.join(format!("history.corrupt-{}.json", unix_now()));
            let _ = fs::copy(&file, &aside);
            let kept = aside.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
            if let Some(b) = daily_backups(&dir.join("backups")).pop() {
                if let Ok(d) = fs::read_to_string(&b).map_err(|e| e.to_string()).and_then(|t| parse_json(&t)) {
                    let name = b.file_name().and_then(|n| n.to_str()).unwrap_or("");
                    return (d, Some(format!("history.json was damaged — restored from {name}. The damaged file was kept as {kept}.")), false);
                }
            }
            (Data::default(), Some(format!("history.json was damaged and was kept as {kept}. Starting fresh.")), false)
        }
    }
}

// ---------- commands ----------

#[derive(Serialize)]
struct LoadResult {
    data: Data,
    #[serde(rename = "dataDir")]
    data_dir: String,
    warning: Option<String>,
}

/// Called once by the UI on start. `today` is the UI's local date (YYYY-MM-DD),
/// used to name the once-a-day backup snapshot.
#[tauri::command]
fn load(store: State<'_, Store>, today: String) -> Result<LoadResult, String> {
    let file = store.file();
    if is_day_key(&today) && !store.read_only && file.exists() {
        let backups = store.backups();
        let _ = fs::create_dir_all(&backups);
        let target = backups.join(format!("history-{today}.json"));
        if !target.exists() {
            let _ = fs::copy(&file, &target);
        }
        let all = daily_backups(&backups);
        if all.len() > KEEP_DAILY_BACKUPS {
            for old in &all[..all.len() - KEEP_DAILY_BACKUPS] {
                let _ = fs::remove_file(old);
            }
        }
    }
    Ok(LoadResult {
        data: store.data.lock().unwrap().clone(),
        data_dir: store.dir.to_string_lossy().into_owned(),
        warning: store.warning.lock().unwrap().take(),
    })
}

#[tauri::command]
fn save(store: State<'_, Store>, data: RawData) -> Result<(), String> {
    if store.read_only {
        return Err("history.json couldn't be opened, so changes aren't being saved.".into());
    }
    let clean = normalize(data);
    write_atomic(&store.file(), &clean)?;
    *store.data.lock().unwrap() = clean;
    Ok(())
}

#[tauri::command(async)]
fn export_data(app: tauri::AppHandle, store: State<'_, Store>, today: String) -> Result<Option<String>, String> {
    let name = format!("tickblock-history-{}.json", if is_day_key(&today) { today.as_str() } else { "export" });
    let picked = app
        .dialog()
        .file()
        .set_title("Export history")
        .set_file_name(&name)
        .add_filter("JSON backup", &["json"])
        .add_filter("CSV for spreadsheets", &["csv"])
        .blocking_save_file();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let data = store.data.lock().unwrap().clone();
    let is_csv = path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("csv")).unwrap_or(false);
    if is_csv {
        fs::write(&path, to_csv(&data)).map_err(|e| e.to_string())?;
    } else {
        write_atomic(&path, &data)?;
    }
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[derive(Serialize)]
struct ImportResult {
    data: Data,
    added: u32,
    updated: u32,
}

/// Merges another history file into ours. For a day present in both, the
/// higher count wins, so importing can never lower a number.
#[tauri::command(async)]
fn import_data(app: tauri::AppHandle, store: State<'_, Store>) -> Result<Option<ImportResult>, String> {
    if store.read_only {
        return Err("history.json couldn't be opened, so importing is disabled.".into());
    }
    let picked = app
        .dialog()
        .file()
        .set_title("Import history")
        .add_filter("History (JSON or CSV)", &["json", "csv"])
        .blocking_pick_file();
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let text = fs::read_to_string(&path).map_err(|e| format!("Couldn't read that file: {e}"))?;
    let is_csv = path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("csv")).unwrap_or(false);
    let incoming = if is_csv { parse_csv(&text) } else { parse_json(&text).map_err(|e| format!("That file isn't valid history JSON: {e}"))? };
    if incoming.days.is_empty() {
        return Err("No days found in that file.".into());
    }

    let file = store.file();
    if file.exists() {
        let _ = fs::create_dir_all(store.backups());
        fs::copy(&file, store.backups().join(format!("pre-import-{}.json", unix_now()))).map_err(|e| e.to_string())?;
    }

    let mut cur = store.data.lock().unwrap().clone();
    let (mut added, mut updated) = (0, 0);
    for (k, v) in incoming.days {
        match cur.days.get(&k) {
            None => { cur.days.insert(k, v); added += 1; }
            Some(c) if v.count > c.count => { cur.days.insert(k, v); updated += 1; }
            _ => {}
        }
    }
    write_atomic(&file, &cur)?;
    *store.data.lock().unwrap() = cur.clone();
    Ok(Some(ImportResult { data: cur, added, updated }))
}

#[tauri::command]
fn open_data_folder(store: State<'_, Store>) -> Result<(), String> {
    std::process::Command::new("explorer").arg(&store.dir).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_pinned(window: WebviewWindow, on: bool) -> Result<(), String> {
    window.set_always_on_top(on).map_err(|e| e.to_string())
}

#[tauri::command]
fn win_minimize(window: WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn win_close(window: WebviewWindow) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        // Must be the first plugin. A second launch (e.g. double-clicking the
        // shortcut again) focuses the running window instead of starting a copy
        // that would save its own state over this one's.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().document_dir()?.join(DATA_FOLDER);
            fs::create_dir_all(dir.join("backups"))?;
            let (data, warning, read_only) = load_from_disk(&dir);
            app.manage(Store { dir, data: Mutex::new(data), warning: Mutex::new(warning), read_only });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load,
            save,
            export_data,
            import_data,
            open_data_folder,
            set_pinned,
            win_minimize,
            win_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tickblock");
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn csv_import_reads_rows_and_skips_junk() {
        let d = parse_csv("date,count,goal\n2026-11-20,7,10\n\"2026/11/21\";3\n2026-13-01,5\nnot a row\n2026-11-22,0\n");
        assert_eq!(d.days.len(), 2);
        assert_eq!(d.days["2026-11-20"].count, 7);
        assert_eq!(d.days["2026-11-20"].goal, Some(10));
        assert_eq!(d.days["2026-11-21"].count, 3);
    }

    #[test]
    fn json_import_is_lenient_but_safe() {
        let d = parse_json(r#"{"goal": 12.4, "days": {"2026-11-20": 4, "2026-11-21": {"count": 2, "times": []}, "bad": 3, "2026-11-22": {"count": -1}}}"#).unwrap();
        assert_eq!(d.goal, 12);
        assert_eq!(d.days.len(), 2);
        assert_eq!(d.days["2026-11-20"].count, 4);
        assert!(parse_json("not json").is_err());
    }
}
