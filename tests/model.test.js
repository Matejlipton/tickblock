import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDays, averageLastDays, bestExcept, changeDay, countOf, dayKey, dayLabel, defaultState,
  goalOf, heatLevel, heatmapStart, isDayKey, looksLikeState, milestoneCrossed, mondayOf,
  parseDayKey, pinMissingGoals, progress, setGoal, streakInfo, total, weekTotal,
} from '../src/model.js';

const NOW = '2026-11-22T10:00:00.000Z';

/** State with `days` given as { 'YYYY-MM-DD': count } or { key: { count, goal } }. */
function mk(days = {}, goal = 10) {
  const s = defaultState();
  s.goal = goal;
  for (const [k, v] of Object.entries(days)) {
    s.days[k] = typeof v === 'number' ? { count: v, times: [], goal } : { times: [], ...v };
  }
  return s;
}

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

  it('finds the Monday of a week', () => {
    assert.equal(dayKey(mondayOf(parseDayKey('2026-11-22'))), '2026-11-16'); // Sunday
    assert.equal(dayKey(mondayOf(parseDayKey('2026-11-16'))), '2026-11-16'); // Monday
  });

  it('formats labels', () => {
    assert.equal(dayLabel(parseDayKey('2026-11-22')), 'SUN 22 NOV');
  });
});

describe('reading state', () => {
  it('counts, falls back to the current goal, totals and bests', () => {
    const s = mk({ '2026-11-20': 4, '2026-11-21': { count: 9, goal: 5 } }, 10);
    assert.equal(countOf(s, '2026-11-20'), 4);
    assert.equal(countOf(s, '2026-11-19'), 0);
    assert.equal(goalOf(s, '2026-11-21'), 5);
    assert.equal(goalOf(s, '2026-11-19'), 10);
    assert.equal(total(s), 13);
    assert.equal(bestExcept(s, null), 9);
    assert.equal(bestExcept(s, '2026-11-21'), 4);
  });

  it('reports progress', () => {
    assert.deepEqual(progress(mk({ '2026-11-22': 3 }), '2026-11-22'), { count: 3, goal: 10, done: false, pct: 30 });
    assert.equal(progress(mk({ '2026-11-22': 12 }), '2026-11-22').done, true);
  });

  it('sums the Monday–Sunday week', () => {
    const s = mk({ '2026-11-15': 100, '2026-11-16': 1, '2026-11-19': 2, '2026-11-22': 3, '2026-11-23': 100 });
    assert.equal(weekTotal(s, '2026-11-22'), 6);
  });

  it('averages the last n days including today', () => {
    assert.equal(averageLastDays(mk({ '2026-11-22': 7, '2026-11-16': 7, '2026-11-15': 99 }), '2026-11-22', 7), 2);
  });

  it('shades the heatmap', () => {
    assert.deepEqual([0, 4, 5, 9, 10, 14, 15].map((n) => heatLevel(n, 10)), [0, 1, 2, 2, 3, 3, 4]);
  });

  it('starts the heatmap on a Monday', () => {
    const start = heatmapStart('2026-11-22', 18);
    assert.equal(dayKey(start), '2026-07-20');
    assert.equal(start.getDay(), 1);
  });

  it('detects milestones only when crossed', () => {
    assert.equal(milestoneCrossed(9, 10), 10);
    assert.equal(milestoneCrossed(24, 26), 25);
    assert.equal(milestoneCrossed(10, 11), undefined);
    assert.equal(milestoneCrossed(0, 0), undefined);
  });

  it('sanity-checks loaded data', () => {
    assert.ok(looksLikeState(defaultState()));
    for (const bad of [null, {}, { goal: 10 }, { days: {} }, 'x']) assert.equal(looksLikeState(bad), false);
  });
});

describe('streaks', () => {
  const T = '2026-11-22';

  it('is zero for an empty history', () => {
    assert.deepEqual(streakInfo(mk(), T), { streak: 0, todayMet: false });
  });

  it('counts today plus consecutive goal days before it', () => {
    const s = mk({ '2026-11-22': 10, '2026-11-21': 12, '2026-11-20': 10, '2026-11-19': 3 });
    assert.deepEqual(streakInfo(s, T), { streak: 3, todayMet: true });
  });

  it('keeps yesterday’s streak "at risk" while today is unfinished', () => {
    const s = mk({ '2026-11-22': 3, '2026-11-21': 10, '2026-11-20': 10 });
    assert.deepEqual(streakInfo(s, T), { streak: 2, todayMet: false });
  });

  it('breaks on a missed day', () => {
    assert.equal(streakInfo(mk({ '2026-11-20': 10 }), T).streak, 0);
  });

  it('judges each day by the goal it had', () => {
    const s = mk({ '2026-11-21': { count: 5, goal: 5 }, '2026-11-20': { count: 9, goal: 10 } }, 10);
    assert.equal(streakInfo(s, T).streak, 1);
  });

  it('runs across month boundaries', () => {
    const s = mk({ '2026-12-01': 10, '2026-11-30': 10, '2026-11-29': 10 });
    assert.equal(streakInfo(s, '2026-12-01').streak, 3);
  });
});

describe('changing state', () => {
  const T = '2026-11-22';

  it('+1 today adds a timestamp and the current goal', () => {
    const s = mk({}, 8);
    assert.equal(changeDay(s, T, 1, T, NOW), true);
    assert.deepEqual(s.days[T], { count: 1, times: [NOW], goal: 8 });
  });

  it('undo removes the last timestamp, and the day once it reaches zero', () => {
    const s = mk({}, 10);
    changeDay(s, T, 1, T, 'a');
    changeDay(s, T, 1, T, 'b');
    changeDay(s, T, -1, T, 'c');
    assert.deepEqual(s.days[T].times, ['a']);
    assert.equal(changeDay(s, T, -1, T, 'd'), true);
    assert.equal(T in s.days, false);
  });

  it('removing from an empty day does nothing', () => {
    const s = mk();
    assert.equal(changeDay(s, T, -1, T, NOW), false);
    assert.deepEqual(s.days, {});
  });

  it('editing a past day pins its goal so later goal changes don’t rewrite it', () => {
    const s = mk({}, 10);
    changeDay(s, '2026-11-01', 1, T, NOW);
    assert.deepEqual(s.days['2026-11-01'], { count: 1, times: [], goal: 10 });
    setGoal(s, 3, T);
    assert.equal(goalOf(s, '2026-11-01'), 10);
  });

  it('editing a past day keeps the goal it already had', () => {
    const s = mk({ '2026-11-01': { count: 2, goal: 4 } }, 10);
    changeDay(s, '2026-11-01', 1, T, NOW);
    assert.equal(s.days['2026-11-01'].goal, 4);
  });

  it('today follows goal changes', () => {
    const s = mk({ [T]: 3 }, 10);
    setGoal(s, 6, T);
    assert.equal(goalOf(s, T), 6);
  });

  it('clamps and rounds the goal', () => {
    const s = mk();
    assert.equal(setGoal(s, 0, T), 1);
    assert.equal(setGoal(s, 999, T), 500);
    assert.equal(setGoal(s, 7.6, T), 8);
  });

  it('pins goals that older files left out', () => {
    const s = mk({}, 7);
    s.days['2026-01-01'] = { count: 3, times: [] };
    s.days['2026-01-02'] = { count: 3, times: [], goal: 2 };
    assert.equal(pinMissingGoals(s), 1);
    assert.equal(s.days['2026-01-01'].goal, 7);
    assert.equal(s.days['2026-01-02'].goal, 2);
  });
});
