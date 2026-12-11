# Tickblock

A tiny Windows app that counts the tasks you finish each day (studies, tickets, reps, pages, anything) — black, bold, neon, with confetti when you hit your goal.

## A quick tour

<table>
  <tr>
    <td width="270"><img src="assets/main.png" width="260" alt="Tickblock: a tracker with today's count, stats and a heatmap"></td>
    <td>
      <h3>Count what you finish</h3>
      <p>Press <b>+1</b> (or <code>Space</code>) for every task you finish. A block bar fills up towards today's goal, and the tiles below keep your streak, best day, this week and all-time total.</p>
      <p>The heatmap shows every day at a glance: each square fills in as that day gets closer to its goal and turns solid once it's hit. Click a day to fix its count.</p>
    </td>
  </tr>
  <tr>
    <td>
      <h3>Focus sessions</h3>
      <p>Turn on the focus timer for a tracker and press <b>▶ START</b> for a timed session (25 minutes by default; hover the button and use ‹ › to change the next one).</p>
      <p>While it runs, blocks fall into a well and stack up as the time passes. When time's up, save it as a +1 with the minutes logged. It keeps time while minimized, with progress on the taskbar and a notification at the end.</p>
    </td>
    <td width="270"><img src="assets/focus.gif" width="260" alt="A focus session: blocks fall into the well as the timer runs"></td>
  </tr>
  <tr>
    <td width="270"><img src="assets/goal.gif" width="260" alt="Hitting the daily goal: +1, confetti and a striped tab"></td>
    <td>
      <h3>Hit your goal</h3>
      <p>Every +1 pops with a little sound, and reaching the daily goal sets off confetti and lights the card up.</p>
      <p>The tracker's tab then rests striped and dimmed, so the trackers you haven't finished yet stand out.</p>
    </td>
  </tr>
  <tr>
    <td>
      <h3>Tab groups</h3>
      <p>Keep related trackers together: drag a tab and hold it over another one to group them, or over a group to join it.</p>
      <p>Click the group tab to open or fold it, and drag a tab out of the group's frame to take it out. The group tab shows its trackers' colours, and a check once every goal in it is hit.</p>
    </td>
    <td width="270"><img src="assets/groups.gif" width="260" alt="Tab groups: opening and folding a group, dragging a tab into it"></td>
  </tr>
  <tr>
    <td width="270"><img src="assets/mini.gif" width="260" alt="The mini timer: a small always-on-top bar that docks under a screen edge"></td>
    <td>
      <h3>Mini timer</h3>
      <p>Press <code>M</code> (or the window icon on the card) for a small bar that stays on top of everything while you work, with the time left and pause / stop buttons.</p>
      <p>Drop it at the top or side of the screen and it slides out of the way, leaving only a thin progress strip; hover it to bring it back. Scroll over it to make it see-through. When time's up, save the +1 right from the bar.</p>
    </td>
  </tr>
</table>

## Features

- **Several trackers** as tabs (e.g. Studies, Water, Reading); tabs are all the same width — hover one and it widens to show its full name and today's count; each tab shows today's progress as a line; when its goal is hit the tab flashes and pops, then rests striped and dimmed so unfinished trackers stand out. Switch with a click, `Ctrl+1…9` or `Ctrl+Tab`; **+** (`Ctrl+T`) adds one, double-click a tab to rename it. The whole app takes the active tracker's colour.
- **Tab groups:** drag a tab and hold it over another one to group them. Click the group tab to fold or open it (one group is open at a time). Drag a tab out of the group's frame to take it out; right-click the group tab to rename or ungroup it.
- **Tracker editor** (gear on the card, right-click a tab, or `Ctrl+E`): name, colour, daily goal or no goal, unit and step (e.g. +250 ml), presets for new trackers, and delete (two clicks, backup first). Changes apply instantly.
- **Earnings** per tracker ($ / £ / €): a fixed amount per +1, or **ask each time** (a small box pre-filled with the last amount; click its currency symbol to log an amount in another currency, converted to the tracker's own). Money trackers show TODAY / WEEK / TOTAL earnings, a `+£1.75` pop and a coin sound; the **Paid work** preset sets it up.
- **+1 button** (or `Space` / `Enter`) for each finished task, **Undo** (or `Backspace`) for mistakes
- **Daily goal** with a block progress bar; the card lights up green when you hit it
- **Streak** of days you hit your goal, **best day**, **this week**, **all-time total**
- **16-week heatmap** of your history: each day is a 3×3 grid of mini-squares that fills in a checkerboard pattern as you get closer to that day's goal, turns solid when the goal is hit (amber at 150%+) — click any day to fix its count
- Celebrations: goal confetti, personal-best and all-time milestone toasts, rising chiptune pops (mute with **SOUND**)
- **≡ menu** in the bottom-left corner holds **SOUND**, **EXPORT**, **IMPORT** and **DATA**; the daily goal −/+ stays in the footer
- **Pin** (title bar) keeps the window on top while you work in the browser

Built with [Tauri 2](https://tauri.app): a ~3 MB `.exe` that uses the WebView2 runtime already on Windows 11 instead of bundling a browser.

## Run it

The built app is a single file:

```
src-tauri\target\release\tickblock.exe
```

Right-click it → **Pin to Start** / **Pin to taskbar**, or copy it anywhere (it doesn't need the rest of the folder).

## Your data

Everything lives in **`Documents\Tickblock Data\`**:

| File | What it is |
|---|---|
| `history.json` | Your full history. Saved instantly on every click. |
| `backups\history-YYYY-MM-DD.json` | Automatic snapshot, once per day when the app starts. Last 30 are kept. |
| `backups\pre-import-*.json` | Snapshot taken right before every import. |
| `backups\pre-v2-*.json` | A history file in an older format, saved before the app started a fresh one. |

**DATA** in the ≡ menu opens this folder.

**Back up / move to a new PC:** copy `history.json` (or use **EXPORT**). On the new PC, use **IMPORT** — it *merges*: trackers are matched (by id, then by name), new days are added, and for days in both files the higher total wins, so an import never lowers a number.

**EXPORT** can save JSON (full backup) or CSV (`tracker,date,count,goal,earned,currency`, opens in Excel / Google Sheets). **IMPORT** accepts either. A CSV can also be just `date,count` rows like `2026-11-22,14`, which go into the tracker you're on; rows naming an unknown tracker create it.

While the app is in development, a history file in an older format isn't converted: it's saved to `backups\` and a fresh history starts.

If `history.json` ever gets damaged, the app keeps the damaged copy, restores the newest daily backup, and tells you.

### Internet use

Tickblock works offline. It goes online for one thing: on trackers with **ask each time** on, opening the amount box downloads public exchange rates, at most once a day. Nothing about you, your trackers or your amounts is sent; like any website, the rate service sees your IP address. If there's no connection, the last known rates are used.

### Format

```jsonc
{
  "version": 2,
  "settings": { "sound": true, "pinned": false, "activeTrackerId": "tasks-k3f9", "currency": "USD" },
  "trackers": [
    {
      "id": "tasks-k3f9", "name": "Tasks", "color": "green", "unit": "tasks", "step": 1, "goal": 10,
      "days": {
        "2026-11-22": { "goal": 10, "events": [{ "at": "2026-11-22T09:12:03.000Z", "v": 1 }] }
      }
      // + archived, createdAt, money, focus (for features still to come)
    }
  ],
  "timer": null
}
```

Each tracker keeps its own days; each day lists one entry per +1 (`v` = how much it added, `manual` = added by editing a past day). Totals are always calculated from the entries. A day's `goal` is the goal that applied that day, so changing your goal doesn't rewrite your streak history.

## Develop

Needs Node.js, Rust (MSVC toolchain) and WebView2 (built into Windows 11).

```powershell
npm install
npm test           # JS unit tests (no extra dependencies)
npm run test:rust  # Rust unit tests
npm run dev        # live app window
npm run build      # -> src-tauri\target\release\tickblock.exe
```

- `src/` — the UI as plain ES modules (no bundler): `model.js` holds the pure logic, `trackers.js` creating and cleaning up data, `io.js` export/import, `store.js` saving, `actions.js` what buttons do, `ui/` the drawing, `fx/` the effects. Opening `src/` in a normal browser works too (it falls back to `localStorage`), which is handy for design tweaks.
- `tests/` — unit tests for the pure modules.
- `scripts/preview.py` — serves `src/` without caching, for previewing the UI in a browser.
- `scripts/demo-data.js` — made-up demo trackers for screenshots. With the preview running, open `/demo` (e.g. `http://127.0.0.1:5174/demo`) to load them into the browser preview; your real `history.json` isn't touched.
- `src-tauri/src/main.rs` — a small storage layer: reads/writes the file as text, backups, damaged-file recovery, file dialogs, single-instance lock.
- `scripts/make_icon.py` → `app-icon.png`, then `npm run icon` regenerates `src-tauri/icons/`.
