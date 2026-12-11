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
  <tr>
    <td>
      <h3>Change your goal any time</h3>
      <p>Raise or lower today's goal with − / + at the bottom. Past days keep the goal they had, so your streaks and history stay honest.</p>
      <p>The heatmap marks the day of each change with a small <b>▲</b> or <b>▼</b>. Hover it to see what changed, like <code>GOAL 50 → 60</code>.</p>
    </td>
    <td width="270"><img src="assets/goalchange.gif" width="260" alt="Changing the daily goal: a ▲ appears on today's square in the heatmap"></td>
  </tr>
</table>

## Features

- **Track anything:** tasks, pages, glasses of water. Each tracker is a tab with its own colour, unit and daily goal.
- **+1 and undo** with a click or the keyboard (`Space` / `Backspace`).
- **Daily goals** with a progress bar and confetti when you hit them.
- **Stats:** streak, best day, this week and all-time total.
- **16-week heatmap** of your history. Click any day to fix its count.
- **Focus timer** with falling blocks, progress on the taskbar and a notification when time's up.
- **Mini timer:** a small always-on-top bar that can hide at the edge of the screen.
- **Tab groups** to keep related trackers together.
- **Earnings:** count money per task in $, £ or €.
- **Name each +1** if you want to remember what it was.
- **Add a +1 later** for something you did earlier in the day (`Shift` + click on +1).
- **Export and import** your history as JSON or CSV.
- **Runs in the tray** and can stay on top of other windows.
- **Sounds and animations** for every action. Sound can be muted, and reduced-motion settings are respected.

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

Tickblock works fully offline, with one exception: **exchange rates**.

A tracker can count money, for example what each task paid you. You can set it to ask for the amount every time you press +1, and then you can type that amount in another currency: say $ on a tracker that counts in £. To convert it, the app downloads today's exchange rates when that amount box opens, at most once a day. Trackers without money, or with the same fixed amount for every task, never go online.

Nothing about you, your trackers or your amounts is sent; the rate service only sees your IP address, like any website. Without a connection, the last downloaded rates are used.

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
