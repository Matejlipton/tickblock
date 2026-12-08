import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  activeTracker, addDays, addEntry, barLit, averageLastDays, bestExcept, centsPerHour, countOf, dayKey, dayLabel, earnedOn, earnedTotal, earnedWeek,
  cleanEntryName, daySessions, entriesOf, recentEntryNames, ENTRY_NAME_MAX, focusSecOn, focusSecWeek, lastAmount, sessionsTotal,
  checkerOrder, dayFill, goalChangeOn, goalMet, goalOf, goalText, heatmapStart, isDayKey, milestoneCrossed, mondayOf, parseDayKey,
  progress, removeLastEntry, setGoal, streakInfo, tabProgress, total, weekTotal,
} from '../src/model.js';
import { createTracker, newState } from '../src/trackers.js';
import { NOW, addLegacyTimeOnly, mkTracker } from './helpers.js';

const T = '2026-11-22';

describe('dates', () => {
  it('round-trips day keys in local time', () => {
    assert.equal(dayKey(new Date(2026, 10, 22, 23, 59)), '2026-11-22');
    assert.equal(dayKey(parseDayKey('2026-01-05')), '2026-01-05');
  });

  it('accepts only real calendar dates', () => {
    assert.ok(isDayKey('2026-11-22'));
    assert.ok(isDayKey('2024-02-29'));
    for (const bad of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-11-00', '2026-1-22', '22-11-2026', '', null, 20261122]) {
      assert.equal(isDayKey(bad), false, String(bad));
    }
  });

  it('adds days across month, year and daylight-saving changes', () => {
    assert.equal(dayKey(addDays(parseDayKey('2026-01-31'), 1)), '2026-02-01');
    assert.equal(dayKey(addDays(parseDayKey('2026-12-31'), 1)), '2027-01-01');
    assert.equal(dayKey(addDays(parseDayKey('2026-03-28'), 2)), '2026-03-30'); // EU DST starts 29 Mar
    assert.equal(dayKey(addDays(parseDayKey('2026-10-25'), -1)), '2026-10-24'); // EU DST ends 25 Oct
  });

  it('finds the Monday of a week and formats labels', () => {
    assert.equal(dayKey(mondayOf(parseDayKey('2026-11-22'))), '2026-11-16'); // Sunday
    assert.equal(dayKey(mondayOf(parseDayKey('2026-11-16'))), '2026-11-16'); // Monday
    assert.equal(dayLabel(parseDayKey('2026-11-22')), 'SUN 22 NOV');
  });
});

describe('active tracker', () => {
  it('follows settings, skipping archived trackers', () => {
    const s = newState(NOW);
    const water = createTracker({ name: 'Water' }, NOW, s.trackers.map((t) => t.id));
    s.trackers.push(water);
    s.settings.activeTrackerId = water.id;
    assert.equal(activeTracker(s), water);
    water.archived = true;
    assert.equal(activeTracker(s), s.trackers[0]);
    s.settings.activeTrackerId = 'missing';
    assert.equal(activeTracker(s), s.trackers[0]);
  });
});

describe('reading a tracker', () => {
  it('sums entries, falls back to the current goal, totals and bests', () => {
    const t = mkTracker({ '2026-11-20': 4, '2026-11-21': { count: 9, goal: 5 } });
    t.days['2026-11-19'] = { goal: 10, events: [{ v: 250 }, { v: 250 }] };
    assert.equal(countOf(t, '2026-11-20'), 4);
    assert.equal(countOf(t, '2026-11-19'), 500);
    assert.equal(entriesOf(t, '2026-11-19'), 2);
    assert.equal(countOf(t, '2026-11-18'), 0);
    assert.equal(goalOf(t, '2026-11-21'), 5);
    assert.equal(goalOf(t, '2026-11-18'), 10);
    assert.equal(total(t), 513);
    assert.equal(bestExcept(t, null), 500);
    assert.equal(bestExcept(t, '2026-11-19'), 9);
  });

  it('reports progress, with or without a goal', () => {
    assert.deepEqual(progress(mkTracker({ [T]: 3 }), T), { count: 3, goal: 10, done: false, pct: 30 });
    assert.equal(progress(mkTracker({ [T]: 12 }), T).done, true);
    assert.deepEqual(progress(mkTracker({ [T]: 3 }, { goal: null }), T), { count: 3, goal: null, done: false, pct: null });
  });

  it('sums the Monday–Sunday week and averages the last days', () => {
    const t = mkTracker({ '2026-11-15': 100, '2026-11-16': 1, '2026-11-19': 2, '2026-11-22': 3, '2026-11-23': 100 });
    assert.equal(weekTotal(t, T), 6);
    assert.equal(averageLastDays(mkTracker({ [T]: 7, '2026-11-16': 7, '2026-11-15': 99 }), T, 7), 2);
  });

  it('gives tabs a capped percentage and a done flag', () => {
    assert.deepEqual(tabProgress(mkTracker({ [T]: 6 }), T), { count: 6, goal: 10, done: false, pct: 60 });
    assert.deepEqual(tabProgress(mkTracker({ [T]: 25 }), T), { count: 25, goal: 10, done: true, pct: 100 });
    assert.deepEqual(tabProgress(mkTracker({ [T]: 2 }, { goal: null }), T), { count: 2, goal: null, done: false, pct: null });
  });

  it('fills a heatmap day as a checkerboard: corners + centre diagonally, then the edges bottom-up', () => {
    assert.deepEqual(checkerOrder(3), [[0, 0], [0, 2], [1, 1], [2, 0], [2, 2], [2, 1], [1, 0], [1, 2], [0, 1]]);
    const four = checkerOrder(4);
    assert.equal(four.length, 16);
    assert.ok(four.slice(0, 8).every(([r, c]) => (r + c) % 2 === 0), 'first half is one chessboard colour');
  });

  it('maps a day to lit mini-squares: one entry shows, only the goal is solid, 150% is super', () => {
    const lit = (n, goal) => dayFill(n, goal).lit;
    assert.deepEqual([0, 1, 4, 5, 9, 10, 14].map((n) => lit(n, 10)), [0, 1, 4, 5, 8, 9, 9]);
    assert.deepEqual(dayFill(1, 100), { lit: 1, solid: false, super: false }); // tiny progress still visible
    assert.deepEqual(dayFill(99, 100), { lit: 8, solid: false, super: false }); // not solid until the goal
    assert.deepEqual(dayFill(10, 10), { lit: 9, solid: true, super: false });
    assert.deepEqual(dayFill(15, 10), { lit: 9, solid: true, super: true });
    assert.deepEqual(dayFill(1, null), { lit: 9, solid: true, super: false }); // no goal: any entry is full
    assert.deepEqual(dayFill(0, null), { lit: 0, solid: false, super: false });
  });

  it('starts the heatmap on a Monday', () => {
    const start = heatmapStart(T, 18);
    assert.equal(dayKey(start), '2026-07-20');
    assert.equal(start.getDay(), 1);
  });

  it('detects milestones only when crossed', () => {
    assert.equal(milestoneCrossed(9, 10), 10);
    assert.equal(milestoneCrossed(24, 26), 25);
    assert.equal(milestoneCrossed(10, 11), undefined);
    assert.equal(milestoneCrossed(240, 490), 250);
    assert.equal(milestoneCrossed(0, 250), 250); // one +250 step passes 10, 25, 50, 100 and 250: announce 250
  });
});

describe('streaks', () => {
  it('is zero for an empty history', () => {
    assert.deepEqual(streakInfo(mkTracker(), T), { streak: 0, todayMet: false });
  });

  it('counts today plus consecutive goal days before it', () => {
    const t = mkTracker({ [T]: 10, '2026-11-21': 12, '2026-11-20': 10, '2026-11-19': 3 });
    assert.deepEqual(streakInfo(t, T), { streak: 3, todayMet: true });
  });

  it('keeps yesterday’s streak "at risk" while today is unfinished', () => {
    assert.deepEqual(streakInfo(mkTracker({ [T]: 3, '2026-11-21': 10, '2026-11-20': 10 }), T), { streak: 2, todayMet: false });
  });

  it('breaks on a missed day', () => {
    assert.equal(streakInfo(mkTracker({ '2026-11-20': 10 }), T).streak, 0);
  });

  it('judges each day by the goal it had', () => {
    const t = mkTracker({ '2026-11-21': { count: 5, goal: 5 }, '2026-11-20': { count: 9, goal: 10 } });
    assert.equal(streakInfo(t, T).streak, 1);
  });

  it('with no goal, any entry keeps the streak', () => {
    const t = mkTracker({ [T]: 1, '2026-11-21': 1, '2026-11-19': 4 }, { goal: null });
    assert.deepEqual(streakInfo(t, T), { streak: 2, todayMet: true });
    assert.equal(goalMet(t, '2026-11-20'), false);
  });

  it('runs across month boundaries', () => {
    assert.equal(streakInfo(mkTracker({ '2026-12-01': 10, '2026-11-30': 10, '2026-11-29': 10 }), '2026-12-01').streak, 3);
  });
});

describe('money', () => {
  const paid = (rateCents = 150) => {
    const t = mkTracker();
    t.money = { enabled: true, rateCents, currency: 'USD', askEachTime: false };
    return t;
  };

  it('records nothing while money is off', () => {
    const t = mkTracker();
    t.money.rateCents = 150;
    assert.equal('cents' in addEntry(t, T, T, NOW), false);
    assert.equal(earnedTotal(t), 0);
  });

  it('records the rate, or the amount typed for this +1', () => {
    const t = paid(150);
    addEntry(t, T, T, NOW);
    addEntry(t, T, T, NOW, { cents: 275 });
    assert.deepEqual(t.days[T].events.map((e) => e.cents), [150, 275]);
    assert.equal(earnedOn(t, T), 425);
  });

  it('a focus session is a normal +1 marked `session`, with its seconds when time is logged', () => {
    const t = paid(150);
    const logged = addEntry(t, T, T, NOW, { sec: 1499.6, session: true });
    assert.deepEqual(logged, { at: NOW, v: 1, cents: 150, sec: 1500, session: true });
    const noTime = addEntry(t, T, T, NOW, { session: true }); // LOG TIME off
    assert.deepEqual(noTime, { at: NOW, v: 1, cents: 150, session: true });
    const manual = addEntry(t, T, T, NOW);
    assert.equal('sec' in manual || 'session' in manual, false);
    assert.equal(countOf(t, T), 3);
  });

  it('an older time-only save adds no count, no money, and does not keep a streak', () => {
    const t = mkTracker({}, { goal: null });
    t.money.enabled = true;
    addLegacyTimeOnly(t, T, 600);
    assert.equal(countOf(t, T), 0);
    assert.equal(earnedOn(t, T), 0);
    assert.equal(goalMet(t, T), false);
  });

  it('stamps an entry logged by hand with the time given, still at the end of the day', () => {
    const t = paid(150);
    const early = new Date(2026, 10, 22, 8, 30).toISOString();
    addEntry(t, T, T, NOW);
    const entry = addEntry(t, T, T, NOW, { at: early, session: true, sec: 600, cents: 90 });
    assert.deepEqual(entry, { at: early, v: 1, cents: 90, sec: 600, session: true });
    assert.equal(t.days[T].events.at(-1), entry, 'the order of entries is the order they were added');
    assert.equal(removeLastEntry(t, T), entry, 'undo takes it back');
    assert.equal(addEntry(t, T, T, NOW, { at: undefined }).at, NOW, 'no `at` = the moment given');
  });

  it('keeps past amounts when the rate changes, and undo removes the amount', () => {
    const t = paid(150);
    addEntry(t, T, T, NOW);
    t.money.rateCents = 200;
    addEntry(t, T, T, NOW);
    assert.equal(earnedOn(t, T), 350);
    removeLastEntry(t, T);
    assert.equal(earnedOn(t, T), 150);
  });

  it('gives manual past-day entries the current rate', () => {
    const t = paid(120);
    addEntry(t, '2026-11-01', T, NOW, { manual: true });
    assert.deepEqual(t.days['2026-11-01'].events[0], { at: NOW, v: 1, cents: 120, manual: true });
  });

  it('sums earnings by week and all-time', () => {
    const t = paid(100);
    for (const k of ['2026-11-15', '2026-11-16', '2026-11-22', '2026-11-22']) addEntry(t, k, T, NOW);
    assert.equal(earnedWeek(t, T), 300); // Mon 16 – Sun 22
    assert.equal(earnedTotal(t), 400);
  });

  it('remembers the last amount for "ask each time"', () => {
    const t = paid(100);
    assert.equal(lastAmount(t), 100); // nothing logged yet: the rate
    addEntry(t, '2026-11-20', T, NOW, { cents: 333 });
    addEntry(t, '2026-11-18', T, NOW, { cents: 111 });
    assert.equal(lastAmount(t), 333); // latest day wins, not latest typed
  });
});

describe('changing a tracker', () => {
  it('+1 today adds a timestamped entry of the tracker’s step and the current goal', () => {
    const t = mkTracker({}, { goal: 8, step: 250 });
    addEntry(t, T, T, NOW);
    assert.deepEqual(t.days[T], { goal: 8, events: [{ at: NOW, v: 250 }] });
    assert.equal(countOf(t, T), 250);
  });

  it('undo removes the last entry, and the day once it is empty', () => {
    const t = mkTracker();
    addEntry(t, T, T, 'a');
    addEntry(t, T, T, 'b');
    addLegacyTimeOnly(t, T, 600, 'time');
    assert.equal(removeLastEntry(t, T).at, 'b', 'undo skips an (older) time-only save');
    assert.deepEqual(t.days[T].events.map((e) => e.at), ['a', 'time']);
    t.days[T].events.pop();
    assert.deepEqual(t.days[T].events, [{ at: 'a', v: 1 }]);
    removeLastEntry(t, T);
    assert.equal(T in t.days, false);
  });

  it('removing from an empty day does nothing', () => {
    const t = mkTracker();
    assert.equal(removeLastEntry(t, T), null);
    assert.deepEqual(t.days, {});
  });

  it('editing a past day marks the entry manual and pins that day’s goal', () => {
    const t = mkTracker();
    addEntry(t, '2026-11-01', T, NOW, { manual: true });
    assert.deepEqual(t.days['2026-11-01'], { goal: 10, events: [{ at: NOW, v: 1, manual: true }] });
    setGoal(t, 3, T);
    assert.equal(goalOf(t, '2026-11-01'), 10);
  });

  it('editing a past day keeps the goal it already had', () => {
    const t = mkTracker({ '2026-11-01': { count: 2, goal: 4 } });
    addEntry(t, '2026-11-01', T, NOW, { manual: true });
    assert.equal(goalOf(t, '2026-11-01'), 4);
  });

  it('today follows goal changes, including "no goal"', () => {
    const t = mkTracker({ [T]: 3 });
    setGoal(t, 6, T);
    assert.equal(goalOf(t, T), 6);
    setGoal(t, null, T);
    assert.equal(goalOf(t, T), null);
  });

  it('clamps and rounds the goal', () => {
    const t = mkTracker();
    assert.equal(setGoal(t, 0, T), 1);
    assert.equal(setGoal(t, 1e9, T), 100000);
    assert.equal(setGoal(t, 7.6, T), 8);
  });
});

describe('goal changes', () => {
  const LATER = '2026-11-25'; // mkTracker() trackers are created on T

  it('records the day the goal went up or down, with before → after', () => {
    const t = mkTracker();
    setGoal(t, 12, LATER);
    assert.deepEqual(t.goalChanges, { [LATER]: { from: 10, to: 12 } });
    assert.deepEqual(goalChangeOn(t, LATER), { from: 10, to: 12, dir: 'up' });
    setGoal(t, 4, '2026-11-26');
    assert.equal(goalChangeOn(t, '2026-11-26')?.dir, 'down');
    assert.equal(goalChangeOn(t, '2026-11-27'), null);
  });

  it('keeps one net change per day, and none once back where it started', () => {
    const t = mkTracker();
    for (const g of [11, 12, 13, 12]) setGoal(t, g, LATER);
    assert.deepEqual(goalChangeOn(t, LATER), { from: 10, to: 12, dir: 'up' });
    setGoal(t, 9, LATER);
    assert.equal(goalChangeOn(t, LATER)?.dir, 'down');
    setGoal(t, 10, LATER);
    assert.deepEqual(t.goalChanges, {});
  });

  it('NO GOAL counts as below any goal', () => {
    const t = mkTracker();
    setGoal(t, null, LATER);
    assert.deepEqual(goalChangeOn(t, LATER), { from: 10, to: null, dir: 'down' });
    setGoal(t, 3, '2026-11-26');
    assert.deepEqual(goalChangeOn(t, '2026-11-26'), { from: null, to: 3, dir: 'up' });
    assert.equal(goalText(null), 'NONE');
    assert.equal(goalText(3), '3');
  });

  it("a clamped value that doesn't change the goal records nothing", () => {
    const t = mkTracker({}, { goal: 100000 });
    setGoal(t, 1e9, LATER);
    assert.deepEqual(t.goalChanges, {});
  });

  it('the day the tracker was created sets its starting goal, not a change', () => {
    const t = mkTracker();
    setGoal(t, 4, T);
    assert.deepEqual(t.goalChanges, {});
  });

  it("works on a day with no entries and doesn't create one", () => {
    const t = mkTracker();
    setGoal(t, 12, LATER);
    assert.deepEqual(t.days, {});
  });
});

describe('focus time', () => {
  // T (2026-11-22) is a Sunday: its week runs Mon 16 … Sun 22.
  const focused = () => {
    const t = mkTracker();
    addEntry(t, T, T, NOW, { sec: 1500, session: true });
    addLegacyTimeOnly(t, T, 600);
    addEntry(t, T, T, NOW); // a manual +1 has no time
    addEntry(t, T, T, NOW, { session: true }); // a session saved with LOG TIME off
    addEntry(t, '2026-11-16', T, NOW, { sec: 1500, session: true });
    addEntry(t, '2026-11-15', T, NOW, { sec: 3000 }); // the week before (an older entry: time, no flag)
    return t;
  };

  it('sums seconds per day and per Monday–Sunday week, older time-only saves included', () => {
    const t = focused();
    assert.equal(focusSecOn(t, T), 2100);
    assert.equal(focusSecOn(t, '2026-11-20'), 0);
    assert.equal(focusSecWeek(t, T), 3600);
  });

  it('counts sessions saved as +1, with or without time; not time-only saves or manual +1s', () => {
    assert.equal(sessionsTotal(focused()), 4);
    assert.equal(sessionsTotal(mkTracker({ [T]: 5 })), 0);
  });

  it("lists a day's sessions in order with local save time and length; other +1s are counted", () => {
    const at = new Date(2026, 10, 22, 9, 5).toISOString(); // 09:05 local
    const t = mkTracker();
    addEntry(t, T, T, at, { sec: 1500, session: true });
    addEntry(t, T, T, at);                       // manual +1
    addEntry(t, T, T, at, { session: true });    // LOG TIME off
    addLegacyTimeOnly(t, T, 600, at);
    assert.deepEqual(daySessions(t, T), {
      sessions: [
        { time: '09:05', sec: 1500, timeOnly: false },
        { time: '09:05', sec: 0, timeOnly: false },
        { time: '09:05', sec: 600, timeOnly: true },
      ],
      named: [],
      other: 1,
      otherPaid: [],
    });
    assert.deepEqual(daySessions(t, '2026-01-01'), { sessions: [], named: [], other: 0, otherPaid: [] }, 'empty day');
    t.days[T].events.push({ v: 1, session: true }); // no timestamp: listed first
    assert.equal(daySessions(t, T).sessions[0].time, '');
    assert.equal(daySessions(t, T).sessions.length, 4);
  });

  it('lists a backdated session by its time, equal times in the order saved', () => {
    const at = (h, m) => new Date(2026, 10, 22, h, m).toISOString();
    const t = mkTracker();
    addEntry(t, T, T, at(14, 0), { sec: 1500, session: true });
    addEntry(t, T, T, at(14, 0), { sec: 600, session: true });          // same minute: stays after the one above
    addEntry(t, T, T, at(9, 5), { sec: 1800, session: true });           // added last, happened first
    addEntry(t, T, T, NOW, { at: at(11, 40), session: true });           // by hand, no time logged
    const list = daySessions(t, T).sessions;
    assert.deepEqual(list.map((s) => [s.time, s.sec]), [['09:05', 1800], ['11:40', 0], ['14:00', 1500], ['14:00', 600]]);
  });

  it('gives each session what it earned, and sums the other +1s on money trackers, as typed', () => {
    const t = mkTracker();
    t.money.enabled = true;
    t.money.rateCents = 500;
    addEntry(t, T, T, NOW, { sec: 1500, session: true });              // the rate: £5
    addEntry(t, T, T, NOW, { sec: 900, session: true, cents: 1250 });  // asked: £12.50
    addEntry(t, T, T, NOW);                                            // manual +1: £5
    addEntry(t, T, T, NOW, { cents: 175 });                            // manual +1: £1.75
    addEntry(t, T, T, NOW, { cents: 521, orig: { cents: 400, currency: 'GBP' } }); // manual +1: typed as £4
    addEntry(t, T, T, NOW, { session: true, cents: 260, orig: { cents: 200, currency: 'GBP' } });
    addLegacyTimeOnly(t, T, 600);                                      // time only: no money
    const { sessions, other, otherPaid } = daySessions(t, T);
    const usd = (cents) => ({ cents, currency: 'USD' });
    const gbp = (cents) => ({ cents, currency: 'GBP' });
    assert.deepEqual(sessions.map((s) => s.paid), [usd(500), usd(1250), gbp(200), undefined]);
    assert.equal(other, 3);
    assert.deepEqual(otherPaid, [usd(675), gbp(400)]);
  });

  it('earnings per focused hour come from focus sessions only', () => {
    const t = mkTracker();
    t.money.enabled = true;
    t.money.rateCents = 500;
    assert.equal(centsPerHour(t), null, 'no focused time yet');
    addEntry(t, T, T, NOW, { sec: 1800, session: true }); // £5 in 30 min
    addEntry(t, T, T, NOW);                                // £5 with no time: ignored
    addEntry(t, T, T, NOW, { session: true });             // £5, time not logged: ignored
    addLegacyTimeOnly(t, T, 1800);                         // 30 min, no money
    assert.equal(centsPerHour(t), 500, '£5 over 1 h');
  });
});

describe('undo and older time-only saves', () => {
  it('has nothing to undo on a day with only time-only saves (the count is 0)', () => {
    const t = mkTracker();
    addLegacyTimeOnly(t, T, 600);
    assert.equal(removeLastEntry(t, T), null);
    assert.equal(t.days[T].events.length, 1, 'the saved time stays');
  });
});

describe('loading bar', () => {
  it('lights stripes by share of the goal, full only at the goal', () => {
    assert.equal(barLit(0, 4, 58), 0);
    assert.equal(barLit(1, 4, 58), 14);
    assert.equal(barLit(2, 4, 58), 29);
    assert.equal(barLit(3, 4, 58), 43);
    assert.equal(barLit(4, 4, 58), 58);
    assert.equal(barLit(9, 4, 58), 58, 'past the goal stays full');
    assert.equal(barLit(99, 100, 58), 57, 'one short is not full');
  });

  it('shows the first +1 even on a big goal, nothing without a goal', () => {
    assert.equal(barLit(1, 1000, 58), 1);
    assert.equal(barLit(5, null, 58), 0);
    assert.equal(barLit(5, 10, 0), 0);
  });
});

describe('names on entries', () => {
  it('cleans a name to one trimmed line of at most ENTRY_NAME_MAX characters', () => {
    assert.equal(cleanEntryName('  Chapter   3\n '), 'Chapter 3');
    assert.equal(cleanEntryName('x'.repeat(ENTRY_NAME_MAX + 10)), 'x'.repeat(ENTRY_NAME_MAX));
    assert.equal(cleanEntryName(`${'a'.repeat(ENTRY_NAME_MAX - 1)} b`), 'a'.repeat(ENTRY_NAME_MAX - 1), 'no trailing space after the cut');
    assert.equal(cleanEntryName('😀'.repeat(ENTRY_NAME_MAX + 1)).length, ENTRY_NAME_MAX * 2, 'counts characters, not UTF-16 halves');
    assert.equal(cleanEntryName('   '), undefined);
    assert.equal(cleanEntryName(''), undefined);
    assert.equal(cleanEntryName(42), undefined);
    assert.equal(cleanEntryName(undefined), undefined);
  });

  it('stores a name on the entry only when one was given', () => {
    const t = mkTracker();
    assert.equal(addEntry(t, T, T, NOW, { name: '  Essay  intro ' }).name, 'Essay intro');
    assert.equal('name' in addEntry(t, T, T, NOW, { name: '  ' }), false);
    assert.equal('name' in addEntry(t, T, T, NOW), false);
  });

  it('suggests recent names, newest first, each once whatever its case', () => {
    const t = mkTracker();
    addEntry(t, '2026-11-20', T, NOW, { name: 'Old' });
    addEntry(t, T, T, NOW, { name: 'Math' });
    addEntry(t, T, T, NOW, { name: 'Physics' });
    addEntry(t, T, T, NOW);
    addEntry(t, T, T, NOW, { name: 'math' });
    assert.deepEqual(recentEntryNames(t), ['math', 'Physics', 'Old']);
    assert.deepEqual(recentEntryNames(t, 2), ['math', 'Physics']);
    assert.deepEqual(recentEntryNames(mkTracker()), []);
  });

  it("lists a day's named +1s by time; sessions keep their name; the rest are counted", () => {
    const at = (h, m) => new Date(2026, 10, 22, h, m).toISOString();
    const t = mkTracker();
    t.money.enabled = true;
    t.money.rateCents = 500;
    addEntry(t, T, T, at(14, 0), { name: 'Chapter 4' });
    addEntry(t, T, T, at(9, 5), { name: 'Chapter 3', cents: 175 });
    addEntry(t, T, T, at(10, 0), { session: true, sec: 1500, name: 'Essay' });
    addEntry(t, T, T, at(11, 0));
    const { sessions, named, other, otherPaid } = daySessions(t, T);
    const usd = (cents) => ({ cents, currency: 'USD' });
    assert.deepEqual(named, [{ time: '09:05', name: 'Chapter 3', paid: usd(175) }, { time: '14:00', name: 'Chapter 4', paid: usd(500) }]);
    assert.equal(sessions[0].name, 'Essay');
    assert.equal(other, 1);
    assert.deepEqual(otherPaid, [usd(500)]);
  });
});
