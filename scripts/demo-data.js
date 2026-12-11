// Demo history for README screenshots: a few made-up trackers with ~4 months of days.
//
//   node scripts/demo-data.js > demo.json      (prints the state as JSON)
//
// `python scripts/preview.py` serves it at /demo: that page puts it into the browser
// preview's localStorage and opens the app. Your real history.json is never touched.
// Built with the app's own modules, so it is always a valid state. Seeded random,
// so every run gives the same days (only shifted to end today).
import { addDays, dayKey } from '../src/model.js';
import { createTracker, newState } from '../src/trackers.js';
import { groupWith, renameGroup } from '../src/groups.js';

const DAYS_BACK = 120;

// mulberry32: small seeded random, so the screenshots are repeatable
let seed = 20261211;
function rand() {
  seed = (seed + 0x6d2b79f5) | 0;
  let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
}
const between = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

const now = new Date();
const nowIso = now.toISOString();
const today = dayKey(now);

/**
 * Fill a tracker's days. `countFor(i, date)` gives the number of +1s for the day `i` days ago
 * (0 = today); `extra(i)` adds fields to each entry (money, focus time).
 */
function fill(t, countFor, extra = () => ({})) {
  for (let i = DAYS_BACK; i >= 0; i--) {
    const date = addDays(now, -i);
    const key = dayKey(date);
    const n = countFor(i, date);
    if (n <= 0) continue;
    const goal = typeof t.goalOn === 'function' ? t.goalOn(i) : t.goal;
    const events = [];
    for (let k = 0; k < n; k++) {
      let at;
      if (i === 0) {
        at = new Date(now.getTime() - (n - k) * between(18, 40) * 60000); // earlier today
      } else {
        at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 8 + Math.floor((k / n) * 12), between(0, 59));
      }
      events.push({ at: at.toISOString(), v: t.step, ...extra(i) });
    }
    t.days[key] = { goal, events };
  }
  delete t.goalOn;
}

const weekend = (d) => d.getDay() === 0 || d.getDay() === 6;
const taken = [];
const make = (opts) => {
  const t = createTracker(opts, addDays(now, -DAYS_BACK).toISOString(), taken);
  taken.push(t.id);
  return t;
};

// Studies: goal raised from 6 to 8 a month ago (shows the ▲ marker), a 17-day streak, today in progress
const studies = make({ name: 'Studies', color: 'green', unit: 'tasks', goal: 8 });
const RAISED = 30;
studies.goalOn = (i) => (i > RAISED ? 6 : 8);
fill(studies, (i, d) => {
  if (i === 0) return 5;
  const goal = i > RAISED ? 6 : 8;
  if (i <= 17) return goal + between(0, 4); // current streak
  if (i === 18) return 2;
  if (weekend(d)) return rand() < 0.4 ? 0 : between(1, goal);
  return rand() < 0.15 ? between(1, goal - 2) : goal + between(-1, 5);
});
studies.goalChanges[dayKey(addDays(now, -RAISED))] = { from: 6, to: 8 };

// Focus: 4 × 25 min sessions a day, time logged
const focus = make({ name: 'Focus', color: 'cyan', unit: 'sessions', goal: 4 });
focus.focus.enabled = true;
fill(focus, (i, d) => (i === 0 ? 2 : i <= 9 ? between(4, 6) : weekend(d) ? between(0, 3) : between(2, 6)), () => ({ session: true, sec: 25 * 60 }));

// Paid work: earnings in £, a fixed £12.50 per +1
const paid = make({ name: 'Paid work', color: 'amber', unit: 'tasks', goal: 6 });
Object.assign(paid.money, { enabled: true, rateCents: 1250, currency: 'GBP' });
fill(paid, (i, d) => (i === 0 ? 6 : weekend(d) ? 0 : between(2, 9)), () => ({ cents: 1250 }));

// Water (+250 ml) and Reading, grouped as HABITS
const water = make({ name: 'Water', color: 'magenta', unit: 'ml', step: 250, goal: 2000 });
fill(water, (i) => (i === 0 ? 5 : rand() < 0.2 ? between(3, 7) : between(8, 11)));
const reading = make({ name: 'Reading', color: 'orange', unit: 'pages', step: 5, goal: 30 });
fill(reading, (i) => (i === 0 ? 0 : rand() < 0.3 ? 0 : between(2, 10)));

// Workout (+10 min, goal 60 min): the organic one. A "form" level drifts day to day and slowly
// improves over the months; a weekly rhythm (Sunday rest, strong Mon / Wed / Fri); missed days
// get likelier when form is low; a week off ~7 weeks ago. Not grouped, so it can be dragged into a group.
// Generated last, so the trackers above keep the same numbers.
const workout = make({ name: 'Workout', color: 'white', unit: 'min', step: 10, goal: 60 });
const RHYTHM = [0.25, 1.1, 0.75, 1.05, 0.7, 1.15, 0.85]; // Sun … Sat
let form = 0.55;
// Goal changes for the heatmap's ▲ / ▼ badges: up, down, up again. None in the last
// 3 weeks, so a goal changed today (for a GIF) shows its own badge with nothing near it.
const WORKOUT_GOALS = [[81, 40, 60], [58, 60, 50], [21, 50, 60]]; // [days ago, from, to]
workout.goalOn = (i) => { let g = WORKOUT_GOALS[0][1]; for (const [ago, , to] of WORKOUT_GOALS) if (i <= ago) g = to; return g; };
for (const [ago, from, to] of WORKOUT_GOALS) workout.goalChanges[dayKey(addDays(now, -ago))] = { from, to };
fill(workout, (i, d) => {
  const trend = 0.5 + 0.45 * (1 - i / DAYS_BACK);
  form = Math.min(1.4, Math.max(0.1, form * 0.8 + trend * 0.2 + (rand() - 0.5) * 0.3));
  if (i === 0) return 3;
  if (i >= 47 && i <= 53) return 0;
  const r = RHYTHM[d.getDay()];
  if (rand() > 0.3 + 0.55 * form * r) return 0;
  return Math.max(1, Math.min(12, Math.round(6 * form * r + (rand() - 0.5) * 3)));
});

const state = newState(nowIso);
// The strip shows ~3½ tabs at 364 px: the group and Workout come first so a groups GIF needs no scrolling.
state.trackers = [water, reading, studies, workout, focus, paid];
state.settings.activeTrackerId = studies.id;
state.settings.currency = 'GBP';
state.settings.closeAction = 'tray';
const gid = groupWith(state, reading.id, water.id);
if (gid) renameGroup(state, gid, 'Habits');
state.settings.openGroup = null;

process.stdout.write(JSON.stringify(state, null, 2) + '\n');
