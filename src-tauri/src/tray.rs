// System tray: the Tickblock icon in the taskbar's hidden-icons (^) area, shown the
// whole time the app runs. A left click (or Show) brings the window back; Quit asks the
// page to save first (`tray-quit`), and the page answers with `win_quit`.
// What the X button does is the page's setting (state.settings.closeAction); set to
// TRAY, the page calls `win_hide`, which ends up in hide() here.

use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::image::Image;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

/// How long Quit waits for the page to finish saving before exiting anyway.
const QUIT_FALLBACK: Duration = Duration::from_secs(3);

/// Hide the window into the tray: off the taskbar, and the page stops painting.
pub fn hide(window: &WebviewWindow) -> Result<(), String> {
    crate::show_page(window.app_handle(), false);
    window.hide().map_err(|e| e.to_string())
}

/// Bring the window back from the tray (or from being minimized) and focus it.
pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        to_front(&w);
        crate::show_page(app, true);
    }
}

/// Make sure it really is restored and in front: tao's set_focus() goes by its own idea of
/// the window's state and quietly does nothing when that says minimized or hidden.
#[cfg(windows)]
fn to_front(w: &WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE};
    let Ok(h) = w.hwnd() else { return };
    let hwnd = HWND(h.0 as _);
    unsafe {
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        if GetForegroundWindow() != hwnd {
            let _ = SetForegroundWindow(hwnd);
        }
    }
}

#[cfg(not(windows))]
fn to_front(_w: &WebviewWindow) {}

/// Quit in the tray menu: ask the page to save and quit; exit anyway if it doesn't answer in time.
fn request_quit(app: &AppHandle) {
    if app.emit("tray-quit", ()).is_err() {
        app.exit(0);
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(QUIT_FALLBACK);
        app.exit(0);
    });
}

/// Size of the ✓ tray icon (Windows scales it down to the tray's 16–24 px).
const CHECK_SIZE: u32 = 32;
/// The ✓'s stroke: 3×3 squares at these top-left corners, 2 px apart (short arm, then long arm).
const CHECK_STEPS: [(u32, u32); 9] = [(7, 14), (9, 16), (11, 18), (13, 20), (15, 18), (17, 16), (19, 14), (21, 12), (23, 10)];
const WHITE: [u8; 4] = [255, 255, 255, 255];
const BLACK: [u8; 4] = [0, 0, 0, 255];
const GREEN: [u8; 4] = [107, 255, 31, 255]; // --green

/// The tray icon while a finished focus session waits for SAVE +1 / DISCARD: the logo's
/// white frame (3 px, as in scripts/make_icon.py at 32 px) with a green pixel ✓ inside. RGBA.
pub fn check_icon() -> Vec<u8> {
    let n = CHECK_SIZE;
    let mut px = Vec::with_capacity((n * n * 4) as usize);
    for y in 0..n {
        for x in 0..n {
            let frame = x < 3 || y < 3 || x >= n - 3 || y >= n - 3;
            let tick = CHECK_STEPS.iter().any(|&(cx, cy)| (cx..cx + 3).contains(&x) && (cy..cy + 3).contains(&y));
            px.extend_from_slice(if frame { &WHITE } else if tick { &GREEN } else { &BLACK });
        }
    }
    px
}

/// ✓ while a finished session waits for an answer, the normal logo otherwise.
pub fn set_done(app: &AppHandle, done: bool) {
    let Some(tray) = app.tray_by_id("main") else { return };
    let (icon, tip) = if done {
        (Some(Image::new_owned(check_icon(), CHECK_SIZE, CHECK_SIZE)), "Tickblock · focus done")
    } else {
        (app.default_window_icon().cloned(), "Tickblock")
    };
    let _ = tray.set_icon(icon); // cosmetic
    let _ = tray.set_tooltip(Some(tip));
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Tickblock")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "show" => show_main(app),
            "quit" => request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(px: &[u8], x: u32, y: u32) -> [u8; 4] {
        let i = ((y * CHECK_SIZE + x) * 4) as usize;
        px[i..i + 4].try_into().unwrap()
    }

    #[test]
    fn check_icon_is_a_framed_green_tick() {
        let px = check_icon();
        assert_eq!(px.len(), (CHECK_SIZE * CHECK_SIZE * 4) as usize);
        assert_eq!(at(&px, 0, 0), WHITE);
        assert_eq!(at(&px, 31, 16), WHITE);
        assert_eq!(at(&px, 5, 5), BLACK); // inside the frame, away from the tick
        assert_eq!(at(&px, 14, 21), GREEN); // the tick's corner
        assert_eq!(at(&px, 24, 11), GREEN); // the long arm's tip
        // the tick stays inside the frame
        for &(x, y) in &CHECK_STEPS {
            assert!(x >= 3 && y >= 3 && x + 3 <= CHECK_SIZE - 3 && y + 3 <= CHECK_SIZE - 3);
        }
    }
}
