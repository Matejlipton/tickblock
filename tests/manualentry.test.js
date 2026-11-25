import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_MINUTES, atIso, checkManual, clockText, minutesOfDay, parseClock } from '../src/manualentry.js';
import { dayKey } from '../src/model.js';

const T = '2026-11-22';
/** A local moment on T, as the epoch ms `checkManual` gets from Date.now(). */
const at = (h, m, s = 0, ms = 0) => new Date(2026, 10, 22, h, m, s, ms).getTime();

describe('parseClock', () => {
  it('reads 9:05, 09:05, 905 and 0905', () => {
    for (const text of ['9:05', '09:05', '905', '0905']) assert.equal(parseClock(text), 9 * 60 + 5, text);
  });

  it('reads the edges of the day', () => {
    assert.equal(parseClock('00:00'), 0);
    assert.equal(parseClock('0:00'), 0);
    assert.equal(parseClock('000'), 0);
    assert.equal(parseClock('0000'), 0);
    assert.equal(parseClock('23:59'), 1439);
    assert.equal(parseClock('2359'), 1439);
    assert.equal(parseClock('12:00'), 720);
  });

  it('ignores spaces around it', () => {
    assert.equal(parseClock('  9:05 '), 545);
  });

  it('rejects impossible or unclear times', () => {
    for (const bad of ['24:00', '2400', '9:60', '960', '25:00', '', '   ', 'abc', '9', '12', '9:5', '9:005', '12345', '9-05', '-9:05', '09:05pm', '9:05:00']) {
      assert.equal(parseClock(bad), undefined, JSON.stringify(bad));
    }
  });
});

describe('clock text and local time', () => {
  it('formats minutes since midnight as HH:MM', () => {
    assert.equal(clockText(0), '00:00');
    assert.equal(clockText(545), '09:05');
    assert.equal(clockText(1439), '23:59');
    assert.equal(parseClock(clockText(777)), 777, 'round trip');
  });

  it('reads the minute of the day from a local date', () => {
    assert.equal(minutesOfDay(new Date(2026, 10, 22, 9, 5, 59)), 545);
    assert.equal(minutesOfDay(new Date(2026, 10, 22, 0, 0)), 0);
  });

  it('makes the ISO timestamp of a local time on a local day', () => {
    const d = new Date(atIso(T, 9 * 60 + 5));
    assert.equal(dayKey(d), T, 'the local day is the one asked for');
    assert.equal(minutesOfDay(d), 545);
    assert.equal(d.getSeconds(), 0);
    assert.equal(atIso(T, 0), new Date(2026, 10, 22, 0, 0).toISOString());
    assert.equal(atIso(T, 1439), new Date(2026, 10, 22, 23, 59).toISOString());
  });
});

describe('checkManual', () => {
  it('accepts a time earlier today and returns its timestamp', () => {
    const r = checkManual({ clock: '9:05', today: T, nowMs: at(15, 30) });
    assert.deepEqual(r, { ok: true, at: atIso(T, 545) });
    assert.equal('sec' in r, false, 'no focus time unless asked for');
  });

  it('accepts the current minute, even a few seconds in', () => {
    assert.equal(checkManual({ clock: '15:30', today: T, nowMs: at(15, 30) }).ok, true);
    assert.equal(checkManual({ clock: '15:30', today: T, nowMs: at(15, 30, 59, 999) }).ok, true);
    assert.equal(checkManual({ clock: '00:00', today: T, nowMs: at(0, 0, 12) }).ok, true);
  });

  it('rejects a later minute', () => {
    assert.deepEqual(checkManual({ clock: '15:31', today: T, nowMs: at(15, 30, 59) }), { ok: false, error: 'future' });
    assert.deepEqual(checkManual({ clock: '23:59', today: T, nowMs: at(8, 0) }), { ok: false, error: 'future' });
  });

  it('rejects an unreadable time before anything else', () => {
    assert.deepEqual(checkManual({ clock: '24:00', today: T, nowMs: at(15, 30) }), { ok: false, error: 'clock' });
    assert.deepEqual(checkManual({ clock: '', minutes: 0, today: T, nowMs: at(15, 30) }), { ok: false, error: 'clock' });
  });

  it('turns focus minutes into seconds', () => {
    assert.deepEqual(checkManual({ clock: '9:05', minutes: 25, today: T, nowMs: at(15, 30) }), { ok: true, at: atIso(T, 545), sec: 1500 });
  });

  it('allows 1 to 600 whole minutes', () => {
    const run = (minutes) => checkManual({ clock: '9:05', minutes, today: T, nowMs: at(15, 30) });
    assert.deepEqual(run(0), { ok: false, error: 'minutes' });
    assert.equal(run(1).sec, 60);
    assert.equal(run(MAX_MINUTES).sec, 36000);
    assert.deepEqual(run(601), { ok: false, error: 'minutes' });
    assert.deepEqual(run(-5), { ok: false, error: 'minutes' });
    assert.deepEqual(run(2.5), { ok: false, error: 'minutes' });
    assert.deepEqual(run(Number.NaN), { ok: false, error: 'minutes' });
  });

  it('reports a future time before bad minutes', () => {
    assert.deepEqual(checkManual({ clock: '23:00', minutes: 0, today: T, nowMs: at(8, 0) }), { ok: false, error: 'future' });
  });

  it('every time of a day already over is in the past', () => {
    // the app still shows yesterday for a moment after midnight
    const next = new Date(2026, 10, 23, 0, 5).getTime();
    assert.equal(checkManual({ clock: '23:59', today: T, nowMs: next }).ok, true);
  });
});
