import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_SEC, MIN_SEC, adjustTimer, cleanTimer, elapsedSec, finishTimer, formatClock, formatDuration, fraction, isDone, isFinished, isPaused, pauseTimer,
  nextRunMinutes, remainingSec, resumeTimer, startTimer, stepMinutes, timerSnapshot,
} from '../src/timer.js';
import { NOW } from './helpers.js';

const T0 = 1_000_000;
const MIN = 60_000;

describe('focus timer', () => {
  it('starts running with the time left taken from endsAt', () => {
    const t = startTimer('a', 25, T0, NOW);
    assert.equal(t.durationSec, 1500);
    assert.equal(isPaused(t), false);
    assert.equal(remainingSec(t, T0), 1500);
    assert.equal(remainingSec(t, T0 + 10 * MIN), 900);
    assert.equal(elapsedSec(t, T0 + 10 * MIN), 600);
    assert.equal(fraction(t, T0 + 10 * MIN), 0.4);
    assert.equal(isFinished(t, T0 + 25 * MIN - 1), false);
    assert.equal(isFinished(t, T0 + 25 * MIN), true);
    assert.equal(remainingSec(t, T0 + 99 * MIN), 0);
    assert.equal(fraction(t, T0 + 99 * MIN), 1);
  });

  it('never shows more time left than the session length (clock set back)', () => {
    const t = startTimer('a', 25, T0, NOW);
    assert.equal(remainingSec(t, T0 - 10 * MIN), 1500);
    assert.equal(elapsedSec(t, T0 - 10 * MIN), 0);
  });

  it('clamps the length to 1…180 minutes', () => {
    assert.equal(startTimer('a', 0, T0, NOW).durationSec, MIN_SEC);
    assert.equal(startTimer('a', 999, T0, NOW).durationSec, MAX_SEC);
  });

  it('pause freezes the time left; resume carries on from it; pauses are not focused time', () => {
    const t = startTimer('a', 25, T0, NOW);
    assert.equal(pauseTimer(t, T0 + 5 * MIN), true);
    assert.equal(pauseTimer(t, T0 + 6 * MIN), false);
    assert.equal(isPaused(t), true);
    assert.equal(remainingSec(t, T0 + 60 * MIN), 1200);
    assert.equal(isFinished(t, T0 + 60 * MIN), false, 'a paused timer never finishes');
    assert.equal(resumeTimer(t, T0 + 60 * MIN), true);
    assert.equal(resumeTimer(t, T0 + 60 * MIN), false);
    assert.equal(remainingSec(t, T0 + 70 * MIN), 600);
    assert.equal(elapsedSec(t, T0 + 70 * MIN), 900);
  });

  it('◀ ▶ change the time left only while paused, and keep focused time', () => {
    const t = startTimer('a', 25, T0, NOW);
    assert.equal(adjustTimer(t, 60), false, 'running');
    pauseTimer(t, T0 + 5 * MIN);
    assert.equal(adjustTimer(t, 60), true);
    assert.equal(remainingSec(t, 0), 1260);
    assert.equal(t.durationSec, 1560);
    assert.equal(elapsedSec(t, 0), 300);
    adjustTimer(t, -60);
    adjustTimer(t, -60);
    assert.equal(remainingSec(t, 0), 1140);
    assert.equal(elapsedSec(t, 0), 300);
  });

  it('sand follows the time left: taking time away empties the top, adding stretches the scale', () => {
    const t = startTimer('a', 25, T0, NOW);
    pauseTimer(t, T0); // nothing focused yet
    assert.equal(fraction(t, 0), 0);
    for (let i = 0; i < 20; i++) adjustTimer(t, -60); // 25 → 5 min
    assert.equal(remainingSec(t, 0), 300);
    assert.equal(fraction(t, 0), 0.8, 'a fifth of the sand left on top');
    assert.equal(elapsedSec(t, 0), 0, 'focused time unchanged');
    resumeTimer(t, T0);
    assert.equal(fraction(t, T0 + 150_000), 0.9, 'runs on at the same rate');
    assert.equal(fraction(t, T0 + 300_000), 1);

    const long = startTimer('a', 25, T0, NOW);
    pauseTimer(long, T0 + 5 * MIN);
    for (let i = 0; i < 15; i++) adjustTimer(long, 60); // 20 → 35 min left
    assert.equal(fraction(long, 0), 5 / 40, 'scale = 40 min');
  });

  it('◀ stops at one minute, ▶ at three hours, and never pushes the wrong way', () => {
    const t = startTimer('a', 2, T0, NOW);
    pauseTimer(t, T0 + 30_000); // 1:30 left
    assert.equal(adjustTimer(t, -60), true);
    assert.equal(remainingSec(t, 0), 60);
    assert.equal(adjustTimer(t, -60), false);
    const late = startTimer('a', 1, T0, NOW);
    pauseTimer(late, T0 + 20_000); // 0:40 left
    assert.equal(adjustTimer(late, -60), false, 'does not jump up to 1:00');
    const long = startTimer('a', 180, T0, NOW);
    pauseTimer(long, T0);
    assert.equal(adjustTimer(long, 60), false);
  });

  it('formats mm:ss, rounding up', () => {
    assert.equal(formatClock(1500), '25:00');
    assert.equal(formatClock(1476.2), '24:37');
    assert.equal(formatClock(0.4), '00:01');
    assert.equal(formatClock(0), '00:00');
    assert.equal(formatClock(6300), '105:00');
  });

  it("time's up holds the session at 0 (done) until SAVE or DISCARD, and survives a restart", () => {
    const t = startTimer('a', 25, T0, NOW);
    assert.equal(isDone(t), false);
    pauseTimer(t, T0 + 5 * MIN);
    assert.equal(isDone(t), false, 'paused with time left is not done');
    resumeTimer(t, T0 + 6 * MIN);
    finishTimer(t);
    assert.equal(isDone(t), true);
    assert.equal(isPaused(t), true);
    assert.equal(isFinished(t, T0 + 99 * MIN), false, 'finishes only once');
    assert.equal(remainingSec(t, 0), 0);
    assert.equal(elapsedSec(t, 0), 1500);
    assert.equal(fraction(t, 0), 1, 'all sand at the bottom');
    const back = cleanTimer(JSON.parse(JSON.stringify(t)), ['a']);
    assert.ok(back && isDone(back));
  });

  it('formats focused time short enough for a stat tile', () => {
    assert.equal(formatDuration(0), '0m');
    assert.equal(formatDuration(45.7), '45s', 'a short session is never hidden as 0m');
    assert.equal(formatDuration(59), '59s');
    assert.equal(formatDuration(60), '1m');
    assert.equal(formatDuration(1500), '25m');
    assert.equal(formatDuration(3600), '1h');
    assert.equal(formatDuration(6000), '1h 40m');
    assert.equal(formatDuration(99 * 3600 + 59 * 60), '99h 59m');
    assert.equal(formatDuration(142.5 * 3600), '142h');
  });

  it('cleans a timer read from disk', () => {
    const ok = startTimer('a', 25, T0, NOW);
    assert.deepEqual(cleanTimer(JSON.parse(JSON.stringify(ok)), ['a']), ok);
    assert.equal(cleanTimer(ok, ['b']), null, 'tracker gone');
    assert.equal(cleanTimer({ ...ok, endsAt: null }, ['a']), null, 'neither running nor paused');
    assert.equal(cleanTimer({ ...ok, pausedRemainingSec: 10 }, ['a']), null, 'both');
    assert.equal(cleanTimer({ ...ok, durationSec: 0 }, ['a']), null);
    assert.equal(cleanTimer('x', ['a']), null);
    const paused = cleanTimer({ ...ok, endsAt: null, pausedRemainingSec: 9999 }, ['a']);
    assert.equal(paused?.pausedRemainingSec, 1500, 'never more left than planned');
    const { plannedSec, ...older } = ok; // saved before plannedSec existed
    assert.equal(cleanTimer(older, ['a'])?.plannedSec, 1500);
  });
});

describe('taskbar snapshot', () => {
  it('is idle without a session', () => {
    assert.deepEqual(timerSnapshot(null), { kind: 'idle', endsAt: null, remainingSec: 0, scaleSec: 0, durationSec: 0, trackerName: '' });
  });

  it('carries endsAt while running and stays the same as time passes', () => {
    const t = startTimer('a', 25, T0, NOW);
    const s = timerSnapshot(t, 'Studies');
    assert.deepEqual(s, { kind: 'running', endsAt: T0 + 25 * MIN, remainingSec: 0, scaleSec: 1500, durationSec: 1500, trackerName: 'Studies' });
  });

  it('carries the time left while paused, on the sand scale after ‹ ›', () => {
    const t = startTimer('a', 25, T0, NOW);
    pauseTimer(t, T0 + 10 * MIN);
    assert.equal(timerSnapshot(t).kind, 'paused');
    assert.equal(timerSnapshot(t).remainingSec, 900);
    adjustTimer(t, -60);
    assert.equal(timerSnapshot(t).scaleSec, 1500, 'cutting time keeps the scale');
    adjustTimer(t, 60 * 30);
    assert.equal(timerSnapshot(t).scaleSec, t.durationSec, 'added time stretches it');
  });

  it('is done once time is up (paused at 0)', () => {
    const t = startTimer('a', 25, T0, NOW);
    finishTimer(t);
    assert.deepEqual([timerSnapshot(t).kind, timerSnapshot(t).remainingSec], ['done', 0]);
  });
});

describe('next run length (picked before starting)', () => {
  it('steps one minute at a time', () => {
    assert.equal(stepMinutes(25, 1), 26);
    assert.equal(stepMinutes(25, -1), 24);
  });

  it('stays within 1…180 minutes', () => {
    assert.equal(stepMinutes(MIN_SEC / 60, -1), MIN_SEC / 60);
    assert.equal(stepMinutes(MAX_SEC / 60, 1), MAX_SEC / 60);
    assert.equal(stepMinutes(1, -1), 1);
    assert.equal(stepMinutes(180, 1), 180);
  });

  it('uses the pick only for its own tracker, else the default', () => {
    const t = { id: 'a', focus: { minutes: 25 } };
    assert.equal(nextRunMinutes(null, t), 25);
    assert.equal(nextRunMinutes({ trackerId: 'a', minutes: 15 }, t), 15);
    assert.equal(nextRunMinutes({ trackerId: 'b', minutes: 15 }, t), 25);
  });

  it('a run started with the pick has that length', () => {
    const t = { id: 'a', focus: { minutes: 25 } };
    const run = startTimer('a', nextRunMinutes({ trackerId: 'a', minutes: 15 }, t), T0, NOW);
    assert.equal(run.durationSec, 900);
    assert.equal(run.plannedSec, 900);
  });
});
