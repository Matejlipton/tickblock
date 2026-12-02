// Focus timer, Rust side. The timer itself lives in JS (src/timer.js); whenever it
// changes, the UI sends a small snapshot here (`timer_sync`). A task on Tauri's async
// runtime mirrors it onto the taskbar (window title + progress bar), and when time runs
// out it tells the page (`focus-finished`) and, if the window isn't focused, shows a
// Windows notification (SAVE +1 / DISCARD buttons → `focus-action`) and flashes the taskbar button. WebView2 slows page timers in a
// minimized window, so this is what makes a session end on time in the background.
//
// It does no work while idle or paused. While running it sleeps until the next moment
// something visible changes (the title's minute, the bar's next 1 %, or the end).
// While a finished session waits for an answer, the tray icon shows a ✓ (tray::set_done).

use serde::Deserialize;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::window::{ProgressBarState, ProgressBarStatus};
use tauri::{AppHandle, Emitter, Manager, State, UserAttentionType};
use tokio::sync::watch;

/// Longest single sleep. A monotonic sleep may not count time the PC spent asleep,
/// so this caps how late a session can be noticed after the PC wakes up.
const MAX_SLEEP_MS: f64 = 30_000.0;
/// Wake a moment after a boundary so the new value is already showing.
const PAST_BOUNDARY_MS: f64 = 20.0;
const APP: &str = "Tickblock";

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    #[default]
    Idle,
    Running,
    Paused,
    Done,
}

/// What the UI sends (`timerSnapshot` in src/timer.js).
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Snapshot {
    pub kind: Kind,
    /// ms timestamp while running
    pub ends_at: Option<f64>,
    /// seconds left while paused (0 when done)
    pub remaining_sec: f64,
    /// the focus well's full scale in seconds, so the taskbar bar matches the well
    pub scale_sec: f64,
    /// the session's length, for the notification
    pub duration_sec: f64,
    pub tracker_name: String,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Bar {
    Off,
    Normal(u64),
    Paused(u64),
}

#[derive(Clone, Debug, PartialEq)]
pub struct View {
    pub title: String,
    pub bar: Bar,
    /// running, and its time is up
    pub finished: bool,
    /// time's up and the session waits for SAVE +1 / DISCARD (the tray shows a ✓)
    pub done: bool,
}

pub fn now_ms() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0)
}

/// Seconds left right now.
fn remaining(s: &Snapshot, now_ms: f64) -> f64 {
    let left = match (s.kind, s.ends_at) {
        (Kind::Running, Some(end)) => (end - now_ms) / 1000.0,
        (Kind::Running, None) | (Kind::Idle, _) | (Kind::Done, _) => 0.0,
        (Kind::Paused, _) => s.remaining_sec,
    };
    left.max(0.0)
}

/// Whole minutes, rounded up: 12:04 left → 13, the last minute → 1, 0 → 0.
pub fn minutes_left(sec: f64) -> u64 {
    if sec <= 0.0 { 0 } else { (sec / 60.0 - 1e-9).ceil().max(1.0) as u64 }
}

/// Share of the scale that has run out, 0…100 (floor, so 100 only at the end).
fn percent(s: &Snapshot, left: f64) -> u64 {
    if s.scale_sec <= 0.0 {
        return 100;
    }
    ((1.0 - left / s.scale_sec) * 100.0).floor().clamp(0.0, 100.0) as u64
}

/// What the taskbar should show for this snapshot at this moment.
pub fn view(s: &Snapshot, now_ms: f64) -> View {
    let left = remaining(s, now_ms);
    let done = View { title: format!("✓ DONE · {APP}"), bar: Bar::Normal(100), finished: false, done: true };
    match s.kind {
        Kind::Idle => View { title: APP.into(), bar: Bar::Off, finished: false, done: false },
        Kind::Done => done,
        Kind::Running if left <= 0.0 => View { finished: true, ..done },
        Kind::Running => View {
            title: format!("▶ {} MIN · {APP}", minutes_left(left)),
            bar: Bar::Normal(percent(s, left)),
            finished: false,
            done: false,
        },
        Kind::Paused => View {
            title: format!("❚❚ {} MIN · {APP}", minutes_left(left)),
            bar: Bar::Paused(percent(s, left)),
            finished: false,
            done: false,
        },
    }
}

/// How long to sleep (ms) before the view can change; None = nothing changes until
/// the UI sends a new snapshot (idle, paused, done, or already finished).
pub fn next_wake(s: &Snapshot, now_ms: f64) -> Option<f64> {
    if s.kind != Kind::Running {
        return None;
    }
    let left = remaining(s, now_ms);
    if left <= 0.0 {
        return None;
    }
    // the title's minute drops when `left` reaches the next whole minute below it
    let m = minutes_left(left) as f64;
    let mut wait = left - (m - 1.0) * 60.0;
    // the bar's next 1 %
    let p = percent(s, left);
    if p < 100 && s.scale_sec > 0.0 {
        let at = s.scale_sec * (1.0 - (p + 1) as f64 / 100.0);
        if left > at {
            wait = wait.min(left - at);
        }
    }
    wait = wait.min(left);
    Some((wait * 1000.0 + PAST_BOUNDARY_MS).clamp(PAST_BOUNDARY_MS, MAX_SLEEP_MS))
}

/// Managed state: the sending end of the snapshot channel.
pub struct FocusWatch(watch::Sender<Snapshot>);

/// The UI's timer changed. A snapshot equal to the last one wakes nothing.
#[tauri::command]
pub fn timer_sync(watch: State<'_, FocusWatch>, snapshot: Snapshot) {
    watch.0.send_if_modified(|cur| {
        if *cur == snapshot {
            return false;
        }
        *cur = snapshot;
        true
    });
}

/// Start the watcher task; manage the returned state.
pub fn start(app: AppHandle) -> FocusWatch {
    let (tx, mut rx) = watch::channel(Snapshot::default());
    tauri::async_runtime::spawn(async move {
        let mut shown: Option<(String, Bar)> = None;
        let mut handled_end: Option<f64> = None; // the session end we already announced
        let mut last_running_end: Option<f64> = None;
        let mut warned = false;
        let mut tray_done = false;
        let mut toast_up = false; // a toast was shown for the session now waiting
        loop {
            let snap = rx.borrow_and_update().clone();
            let now = now_ms();
            let v = view(&snap, now);
            apply(&app, &v, &mut shown);
            if v.done != tray_done {
                tray_done = v.done;
                crate::tray::set_done(&app, v.done);
            }
            // answered in the app (or a new session started): the toast has nothing left to ask
            if !v.done && toast_up {
                toast_up = false;
                clear_toasts(&app);
            }

            // Time's up, noticed here (running past its end) or by the page first (it
            // sent `done` for the session that was running, right at its end).
            let ended = match snap.kind {
                Kind::Running if v.finished => snap.ends_at,
                Kind::Done => last_running_end.filter(|e| *e <= now + 1000.0),
                _ => None,
            };
            if let Some(end) = ended {
                if handled_end != Some(end) {
                    handled_end = Some(end);
                    toast_up |= announce(&app, &snap, &mut warned);
                }
            }
            last_running_end = if snap.kind == Kind::Running { snap.ends_at } else { None };

            match next_wake(&snap, now) {
                Some(ms) => {
                    tokio::select! {
                        _ = tokio::time::sleep(Duration::from_millis(ms as u64)) => {}
                        r = rx.changed() => if r.is_err() { break },
                    }
                }
                None => {
                    if rx.changed().await.is_err() {
                        break;
                    }
                }
            }
        }
    });
    FocusWatch(tx)
}

/// Set the title and taskbar bar, but only what actually changed.
fn apply(app: &AppHandle, v: &View, shown: &mut Option<(String, Bar)>) {
    let Some(w) = app.get_webview_window("main") else { return };
    let (old_title, old_bar) = match shown {
        Some((t, b)) => (Some(t.as_str()), Some(*b)),
        None => (None, None),
    };
    if old_title != Some(v.title.as_str()) {
        let _ = w.set_title(&v.title); // cosmetic; the in-app timer is unaffected
    }
    if old_bar != Some(v.bar) {
        let (status, progress) = match v.bar {
            Bar::Off => (ProgressBarStatus::None, None),
            Bar::Normal(p) => (ProgressBarStatus::Normal, Some(p)),
            Bar::Paused(p) => (ProgressBarStatus::Paused, Some(p)),
        };
        let _ = w.set_progress_bar(ProgressBarState { status: Some(status), progress });
    }
    *shown = Some((v.title.clone(), v.bar));
}

/// Tell the page, and if the window isn't in front: notification + taskbar flash.
/// Returns whether a notification was sent.
fn announce(app: &AppHandle, s: &Snapshot, warned: &mut bool) -> bool {
    let _ = app.emit("focus-finished", ());
    let Some(w) = app.get_webview_window("main") else { return false };
    if w.is_focused().unwrap_or(false) {
        return false;
    }
    let _ = w.request_user_attention(Some(UserAttentionType::Critical));
    let mins = (s.duration_sec / 60.0).round().max(1.0);
    let name = if s.tracker_name.is_empty() { "Focus" } else { s.tracker_name.as_str() };
    let body = format!("{name} · {mins} min");
    match show_toast(app, &body) {
        Ok(()) => true,
        Err(e) => {
            if !*warned {
                *warned = true;
                let _ = app.emit("focus-warning", format!("Couldn't show a notification: {e}"));
            }
            false
        }
    }
}

/// "Focus done" with SAVE +1 / DISCARD. A reminder toast stays on screen until it's
/// answered (a plain one moves to the Action Center, where its buttons report nothing).
/// A button sends `focus-action`: `save` saves right away; `discard` brings the window
/// back and sends `discard`, where SAVE +1 / DISCARD asks first (nothing is dropped from
/// the toast alone); a click on the toast itself brings the window back and sends `open`.
#[cfg(windows)]
fn show_toast(app: &AppHandle, body: &str) -> Result<(), String> {
    use tauri_winrt_notification::{Scenario, Toast};
    let handle = app.clone();
    Toast::new(&app.config().identifier)
        .title("Focus done")
        .text1(body)
        .scenario(Scenario::Reminder)
        .add_button("Save +1", "save")
        .add_button("Discard…", "discard")
        .on_activated(move |action| {
            let action = match action.as_deref() {
                Some("save") => "save".to_string(),
                Some("discard") => {
                    crate::tray::show_main(&handle);
                    "discard".to_string()
                }
                _ => {
                    crate::tray::show_main(&handle);
                    "open".to_string()
                }
            };
            let _ = handle.emit("focus-action", action);
            Ok(())
        })
        .show()
        .map_err(|e| e.to_string())
}

#[cfg(not(windows))]
fn show_toast(_app: &AppHandle, _body: &str) -> Result<(), String> {
    Err("notifications are only built for Windows".into())
}

/// Remove this app's toasts (the session they asked about was answered in the app).
#[cfg(windows)]
fn clear_toasts(app: &AppHandle) {
    use windows::core::HSTRING;
    use windows::UI::Notifications::ToastNotificationManager;
    let id = HSTRING::from(app.config().identifier.as_str());
    if let Ok(history) = ToastNotificationManager::History() {
        let _ = history.ClearWithId(&id);
    }
}

#[cfg(not(windows))]
fn clear_toasts(_app: &AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: f64 = 1_800_000_000_000.0;

    fn running(left_sec: f64, scale: f64) -> Snapshot {
        Snapshot { kind: Kind::Running, ends_at: Some(NOW + left_sec * 1000.0), scale_sec: scale, duration_sec: scale, ..Default::default() }
    }

    fn paused(left_sec: f64, scale: f64) -> Snapshot {
        Snapshot { kind: Kind::Paused, remaining_sec: left_sec, scale_sec: scale, duration_sec: scale, ..Default::default() }
    }

    #[test]
    fn minutes_round_up() {
        assert_eq!(minutes_left(12.0 * 60.0 + 4.0), 13);
        assert_eq!(minutes_left(13.0 * 60.0), 13);
        assert_eq!(minutes_left(30.0), 1);
        assert_eq!(minutes_left(0.2), 1);
        assert_eq!(minutes_left(0.0), 0);
        assert_eq!(minutes_left(105.0 * 60.0), 105);
    }

    #[test]
    fn titles_and_bars() {
        let v = view(&running(724.0, 1500.0), NOW);
        assert_eq!(v.title, "▶ 13 MIN · Tickblock");
        assert_eq!(v.bar, Bar::Normal(51)); // 776 of 1500 s gone
        assert!(!v.finished);

        let v = view(&paused(724.0, 1500.0), NOW);
        assert_eq!(v.title, "❚❚ 13 MIN · Tickblock");
        assert_eq!(v.bar, Bar::Paused(51));

        let done = Snapshot { kind: Kind::Done, ..Default::default() };
        assert_eq!(view(&done, NOW), View { title: "✓ DONE · Tickblock".into(), bar: Bar::Normal(100), finished: false, done: true });
        assert!(!view(&running(724.0, 1500.0), NOW).done);
        assert!(!view(&paused(0.0, 1500.0), NOW).done); // the UI sends `done` for that

        let idle = view(&Snapshot::default(), NOW);
        assert_eq!((idle.title.as_str(), idle.bar), ("Tickblock", Bar::Off));
    }

    #[test]
    fn running_past_its_end_is_finished() {
        let v = view(&running(-5.0, 1500.0), NOW);
        assert!(v.finished && v.done);
        assert_eq!(v.title, "✓ DONE · Tickblock");
        assert_eq!(next_wake(&running(-5.0, 1500.0), NOW), None);
    }

    #[test]
    fn percent_stays_in_range() {
        // time added beyond the scale (JS stretches the scale, but never trust input)
        assert_eq!(view(&paused(2000.0, 1500.0), NOW).bar, Bar::Paused(0));
        assert_eq!(view(&paused(10.0, 0.0), NOW).bar, Bar::Paused(100));
    }

    #[test]
    fn sleeps_until_the_next_visible_change() {
        // 25-min session, 12:04 left: the bar's next 1 % (at 735 s left) comes before the minute flip (at 720 s)
        let ms = next_wake(&running(724.0 + 15.0, 1500.0), NOW).unwrap();
        assert!((ms - (4.0 * 1000.0 + PAST_BOUNDARY_MS)).abs() < 1.0, "{ms}");
        // a 3-hour session: 1 % = 108 s, so the minute flip comes first
        let ms = next_wake(&running(3600.0 + 10.0, 10800.0), NOW).unwrap();
        assert!((ms - (10.0 * 1000.0 + PAST_BOUNDARY_MS)).abs() < 1.0, "{ms}");
        // the last few seconds: wake right at the end
        let ms = next_wake(&running(2.0, 1500.0), NOW).unwrap();
        assert!((ms - (2000.0 + PAST_BOUNDARY_MS)).abs() < 1.0, "{ms}");
        // never longer than the cap, never a busy loop
        let s = Snapshot { kind: Kind::Running, ends_at: Some(NOW + 3_000_000.0), scale_sec: 0.0, ..Default::default() };
        assert_eq!(next_wake(&s, NOW), Some(MAX_SLEEP_MS));
    }

    #[test]
    fn idle_and_paused_never_wake() {
        assert_eq!(next_wake(&Snapshot::default(), NOW), None);
        assert_eq!(next_wake(&paused(600.0, 1500.0), NOW), None);
        assert_eq!(next_wake(&Snapshot { kind: Kind::Done, ..Default::default() }, NOW), None);
    }

    #[test]
    fn snapshot_reads_the_ui_format() {
        let s: Snapshot = serde_json::from_str(
            r#"{"kind":"running","endsAt":1800000600000,"remainingSec":600,"scaleSec":1500,"durationSec":1500,"trackerName":"Studies"}"#,
        )
        .unwrap();
        assert_eq!(s.kind, Kind::Running);
        assert_eq!(s.ends_at, Some(1_800_000_600_000.0));
        assert_eq!(s.tracker_name, "Studies");
        let idle: Snapshot = serde_json::from_str(r#"{"kind":"idle","endsAt":null}"#).unwrap();
        assert_eq!(idle, Snapshot::default());
    }
}
