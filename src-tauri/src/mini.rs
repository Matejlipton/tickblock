// Mini timer: a small always-on-top window (label "mini", src/mini.html) that shows the
// focus session. It's only a view: the main page sends it what to show (`mini-view`) and
// runs its buttons (`mini-action`); both are plain events between the two pages. This
// file only builds, places and remembers the window.
//
// mini.json in the app config folder holds { open, x, y, opacity, dock } (x/y in physical px, outer
// position; opacity in % of the resting look, the wheel sets it, see stepOpacity in miniview.js).
// It's window state, not tracker data, so it stays out of the Documents data folder.
// `open` is cleared only when the user closes the mini window, not when the app quits,
// so it comes back on the next launch.
//
// Edge docking: dropped at (or past) the top, left or right edge of a screen, the window
// snaps to it (`dock` in mini.json, x/y = the docked spot) and slides under the edge until
// only STRIP px show (the page draws just its progress bar there, `mini-dock` event).
// Hovering the strip slides it out (`mini_slide`); a watcher thread, alive only while it's
// docked and out, slides it back in once the cursor has been away HIDE_DELAY_MS. Dropping it
// at an edge hides it straight away, so it's clear that it docked. An edge
// with a taskbar or another monitor next to it doesn't dock.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

pub const LABEL: &str = "mini";
/// Size in CSS px.
const WIDTH: f64 = 200.0;
const HEIGHT: f64 = 64.0;
/// Gap to the work area's top-right corner on first open (or when the saved spot is off-screen), CSS px.
const MARGIN: f64 = 24.0;
/// Moves are saved this long after the window stops moving.
const SAVE_DELAY_MS: u64 = 300;
/// Dropped this close to a free edge (CSS px), it docks.
const DOCK_SNAP: f64 = 8.0;
/// What stays on screen while docked and hidden: the progress bar (CSS px).
const STRIP: f64 = 4.0;
/// The drag counts as over once the window has stood still this long, buttons up.
const SETTLE_MS: u64 = 80;
/// Docked and out: slides back in once the cursor has been away this long.
const HIDE_DELAY_MS: u64 = 300;
/// One slide: this many steps over SLIDE_MS (ease-out).
const SLIDE_STEPS: u32 = 10;
const SLIDE_MS: u64 = 150;

/// The screen edge the window is docked to.
#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Edge {
    Top,
    Left,
    Right,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub struct Saved {
    pub open: bool,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub opacity: Option<u8>,
    pub dock: Option<Edge>,
}

/// What the page is told (`mini-dock`, `mini_get_dock`).
#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
pub struct DockView {
    pub edge: Option<Edge>,
    pub hidden: bool,
}

/// Resting opacity in %: 20–100, 100 when unset.
pub fn clamp_opacity(pct: Option<u8>) -> u8 {
    pct.unwrap_or(100).clamp(20, 100)
}

/// Managed state: what mini.json holds.
pub struct MiniState(Mutex<Saved>);

/// When the user last moved the window (ms since START).
static LAST_MOVE: AtomicU64 = AtomicU64::new(0);
/// The thread that waits for a move to end (save + dock) is running.
static AFTER_MOVE: AtomicBool = AtomicBool::new(false);
/// Bumped on every slide: a running slide that sees a newer one stops.
static SLIDE_GEN: AtomicU64 = AtomicU64::new(0);
/// Docked and slid in (only the strip shows).
static HIDDEN: AtomicBool = AtomicBool::new(false);
/// The auto-hide watcher thread is running.
static WATCHING: AtomicBool = AtomicBool::new(false);
/// Moves before this time (ms since START) are our own (snap / slide), not the user's.
static QUIET_UNTIL: AtomicU64 = AtomicU64::new(0);
static START: OnceLock<Instant> = OnceLock::new();

fn now_ms() -> u64 {
    START.get_or_init(Instant::now).elapsed().as_millis() as u64
}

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
    fn overlap(&self, o: &Rect) -> i64 {
        let w = (self.x + self.w).min(o.x + o.w) - self.x.max(o.x);
        let h = (self.y + self.h).min(o.y + o.h) - self.y.max(o.y);
        if w > 0 && h > 0 { w as i64 * h as i64 } else { 0 }
    }
    fn contains(&self, px: i32, py: i32) -> bool {
        px >= self.x && px < self.x + self.w && py >= self.y && py < self.y + self.h
    }
}

/// A monitor: its whole screen and its work area (the screen minus the taskbar), physical px.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Monitor {
    pub bounds: Rect,
    pub work: Rect,
}

/// Which edge a window at `win` docks to, and on which monitor: the monitor it's mostly on,
/// an edge it's at, past, or within `snap` px of (top first, then left, then right). The
/// bottom never docks. An edge only counts when it's free: no taskbar on it (work area
/// reaches the screen edge) and no other monitor right behind it.
pub fn dock_edge(mons: &[Monitor], win: Rect, snap: i32) -> Option<(Edge, Monitor)> {
    let m = *mons.iter().filter(|m| m.bounds.overlap(&win) > 0).max_by_key(|m| m.bounds.overlap(&win))?;
    let b = m.bounds;
    let free = |behind: Rect| !mons.iter().any(|o| o.bounds != b && o.bounds.intersects(&behind));
    let top = win.y <= b.y + snap
        && m.work.y == b.y
        && free(Rect { x: win.x, y: b.y - win.h, w: win.w, h: win.h });
    let left = win.x <= b.x + snap
        && m.work.x == b.x
        && free(Rect { x: b.x - win.w, y: win.y, w: win.w, h: win.h });
    let right = win.x + win.w >= b.x + b.w - snap
        && m.work.x + m.work.w == b.x + b.w
        && free(Rect { x: b.x + b.w, y: win.y, w: win.w, h: win.h });
    let edge = if top { Edge::Top } else if left { Edge::Left } else if right { Edge::Right } else { return None };
    Some((edge, m))
}

/// Docked to `edge` of `m` near (x, y): where it sits when out (flush with the edge, the
/// other axis kept inside the work area) and when hidden (only `strip` px on screen).
pub fn dock_positions(m: &Monitor, edge: Edge, x: i32, y: i32, w: i32, h: i32, strip: i32) -> ((i32, i32), (i32, i32)) {
    let (b, a) = (m.bounds, m.work);
    let (cx, cy) = clamp_into(&a, x, y, w, h);
    match edge {
        Edge::Top => ((cx, b.y), (cx, b.y - h + strip)),
        Edge::Left => ((b.x, cy), (b.x - w + strip, cy)),
        Edge::Right => ((b.x + b.w - w, cy), (b.x + b.w - strip, cy)),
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

/// The monitors (screen + work area), primary first.
fn monitors(app: &AppHandle) -> Vec<Monitor> {
    let primary = app.primary_monitor().ok().flatten().map(|m| *m.position());
    let mut mons: Vec<(bool, Monitor)> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let wa = m.work_area();
            let work = Rect { x: wa.position.x, y: wa.position.y, w: wa.size.width as i32, h: wa.size.height as i32 };
            let bounds = Rect { x: m.position().x, y: m.position().y, w: m.size().width as i32, h: m.size().height as i32 };
            (Some(*m.position()) == primary, Monitor { bounds, work })
        })
        .collect();
    mons.sort_by_key(|(is_primary, _)| !is_primary);
    mons.into_iter().map(|(_, m)| m).collect()
}

/// Monitors' work areas (the screen minus the taskbar), primary first.
fn work_areas(app: &AppHandle) -> Vec<Rect> {
    monitors(app).into_iter().map(|m| m.work).collect()
}

/// A mouse button is held (a drag still going on).
#[cfg(windows)]
fn button_down() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
    unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) < 0 || GetAsyncKeyState(VK_RBUTTON.0 as i32) < 0 }
}
#[cfg(not(windows))]
fn button_down() -> bool {
    false
}

/// The cursor, physical px.
#[cfg(windows)]
fn cursor() -> Option<(i32, i32)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut p = POINT::default();
    unsafe { GetCursorPos(&mut p).ok()? };
    Some((p.x, p.y))
}
#[cfg(not(windows))]
fn cursor() -> Option<(i32, i32)> {
    None
}

/// The window's outer rect, physical px.
fn rect_of(w: &WebviewWindow) -> Option<Rect> {
    let p = w.outer_position().ok()?;
    let s = w.outer_size().ok()?;
    Some(Rect { x: p.x, y: p.y, w: s.width as i32, h: s.height as i32 })
}

/// CSS px → physical px for this window.
fn px(w: &WebviewWindow, css: f64) -> i32 {
    (css * w.scale_factor().unwrap_or(1.0)).round() as i32
}

/// Move the window ourselves: the Moved events this causes aren't a user drag.
fn place(w: &WebviewWindow, x: i32, y: i32) {
    QUIET_UNTIL.store(now_ms() + 250, Ordering::Relaxed);
    let _ = w.set_position(PhysicalPosition::new(x, y));
}

fn saved_dock(app: &AppHandle) -> Option<Edge> {
    app.state::<MiniState>().0.lock().ok().and_then(|s| s.dock)
}

fn dock_view(app: &AppHandle) -> DockView {
    let edge = saved_dock(app);
    DockView { edge, hidden: edge.is_some() && HIDDEN.load(Ordering::Relaxed) }
}

fn tell_dock(app: &AppHandle) {
    let _ = app.emit("mini-dock", dock_view(app));
}

/// The docked spot's (out, hidden) positions, if the saved dock still works where the
/// window is now saved (monitors may have changed).
fn docked_spots(app: &AppHandle, w: &WebviewWindow) -> Option<((i32, i32), (i32, i32))> {
    let s = *app.state::<MiniState>().0.lock().ok()?;
    let (edge, x, y) = (s.dock?, s.x?, s.y?);
    let size = w.outer_size().ok()?;
    let (ww, wh) = (size.width as i32, size.height as i32);
    let (found, m) = dock_edge(&monitors(app), Rect { x, y, w: ww, h: wh }, px(w, DOCK_SNAP))?;
    (found == edge).then(|| dock_positions(&m, edge, x, y, ww, wh, px(w, STRIP)))
}

/// The drag is over: at a free edge → snap to it, dock and slide under it; elsewhere → undock.
fn settle(app: &AppHandle) {
    let Some(w) = app.get_webview_window(LABEL) else { return };
    let Some(r) = rect_of(&w) else { return };
    let was = saved_dock(app);
    match dock_edge(&monitors(app), r, px(&w, DOCK_SNAP)) {
        Some((edge, m)) => {
            let ((x, y), _) = dock_positions(&m, edge, r.x, r.y, r.w, r.h, px(&w, STRIP));
            place(&w, x, y);
            HIDDEN.store(false, Ordering::Relaxed);
            let _ = update(app, |s| {
                s.dock = Some(edge);
                s.x = Some(x);
                s.y = Some(y);
            });
            // Slide under the edge at once, so docking is seen to happen.
            slide(app, false, false);
        }
        None if was.is_some() => {
            HIDDEN.store(false, Ordering::Relaxed);
            let _ = update(app, |s| s.dock = None);
            tell_dock(app);
        }
        None => {}
    }
}

/// Slide the docked window out (`out`) or back under its edge. `instant` = no animation
/// (reduced motion).
fn slide(app: &AppHandle, out: bool, instant: bool) {
    let Some(w) = app.get_webview_window(LABEL) else { return };
    let Some((shown, hidden)) = docked_spots(app, &w) else { return };
    if HIDDEN.load(Ordering::Relaxed) == !out {
        // already there (or on the way): only make sure the watcher runs
        if out {
            watch(app);
        }
        return;
    }
    HIDDEN.store(!out, Ordering::Relaxed);
    tell_dock(app);
    let (tx, ty) = if out { shown } else { hidden };
    let gen = SLIDE_GEN.fetch_add(1, Ordering::Relaxed) + 1;
    let from = w.outer_position().map(|p| (p.x, p.y)).unwrap_or((tx, ty));
    if out {
        keep_on_top(&w);
    }
    std::thread::spawn(move || {
        let steps = if instant { 1 } else { SLIDE_STEPS };
        for i in 1..=steps {
            if SLIDE_GEN.load(Ordering::Relaxed) != gen {
                return;
            }
            let t = i as f64 / steps as f64;
            let e = 1.0 - (1.0 - t).powi(3); // ease-out
            let x = from.0 + ((tx - from.0) as f64 * e).round() as i32;
            let y = from.1 + ((ty - from.1) as f64 * e).round() as i32;
            place(&w, x, y);
            if i < steps {
                std::thread::sleep(Duration::from_millis(SLIDE_MS / steps as u64));
            }
        }
    });
    if out {
        watch(app);
    }
}

/// While docked and out: slide back in once the cursor has been off the window for
/// HIDE_DELAY_MS (not while a button is held). One thread at most; it ends when the window
/// hides, undocks or closes.
fn watch(app: &AppHandle) {
    if WATCHING.swap(true, Ordering::Relaxed) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let mut away_since: Option<Instant> = None;
        loop {
            std::thread::sleep(Duration::from_millis(50));
            let docked = saved_dock(&app).is_some();
            let Some(w) = app.get_webview_window(LABEL) else { break };
            if !docked || HIDDEN.load(Ordering::Relaxed) {
                break;
            }
            let over = match (cursor(), rect_of(&w)) {
                (Some((cx, cy)), Some(r)) => r.contains(cx, cy),
                _ => true,
            };
            if over || button_down() {
                away_since = None;
            } else if away_since.get_or_insert_with(Instant::now).elapsed() >= Duration::from_millis(HIDE_DELAY_MS) {
                WATCHING.store(false, Ordering::Relaxed);
                slide(&app, false, false);
                return;
            }
        }
        WATCHING.store(false, Ordering::Relaxed);
    });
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

    // Docked last time (and that edge is still free): back under it. Else the usual spot.
    if let Some((_, (hx, hy))) = docked_spots(app, &w) {
        HIDDEN.store(true, Ordering::Relaxed);
        place(&w, hx, hy);
    } else {
        HIDDEN.store(false, Ordering::Relaxed);
        if saved_dock(app).is_some() {
            update(app, |s| s.dock = None)?;
        }
        let size = w.outer_size().map_err(|e| e.to_string())?;
        let saved = *app.state::<MiniState>().0.lock().map_err(|e| e.to_string())?;
        let spot = saved.x.zip(saved.y);
        let (x, y) = safe_position(&work_areas(app), spot, size.width as i32, size.height as i32, px(&w, MARGIN));
        place(&w, x, y);
    }

    let handle = app.clone();
    let win = w.clone();
    w.on_window_event(move |e| match e {
        // Our own snaps and slides move it too; only the user's moves are saved / docked.
        // Minimized anyway (it has no minimize button, but Windows can still do it): Windows
        // parks it as a 160×28 strip at the bottom-left, which isn't a drag (it would dock
        // to the left edge there). Ignore that move and bring it back.
        WindowEvent::Moved(_) if win.is_minimized().unwrap_or(false) => {}
        WindowEvent::Resized(_) if win.is_minimized().unwrap_or(false) => {
            QUIET_UNTIL.store(now_ms() + 250, Ordering::Relaxed); // back where it was: not a user move
            let _ = win.unminimize();
            keep_on_top(&win);
        }
        WindowEvent::Moved(p) if now_ms() >= QUIET_UNTIL.load(Ordering::Relaxed) => {
            moved(&handle, p.x, p.y);
        }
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

/// The user moved the window: remember the spot, then (one thread per drag, not per Moved
/// event) save it once the window stands still SAVE_DELAY_MS, and dock / undock once it has
/// stood still SETTLE_MS with the buttons up.
fn moved(app: &AppHandle, x: i32, y: i32) {
    if let Ok(mut s) = app.state::<MiniState>().0.lock() {
        s.x = Some(x);
        s.y = Some(y);
    }
    LAST_MOVE.store(now_ms(), Ordering::Relaxed);
    if AFTER_MOVE.swap(true, Ordering::AcqRel) {
        return; // the running thread sees this move
    }
    let app = app.clone();
    std::thread::spawn(move || {
        // the last move each step was done for
        let (mut settled, mut saved) = (None, None);
        loop {
            std::thread::sleep(Duration::from_millis(40));
            let last = LAST_MOVE.load(Ordering::Relaxed);
            let still = now_ms().saturating_sub(last);
            if settled != Some(last) && still >= SETTLE_MS && !button_down() {
                settle(&app);
                settled = Some(last);
            }
            if saved != Some(last) && still >= SAVE_DELAY_MS {
                let _ = update(&app, |_| {});
                saved = Some(last);
            }
            if settled == Some(last) && saved == Some(last) {
                AFTER_MOVE.store(false, Ordering::Release);
                // A move that came in just now saw the flag still set and left it to us.
                if LAST_MOVE.load(Ordering::Relaxed) == last || AFTER_MOVE.swap(true, Ordering::AcqRel) {
                    return;
                }
            }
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
    update(&app, |s| s.open = true)?;
    // Docked under an edge: show it, so it's clear it opened (it hides again on its own).
    if HIDDEN.load(Ordering::Relaxed) {
        slide(&app, true, false);
    }
    Ok(())
}

/// The page asks where it's docked on load (later changes come as `mini-dock`).
#[tauri::command]
pub fn mini_get_dock(app: AppHandle) -> DockView {
    dock_view(&app)
}

/// The page: the cursor is on the strip, slide out (`instant` = reduced motion).
#[tauri::command]
pub fn mini_slide(app: AppHandle, out: bool, instant: bool) {
    slide(&app, out, instant);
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

/// ■ or a double-click: bring the main window up. Asked by the mini page itself, while
/// Windows still lets this app take the foreground (the click just went to it), and
/// without waiting for the main page, which sleeps while minimized.
#[tauri::command]
pub fn mini_show_main(app: AppHandle) {
    crate::tray::show_main(&app);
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
        assert_eq!(s, Saved { open: true, x: None, y: None, opacity: None, dock: None });
        let s: Saved = serde_json::from_str(r#"{"open":false,"x":-5,"y":10,"extra":1}"#).unwrap();
        assert_eq!((s.x, s.y), (Some(-5), Some(10)));
    }

    const BIG: Monitor = Monitor { bounds: Rect { x: 0, y: 0, w: 1920, h: 1080 }, work: Rect { x: 0, y: 0, w: 1920, h: 1040 } };
    const WIN: (i32, i32) = (200, 56);
    fn at(x: i32, y: i32) -> Rect {
        Rect { x, y, w: WIN.0, h: WIN.1 }
    }
    fn edge(mons: &[Monitor], x: i32, y: i32) -> Option<Edge> {
        dock_edge(mons, at(x, y), 8).map(|(e, _)| e)
    }

    #[test]
    fn docks_at_top_left_and_right() {
        assert_eq!(edge(&[BIG], 800, 0), Some(Edge::Top));
        assert_eq!(edge(&[BIG], 800, 8), Some(Edge::Top));
        assert_eq!(edge(&[BIG], 800, -30), Some(Edge::Top)); // dragged past it
        assert_eq!(edge(&[BIG], 3, 400), Some(Edge::Left));
        assert_eq!(edge(&[BIG], 1920 - 200 - 5, 400), Some(Edge::Right));
        assert_eq!(edge(&[BIG], 0, 0), Some(Edge::Top)); // a corner: top wins
    }

    #[test]
    fn no_dock_away_from_edges_or_at_the_bottom() {
        assert_eq!(edge(&[BIG], 800, 9), None);
        assert_eq!(edge(&[BIG], 9, 400), None);
        assert_eq!(edge(&[BIG], 800, 1040 - 56), None); // on the taskbar's edge
        assert_eq!(edge(&[BIG], 800, 1080 - 56), None);
        assert_eq!(edge(&[], 800, 0), None);
    }

    #[test]
    fn no_dock_on_an_edge_shared_with_another_monitor() {
        let left = Monitor { bounds: Rect { x: -1280, y: 0, w: 1280, h: 1024 }, work: Rect { x: -1280, y: 0, w: 1280, h: 1024 } };
        assert_eq!(edge(&[BIG, left], 2, 400), None); // the other screen is behind it
        assert_eq!(edge(&[BIG, left], -1280, 400), Some(Edge::Left)); // its own outer edge
        assert_eq!(edge(&[BIG, left], -200, 400), None); // the same shared edge, from the other side
        let above = Monitor { bounds: Rect { x: 0, y: -1080, w: 1920, h: 1080 }, work: Rect { x: 0, y: -1080, w: 1920, h: 1040 } };
        assert_eq!(edge(&[BIG, above], 800, 0), None);
    }

    #[test]
    fn no_dock_on_a_taskbar_edge() {
        let bar_top = Monitor { bounds: BIG.bounds, work: Rect { x: 0, y: 40, w: 1920, h: 1040 } };
        assert_eq!(edge(&[bar_top], 800, 40), None);
        let bar_left = Monitor { bounds: BIG.bounds, work: Rect { x: 60, y: 0, w: 1860, h: 1080 } };
        assert_eq!(edge(&[bar_left], 60, 400), None);
        assert_eq!(edge(&[bar_left], 800, 0), Some(Edge::Top));
    }

    #[test]
    fn docked_out_and_hidden_spots() {
        assert_eq!(dock_positions(&BIG, Edge::Top, 800, -30, 200, 56, 4), ((800, 0), (800, -52)));
        assert_eq!(dock_positions(&BIG, Edge::Left, -10, 400, 200, 56, 4), ((0, 400), (-196, 400)));
        assert_eq!(dock_positions(&BIG, Edge::Right, 1750, 1030, 200, 56, 4), ((1720, 984), (1916, 984)));
        let neg = Monitor { bounds: Rect { x: -1280, y: 0, w: 1280, h: 1024 }, work: Rect { x: -1280, y: 0, w: 1280, h: 1024 } };
        assert_eq!(dock_positions(&neg, Edge::Left, -1275, 100, 200, 56, 4), ((-1280, 100), (-1476, 100)));
    }

    #[test]
    fn saved_dock_round_trips() {
        let s: Saved = serde_json::from_str(r#"{"open":true,"x":800,"y":0,"dock":"top"}"#).unwrap();
        assert_eq!(s.dock, Some(Edge::Top));
        let back = serde_json::to_string(&Saved { dock: Some(Edge::Right), ..Saved::default() }).unwrap();
        assert!(back.contains(r#""dock":"right""#));
    }

    #[test]
    fn opacity_defaults_to_solid_and_stays_in_range() {
        assert_eq!(clamp_opacity(None), 100);
        assert_eq!(clamp_opacity(Some(60)), 60);
        assert_eq!(clamp_opacity(Some(0)), 20);
        assert_eq!(clamp_opacity(Some(250)), 100);
    }
}
