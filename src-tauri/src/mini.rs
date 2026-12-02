// Mini timer: a small always-on-top window (label "mini", src/mini.html) that shows the
// focus session. It's only a view: the main page sends it what to show (`mini-view`) and
// runs its buttons (`mini-action`); both are plain events between the two pages. This
// file only builds, places and remembers the window.
//
// mini.json in the app config folder holds { open, x, y, opacity } (x/y in physical px, outer
// position; opacity in % of the resting look, the wheel sets it, see stepOpacity in miniview.js).
// It's window state, not tracker data, so it stays out of the Documents data folder.
// `open` is cleared only when the user closes the mini window, not when the app quits,
// so it comes back on the next launch.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

pub const LABEL: &str = "mini";
/// Size in CSS px.
const WIDTH: f64 = 200.0;
const HEIGHT: f64 = 56.0;
/// Gap to the work area's top-right corner on first open (or when the saved spot is off-screen), CSS px.
const MARGIN: f64 = 24.0;
/// Moves are saved this long after the window stops moving.
const SAVE_DELAY_MS: u64 = 300;

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub struct Saved {
    pub open: bool,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub opacity: Option<u8>,
}

/// Resting opacity in %: 20–100, 100 when unset.
pub fn clamp_opacity(pct: Option<u8>) -> u8 {
    pct.unwrap_or(100).clamp(20, 100)
}

/// Managed state: what mini.json holds.
pub struct MiniState(Mutex<Saved>);

static MOVE_GEN: AtomicU64 = AtomicU64::new(0);

/// A screen rectangle in physical px.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl Rect {
    fn intersects(&self, o: &Rect) -> bool {
        self.x < o.x + o.w && o.x < self.x + self.w && self.y < o.y + o.h && o.y < self.y + self.h
    }
}

/// Keep `pos` (top-left of a `w`×`h` window) fully inside `area` where it fits.
fn clamp_into(area: &Rect, x: i32, y: i32, w: i32, h: i32) -> (i32, i32) {
    let cx = if w >= area.w { area.x } else { x.clamp(area.x, area.x + area.w - w) };
    let cy = if h >= area.h { area.y } else { y.clamp(area.y, area.y + area.h - h) };
    (cx, cy)
}

/// Near the top-right corner of `area`, `margin` px in.
fn corner_of(area: &Rect, w: i32, margin: i32) -> (i32, i32) {
    clamp_into(area, area.x + area.w - w - margin, area.y + margin, w, 0)
}

/// Where to put the window: the saved spot if it's still (partly) on a monitor's work area
/// (pulled fully onto that area), else near the top-right of the primary one. `areas` are
/// the monitors' work areas, primary first.
pub fn safe_position(areas: &[Rect], saved: Option<(i32, i32)>, w: i32, h: i32, margin: i32) -> (i32, i32) {
    if let Some((x, y)) = saved {
        let me = Rect { x, y, w, h };
        if let Some(a) = areas.iter().find(|a| a.intersects(&me)) {
            return clamp_into(a, x, y, w, h);
        }
    }
    match areas.first() {
        Some(a) => corner_of(a, w, margin),
        None => (margin, margin),
    }
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("mini.json"))
}

fn read(app: &AppHandle) -> Saved {
    file(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn write(app: &AppHandle, s: &Saved) -> Result<(), String> {
    let path = file(app).ok_or("no config folder")?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string(s).map_err(|e| e.to_string())?;
    fs::write(path, text).map_err(|e| e.to_string())
}

/// Change the saved state and write it out.
fn update(app: &AppHandle, f: impl FnOnce(&mut Saved)) -> Result<(), String> {
    let state = app.state::<MiniState>();
    let snapshot = {
        let mut s = state.0.lock().map_err(|e| e.to_string())?;
        f(&mut s);
        *s
    };
    write(app, &snapshot)
}

/// Monitors' work areas (the screen minus the taskbar), primary first.
fn work_areas(app: &AppHandle) -> Vec<Rect> {
    let primary = app.primary_monitor().ok().flatten().map(|m| *m.position());
    let mut areas: Vec<(bool, Rect)> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let wa = m.work_area();
            let r = Rect { x: wa.position.x, y: wa.position.y, w: wa.size.width as i32, h: wa.size.height as i32 };
            (Some(*m.position()) == primary, r)
        })
        .collect();
    areas.sort_by_key(|(is_primary, _)| !is_primary);
    areas.into_iter().map(|(_, r)| r).collect()
}

/// Keep it out of Alt-Tab (skip_taskbar only takes it off the taskbar). tao rewrites the
/// extended style whenever its window flags change (show, on top…), so call this after those.
#[cfg(windows)]
fn hide_from_alt_tab(w: &WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW};
    let Ok(h) = w.hwnd() else { return };
    let hwnd = HWND(h.0 as _);
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let style = (style | WS_EX_TOOLWINDOW.0 as isize) & !(WS_EX_APPWINDOW.0 as isize);
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style);
    }
}

/// On top again (Windows sometimes drops it), then the style tao just rewrote.
fn keep_on_top(w: &WebviewWindow) {
    let _ = w.set_always_on_top(true);
    hide_from_alt_tab(w);
}

#[cfg(not(windows))]
fn hide_from_alt_tab(_w: &WebviewWindow) {}

/// Build the window (hidden), put it in place, then show it.
fn build(app: &AppHandle) -> Result<(), String> {
    let w = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("mini.html".into()))
        .title("Tickblock mini")
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .shadow(false) // square corners, no frame
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .transparent(true) // the page fades itself (mini.css), the desktop shows through
        .background_color(tauri::window::Color(0, 0, 0, 0))
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;

    let scale = w.scale_factor().unwrap_or(1.0);
    let size = w.outer_size().map_err(|e| e.to_string())?;
    let saved = *app.state::<MiniState>().0.lock().map_err(|e| e.to_string())?;
    let spot = saved.x.zip(saved.y);
    let (x, y) = safe_position(&work_areas(app), spot, size.width as i32, size.height as i32, (MARGIN * scale).round() as i32);
    let _ = w.set_position(PhysicalPosition::new(x, y));

    let handle = app.clone();
    let win = w.clone();
    w.on_window_event(move |e| match e {
        WindowEvent::Moved(p) => remember_spot(&handle, p.x, p.y),
        // Windows can drop "on top" (after a fullscreen app, for example): ask again.
        WindowEvent::Focused(false) => keep_on_top(&win),
        // Closed some other way than the menu (Alt+F4): forget it's open, tell the page.
        WindowEvent::CloseRequested { .. } => {
            let _ = update(&handle, |s| s.open = false);
            let _ = handle.emit("mini-closed", ());
        }
        _ => {}
    });
    w.show().map_err(|e| e.to_string())?;
    hide_from_alt_tab(&w);
    Ok(())
}

/// Save where the window was moved to, once it has stopped moving for a moment.
fn remember_spot(app: &AppHandle, x: i32, y: i32) {
    if let Ok(mut s) = app.state::<MiniState>().0.lock() {
        s.x = Some(x);
        s.y = Some(y);
    }
    let gen = MOVE_GEN.fetch_add(1, Ordering::Relaxed) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(SAVE_DELAY_MS));
        if MOVE_GEN.load(Ordering::Relaxed) == gen {
            let _ = update(&app, |_| {});
        }
    });
}

/// ≡ MINI on: open the window (or bring it forward if it's already open). Async: building
/// a window inside a sync command deadlocks on Windows.
#[tauri::command]
pub async fn mini_open(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        keep_on_top(&w);
    } else {
        build(&app)?;
    }
    update(&app, |s| s.open = true)
}

/// ≡ MINI off: close it and remember that.
#[tauri::command]
pub fn mini_close(app: AppHandle) -> Result<(), String> {
    update(&app, |s| s.open = false)?;
    if let Some(w) = app.get_webview_window(LABEL) {
        w.destroy().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The mini page asks for its saved opacity on load (%).
#[tauri::command]
pub fn mini_get_opacity(app: AppHandle) -> u8 {
    clamp_opacity(app.state::<MiniState>().0.lock().ok().and_then(|s| s.opacity))
}

/// The wheel changed it: remember it.
#[tauri::command]
pub fn mini_set_opacity(app: AppHandle, pct: u8) -> Result<(), String> {
    update(&app, |s| s.opacity = Some(clamp_opacity(Some(pct))))
}

#[tauri::command]
pub fn mini_is_open(app: AppHandle) -> bool {
    app.get_webview_window(LABEL).is_some()
}

/// On launch: load mini.json (manage the returned state, then call restore()).
pub fn start(app: &AppHandle) -> MiniState {
    MiniState(Mutex::new(read(app)))
}

/// On launch, once the state is managed: reopen the window if it was open.
pub fn restore(app: &AppHandle) {
    let open = app.state::<MiniState>().0.lock().map(|s| s.open).unwrap_or(false);
    if open {
        if let Err(e) = build(app) {
            eprintln!("mini timer: {e}");
        }
    }
}

/// The main window is gone (X set to QUIT): close the mini window too, or the app would
/// keep running with only it. `open` stays as it was, so it comes back next launch.
pub fn main_closed(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAIN: Rect = Rect { x: 0, y: 0, w: 1920, h: 1040 }; // 1080 minus the taskbar
    const LEFT: Rect = Rect { x: -1280, y: 200, w: 1280, h: 984 };

    #[test]
    fn first_open_goes_top_right() {
        assert_eq!(safe_position(&[MAIN], None, 200, 56, 24), (1920 - 200 - 24, 24));
        assert_eq!(safe_position(&[], None, 200, 56, 24), (24, 24));
    }

    #[test]
    fn keeps_a_spot_on_any_monitor() {
        assert_eq!(safe_position(&[MAIN, LEFT], Some((500, 300)), 200, 56, 24), (500, 300));
        assert_eq!(safe_position(&[MAIN, LEFT], Some((-900, 400)), 200, 56, 24), (-900, 400));
    }

    #[test]
    fn pulls_a_half_hidden_window_back_in() {
        // dragged past the right edge, or below the taskbar
        assert_eq!(safe_position(&[MAIN], Some((1850, 100)), 200, 56, 24), (1720, 100));
        assert_eq!(safe_position(&[MAIN], Some((300, 1030)), 200, 56, 24), (300, 984));
        // sticking out of the left monitor's top
        assert_eq!(safe_position(&[MAIN, LEFT], Some((-600, 180)), 200, 56, 24), (-600, 200));
    }

    #[test]
    fn a_vanished_monitor_falls_back_to_the_primary() {
        assert_eq!(safe_position(&[MAIN], Some((-900, 400)), 200, 56, 24), (1696, 24));
        assert_eq!(safe_position(&[MAIN], Some((5000, 5000)), 200, 56, 24), (1696, 24));
    }

    #[test]
    fn saved_state_reads_old_or_partial_files() {
        let s: Saved = serde_json::from_str(r#"{"open":true}"#).unwrap();
        assert_eq!(s, Saved { open: true, x: None, y: None, opacity: None });
        let s: Saved = serde_json::from_str(r#"{"open":false,"x":-5,"y":10,"extra":1}"#).unwrap();
        assert_eq!((s.x, s.y), (Some(-5), Some(10)));
    }

    #[test]
    fn opacity_defaults_to_solid_and_stays_in_range() {
        assert_eq!(clamp_opacity(None), 100);
        assert_eq!(clamp_opacity(Some(60)), 60);
        assert_eq!(clamp_opacity(Some(0)), 20);
        assert_eq!(clamp_opacity(Some(250)), 100);
    }
}
