import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { miniDisplay, miniNextTickMs, miniView, stepOpacity } from '../src/miniview.js';
import { addTracker, newState } from '../src/trackers.js';
import { finishTimer, pauseTimer, startTimer } from '../src/timer.js';
import { NOW } from './helpers.js';

const T0 = 1_000_000;

/** Two trackers: Tasks (no timer, active) and Studies (focus on, 25 min, cyan). */
function twoTrackers() {
  const s = newState(NOW);
  const studies = addTracker(s, NOW);
  studies.name = 'Studies';
  studies.color = 'cyan';
  studies.focus.enabled = true;
  s.settings.activeTrackerId = s.trackers[0].id;
  return { s, tasks: s.trackers[0], studies };
}

describe('mini timer view', () => {
  it('shows OFF for a tracker without a focus timer', () => {
    const { s } = twoTrackers();
    const v = miniView(s, null);
    assert.equal(v.kind, 'off');
    assert.equal(v.name, 'Tasks');
    assert.deepEqual(miniDisplay(v, T0), { clock: '', fraction: 0, icon: null, buttons: [], state: 'off' });
  });

  it('idle: the active tracker and its next run length (a one-off pick wins)', () => {
    const { s, studies } = twoTrackers();
    s.settings.activeTrackerId = studies.id;
    const v = miniView(s, null);
    assert.equal(v.kind, 'idle');
    assert.equal(v.color, 'cyan');
    assert.equal(miniDisplay(v, T0).clock, '25:00');
    assert.deepEqual(miniDisplay(v, T0).buttons, ['start']);
    assert.equal(miniDisplay(miniView(s, { trackerId: studies.id, minutes: 40 }), T0).clock, '40:00');
    assert.equal(miniDisplay(miniView(s, { trackerId: 'other', minutes: 40 }), T0).clock, '25:00');
  });

  it('follows the session even when another tab is active', () => {
    const { s, studies } = twoTrackers();
    s.timer = startTimer(studies.id, 25, T0, NOW);
    const v = miniView(s, null); // Tasks is the active tab
    assert.equal(v.name, 'Studies');
    assert.equal(v.kind, 'running');
    const d = miniDisplay(v, T0 + 10 * 60_000);
    assert.equal(d.clock, '15:00');
    assert.equal(d.fraction, 0.4);
    assert.equal(d.icon, 'play');
    assert.deepEqual(d.buttons, ['pause', 'stop']);
  });

  it('paused and done', () => {
    const { s, studies } = twoTrackers();
    s.timer = startTimer(studies.id, 25, T0, NOW);
    pauseTimer(s.timer, T0 + 5 * 60_000);
    const p = miniDisplay(miniView(s, null), T0 + 99 * 60_000); // frozen: time passing changes nothing
    assert.equal(p.clock, '20:00');
    assert.equal(p.icon, 'pause');
    assert.deepEqual(p.buttons, ['resume', 'stop']);
    finishTimer(s.timer);
    const d = miniDisplay(miniView(s, null), T0);
    assert.equal(d.state, 'done');
    assert.equal(d.clock, '00:00');
    assert.equal(d.fraction, 1);
    assert.deepEqual(d.buttons, ['save', 'discard']);
  });

  it('a running session past its end already shows as done', () => {
    const { s, studies } = twoTrackers();
    s.timer = startTimer(studies.id, 25, T0, NOW);
    const d = miniDisplay(miniView(s, null), T0 + 26 * 60_000);
    assert.equal(d.state, 'done');
    assert.equal(d.icon, 'check');
    assert.deepEqual(d.buttons, ['save', 'discard']);
  });

  it('a session whose tracker is gone falls back to the active tracker', () => {
    const { s } = twoTrackers();
    s.timer = startTimer('gone', 25, T0, NOW);
    assert.equal(miniView(s, null).kind, 'off');
  });

  it('ticks only while running, right after the shown second changes', () => {
    const { s, studies } = twoTrackers();
    assert.equal(miniNextTickMs(miniView(s, null), T0), null);
    s.timer = startTimer(studies.id, 25, T0, NOW);
    const v = miniView(s, null);
    assert.equal(miniNextTickMs(v, T0), 1015);
    assert.equal(miniNextTickMs(v, T0 + 300), 715);
    assert.equal(miniNextTickMs(v, T0 + 25 * 60_000), null);
    pauseTimer(s.timer, T0);
    assert.equal(miniNextTickMs(miniView(s, null), T0), null);
  });

  it('is plain data (it crosses to the other window as JSON)', () => {
    const { s, studies } = twoTrackers();
    s.timer = startTimer(studies.id, 25, T0, NOW);
    const v = miniView(s, null);
    assert.deepEqual(JSON.parse(JSON.stringify(v)), v);
  });
});

describe('mini timer opacity', () => {
  it('wheel up = more solid, down = more see-through, in 10% steps', () => {
    assert.equal(stepOpacity(100, 100), 90);
    assert.equal(stepOpacity(50, -100), 60);
    assert.equal(stepOpacity(50, 0), 50);
  });

  it('stays within 20–100', () => {
    assert.equal(stepOpacity(20, 100), 20);
    assert.equal(stepOpacity(100, -100), 100);
  });

  it('snaps odd or bad saved values', () => {
    assert.equal(stepOpacity(57, 100), 50);
    assert.equal(stepOpacity(Number.NaN, 100), 90);
    assert.equal(stepOpacity(5, 100), 20);
  });
});
