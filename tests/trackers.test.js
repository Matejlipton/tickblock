import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { goalOf } from '../src/model.js';
import {
  PRESETS, addTracker, applyPreset, blocksFocusOff, createTracker, deleteTracker, newState, newTrackerId, nextColor, nextTrackerName,
  moveTracker, normalizeState, renameTracker, visibleTrackers,
} from '../src/trackers.js';
import { NOW, mkTracker } from './helpers.js';

describe('presets', () => {
  it('set unit, step and goal (today follows the goal)', () => {
    const t = mkTracker({ '2026-11-22': 1 });
    assert.equal(applyPreset(t, 'water', '2026-11-22'), true);
    assert.deepEqual([t.unit, t.step, t.goal, goalOf(t, '2026-11-22')], ['ml', 250, 2000, 2000]);
    assert.equal(applyPreset(t, 'nope', '2026-11-22'), false);
  });

  it('Paid work turns earnings and "ask each time" on; other presets turn them off', () => {
    const t = mkTracker();
    applyPreset(t, 'paid', '2026-11-22');
    assert.deepEqual([t.money.enabled, t.money.askEachTime, t.unit, t.goal], [true, true, 'tasks', 10]);
    applyPreset(t, 'habit', '2026-11-22');
    assert.deepEqual([t.money.enabled, t.money.askEachTime], [false, false]);
  });

  it('Focus turns the focus timer on with its minutes; other presets turn it off', () => {
    const t = mkTracker();
    t.focus.minutes = 50;
    applyPreset(t, 'focus', '2026-11-22');
    assert.deepEqual([t.focus.enabled, t.focus.minutes, t.unit, t.goal, t.money.enabled], [true, 25, 'sessions', 4, false]);
    applyPreset(t, 'simple', '2026-11-22');
    assert.equal(t.focus.enabled, false);
  });

  it('have unique ids and sensible values', () => {
    assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length);
    for (const p of PRESETS) assert.ok(p.values.step >= 1 && p.values.goal >= p.values.step, p.id);
  });
});

describe('deleting', () => {
  it('removes the tracker and moves the active tab to its neighbour', () => {
    const s = newState(NOW);
    const [a] = s.trackers;
    const b = addTracker(s, NOW);
    const c = addTracker(s, NOW);
    s.settings.activeTrackerId = b.id;
    assert.equal(deleteTracker(s, b.id), true);
    assert.deepEqual(s.trackers.map((t) => t.id), [a.id, c.id]);
    assert.equal(s.settings.activeTrackerId, c.id); // the one to the right
    assert.equal(deleteTracker(s, c.id), true);
    assert.equal(s.settings.activeTrackerId, a.id); // nothing to the right: the left one
  });

  it('keeps the active tab when deleting another one', () => {
    const s = newState(NOW);
    const b = addTracker(s, NOW);
    s.settings.activeTrackerId = s.trackers[0].id;
    deleteTracker(s, b.id);
    assert.equal(s.settings.activeTrackerId, s.trackers[0].id);
  });

  it('refuses to delete the last tracker or an unknown id', () => {
    const s = newState(NOW);
    assert.equal(deleteTracker(s, s.trackers[0].id), false);
    assert.equal(deleteTracker(s, 'nope'), false);
    assert.equal(s.trackers.length, 1);
  });
});

describe('tabs', () => {
  it('lists non-archived trackers in order', () => {
    const s = newState(NOW);
    const b = addTracker(s, NOW);
    const c = addTracker(s, NOW);
    b.archived = true;
    assert.deepEqual(visibleTrackers(s).map((t) => t.id), [s.trackers[0].id, c.id]);
  });

  it('adds trackers with the next free colour and name, and selects them', () => {
    const s = newState(NOW);
    const b = addTracker(s, NOW);
    assert.deepEqual([b.name, b.color, s.settings.activeTrackerId], ['Tracker 2', 'cyan', b.id]);
    const c = addTracker(s, NOW);
    assert.deepEqual([c.name, c.color], ['Tracker 3', 'magenta']);
    renameTracker(b, 'Water');
    assert.equal(nextTrackerName(s), 'Tracker 2');
  });

  it('new trackers start in the default currency from settings', () => {
    const s = newState(NOW);
    s.settings.currency = 'GBP';
    assert.equal(addTracker(s, NOW).money.currency, 'GBP');
  });

  it('reuses colours freed by archiving, then cycles', () => {
    const s = newState(NOW);
    for (let i = 0; i < 5; i++) addTracker(s, NOW);
    assert.deepEqual(s.trackers.map((t) => t.color), ['green', 'cyan', 'magenta', 'orange', 'amber', 'white']);
    assert.equal(nextColor(s), 'green');
    s.trackers[2].archived = true;
    assert.equal(nextColor(s), 'magenta');
  });

  it('renames with tidy whitespace, a length cap, and no blank names', () => {
    const t = createTracker({ name: 'Tasks' }, NOW);
    assert.equal(renameTracker(t, '  Paid   work  '), true);
    assert.equal(t.name, 'Paid work');
    assert.equal(renameTracker(t, '   '), false);
    assert.equal(renameTracker(t, 'Paid work'), false);
    renameTracker(t, 'x'.repeat(40));
    assert.equal(t.name.length, 24);
  });
});

describe('creating', () => {
  it('makes readable, unique ids', () => {
    const id = newTrackerId('Paid Studies!', []);
    assert.match(id, /^paid-studies-[a-z0-9]{1,4}$/);
    const taken = new Set();
    for (let i = 0; i < 200; i++) taken.add(newTrackerId('x', taken));
    assert.equal(taken.size, 200);
  });

  it('fills every field and falls back to safe defaults', () => {
    const t = createTracker({ name: '  ', color: 'purple', step: -3 }, NOW);
    assert.equal(t.name, 'Tasks');
    assert.equal(t.color, 'green');
    assert.equal(t.step, 1);
    assert.equal(t.goal, 10);
    assert.equal(t.money.enabled, false);
    assert.equal(t.focus.minutes, 25);
    assert.equal(createTracker({ goal: null }, NOW).goal, null);
  });

  it('starts a fresh state with one active tracker', () => {
    const s = newState(NOW);
    assert.equal(s.version, 2);
    assert.equal(s.trackers.length, 1);
    assert.equal(s.settings.activeTrackerId, s.trackers[0].id);
  });
});

describe('normalizing loaded data', () => {
  it('rejects anything that is not a v2 file', () => {
    for (const raw of [null, 'x', [], {}, { version: 1, goal: 10, days: {} }, { version: 2 }, { version: 2, trackers: [] }]) {
      assert.equal(normalizeState(raw, NOW), null, JSON.stringify(raw));
    }
  });

  it('keeps a saved state exactly as it was', () => {
    const s = newState(NOW);
    s.trackers[0].days['2026-11-22'] = { goal: 10, events: [{ at: NOW, v: 1 }, { v: 2, manual: true }] };
    s.settings.sound = false;
    assert.deepEqual(normalizeState(JSON.parse(JSON.stringify(s)), NOW), s);
  });

  it('keeps a valid timer and drops one whose tracker is gone; deleting its tracker stops it', () => {
    const s = newState(NOW);
    const b = addTracker(s, NOW);
    b.focus.enabled = true;
    s.timer = { trackerId: b.id, phase: 'work', startedAt: NOW, durationSec: 1500, plannedSec: 1500, endsAt: null, pausedRemainingSec: 700 };
    assert.deepEqual(normalizeState(JSON.parse(JSON.stringify(s)), NOW)?.timer, s.timer);
    const orphan = { ...s, timer: { ...s.timer, trackerId: 'gone' } };
    assert.equal(normalizeState(JSON.parse(JSON.stringify(orphan)), NOW)?.timer, null);
    const focusOff = JSON.parse(JSON.stringify(s));
    focusOff.trackers[1].focus.enabled = false; // e.g. a hand-edited file
    assert.equal(normalizeState(focusOff, NOW)?.timer, null, 'no hidden session on a tracker without the timer');
    deleteTracker(s, b.id);
    assert.equal(s.timer, null);
  });

  it('cleans money settings and amounts', () => {
    const raw = {
      version: 2,
      trackers: [{ id: 'p', name: 'Paid', money: { enabled: true, rateCents: -50, currency: 'PLN', askEachTime: 'yes' },
        days: { '2026-11-22': { goal: 10, events: [{ v: 1, cents: 150 }, { v: 1, cents: -3 }, { v: 1, cents: 1.5 }] } } }],
    };
    const t = normalizeState(raw, NOW).trackers[0];
    assert.deepEqual(t.money, { enabled: true, rateCents: 0, currency: 'USD', askEachTime: false });
    assert.deepEqual(t.days['2026-11-22'].events.map((e) => e.cents), [150, undefined, undefined]);
  });

  it('repairs hand-edited files', () => {
    const raw = {
      version: 2,
      settings: { activeTrackerId: 'gone' },
      trackers: [
        { id: 'a', name: 'Water', goal: 2000.4, step: 250, days: {
          '2026-11-22': { events: [{ v: 250 }, { v: 'x' }, 7] },
          '2026-02-30': { goal: 1, events: [{ v: 1 }] },
          '2026-11-21': { goal: 5, events: [] },
        } },
        { id: 'a', name: 'Dup id', archived: true },
        'junk',
      ],
    };
    const s = normalizeState(raw, NOW);
    assert.equal(s.trackers.length, 2);
    const [water, dup] = s.trackers;
    assert.equal(water.goal, 2000);
    assert.deepEqual(Object.keys(water.days), ['2026-11-22']);
    assert.deepEqual(water.days['2026-11-22'], { goal: 2000, events: [{ v: 250 }, { v: 1 }] });
    assert.notEqual(dup.id, 'a');
    assert.equal(s.settings.activeTrackerId, 'a');
    assert.equal(s.settings.sound, true);
  });

  it('X button setting: starts at ask, kept when valid, bad or missing values fall back', () => {
    const s = newState(NOW);
    assert.equal(s.settings.closeAction, 'ask');
    for (const closeAction of ['quit', 'tray', 'ask']) {
      const raw = JSON.parse(JSON.stringify(s));
      raw.settings.closeAction = closeAction;
      assert.deepEqual(normalizeState(raw, NOW)?.settings, { ...s.settings, closeAction });
    }
    const old = JSON.parse(JSON.stringify(s)); // a file from before the setting
    delete old.settings.closeAction;
    assert.deepEqual(normalizeState(old, NOW)?.settings, s.settings);
    const bad = JSON.parse(JSON.stringify(s));
    bad.settings.closeAction = 'explode';
    assert.deepEqual(normalizeState(bad, NOW)?.settings, s.settings);
  });

  it('folded stat tiles: starts unfolded, true kept, bad or missing values fall back', () => {
    const s = newState(NOW);
    assert.equal(s.settings.statsFolded, false);
    const folded = JSON.parse(JSON.stringify(s));
    folded.settings.statsFolded = true;
    assert.deepEqual(normalizeState(folded, NOW)?.settings, { ...s.settings, statsFolded: true });
    const old = JSON.parse(JSON.stringify(s)); // a file from before the setting
    delete old.settings.statsFolded;
    assert.deepEqual(normalizeState(old, NOW)?.settings, s.settings);
    for (const junk of ['yes', 1, null, {}]) {
      const bad = JSON.parse(JSON.stringify(s));
      bad.settings.statsFolded = junk;
      assert.deepEqual(normalizeState(bad, NOW)?.settings, s.settings);
    }
  });
});

describe('goal changes on load', () => {
  it('keeps valid ones and drops bad keys, bad values and non-changes', () => {
    const raw = { version: 2, trackers: [{ id: 'a', name: 'Tasks', goalChanges: {
      '2026-11-20': { from: 4, to: 6 },
      '2026-11-21': { from: null, to: 3 },
      '2026-11-23': { from: 5, to: 5 },
      '2026-11-24': { from: 'x', to: 2 },
      '2026-02-30': { from: 1, to: 2 },
      '2026-11-25': 7,
    } }] };
    assert.deepEqual(normalizeState(raw, NOW)?.trackers[0].goalChanges, {
      '2026-11-20': { from: 4, to: 6 },
      '2026-11-21': { from: null, to: 3 },
    });
  });

  it('older files without the field load with none', () => {
    assert.deepEqual(normalizeState({ version: 2, trackers: [{ id: 'a', name: 'Tasks' }] }, NOW)?.trackers[0].goalChanges, {});
  });
});

describe('turning the focus timer off', () => {
  const T = '2026-11-22';
  const setup = () => {
    const s = newState(NOW);
    const t = s.trackers[0];
    applyPreset(t, 'focus', T);
    s.timer = { trackerId: t.id, phase: 'work', startedAt: NOW, durationSec: 1500, plannedSec: 1500, endsAt: 2_000_000, pausedRemainingSec: null };
    return { s, t };
  };

  it('is refused while that tracker has a session (save or discard it first)', () => {
    const { s, t } = setup();
    assert.equal(blocksFocusOff(s, t, { fieldId: 'focusEnabled', value: false }), true);
    assert.equal(blocksFocusOff(s, t, { presetId: 'simple' }), true, 'a preset without focus too');
    s.timer = { ...s.timer, endsAt: null, pausedRemainingSec: 0 }; // done, waiting
    assert.equal(blocksFocusOff(s, t, { fieldId: 'focusEnabled', value: false }), true);
  });

  it('allows everything else', () => {
    const { s, t } = setup();
    assert.equal(blocksFocusOff(s, t, { fieldId: 'focusEnabled', value: true }), false);
    assert.equal(blocksFocusOff(s, t, { fieldId: 'focusMinutes', value: 50 }), false);
    assert.equal(blocksFocusOff(s, t, { presetId: 'focus' }), false);
    const other = addTracker(s, NOW);
    assert.equal(blocksFocusOff(s, other, { fieldId: 'focusEnabled', value: false }), false, 'session is on another tracker');
    s.timer = null;
    assert.equal(blocksFocusOff(s, t, { fieldId: 'focusEnabled', value: false }), false, 'no session');
  });
});

describe('focus entries on load', () => {
  it('keep the session flag and LOG TIME; older files get LOG TIME on', () => {
    const s = newState(NOW);
    const t = s.trackers[0];
    t.focus.logTime = false;
    t.days['2026-11-22'] = { goal: 10, events: [{ at: NOW, v: 1, session: true }, { at: NOW, v: 0, sec: 40 }] };
    const back = normalizeState(JSON.parse(JSON.stringify(s)), NOW);
    assert.deepEqual(back?.trackers[0].days['2026-11-22'].events, t.days['2026-11-22'].events);
    assert.equal(back?.trackers[0].focus.logTime, false);
    const older = JSON.parse(JSON.stringify(s));
    delete older.trackers[0].focus.logTime;
    assert.equal(normalizeState(older, NOW)?.trackers[0].focus.logTime, true);
  });

  it('drop the old break fields (there is no break timer)', () => {
    const s = newState(NOW);
    const raw = JSON.parse(JSON.stringify(s));
    raw.trackers[0].focus = { enabled: true, minutes: 30, breakMinutes: 5, autoBreak: true, logTime: false };
    assert.deepEqual(normalizeState(raw, NOW)?.trackers[0].focus, { enabled: true, minutes: 30, logTime: false });
  });
});

describe('moveTracker', () => {
  const ids = (s) => s.trackers.map((t) => t.name);
  const mk = (...names) => {
    const s = newState(NOW);
    s.trackers = names.map((name) => mkTracker({}, { name }));
    s.settings.activeTrackerId = s.trackers[0].id;
    return s;
  };
  const idOf = (s, name) => s.trackers.find((t) => t.name === name).id;

  it('moves a tab right and left', () => {
    const s = mk('A', 'B', 'C', 'D');
    assert.equal(moveTracker(s, idOf(s, 'A'), 2), true);
    assert.deepEqual(ids(s), ['B', 'C', 'A', 'D']);
    assert.equal(moveTracker(s, idOf(s, 'D'), 0), true);
    assert.deepEqual(ids(s), ['D', 'B', 'C', 'A']);
  });

  it('moves to the last place, clamping past the end', () => {
    const s = mk('A', 'B', 'C');
    assert.equal(moveTracker(s, idOf(s, 'A'), 9), true);
    assert.deepEqual(ids(s), ['B', 'C', 'A']);
  });

  it('same place, unknown id or a bad index changes nothing', () => {
    const s = mk('A', 'B', 'C');
    assert.equal(moveTracker(s, idOf(s, 'B'), 1), false);
    assert.equal(moveTracker(s, 'nope', 0), false);
    assert.equal(moveTracker(s, idOf(s, 'B'), NaN), false);
    assert.deepEqual(ids(s), ['A', 'B', 'C']);
  });

  it('counts visible tabs only; archived trackers keep their places', () => {
    const s = mk('A', 'X', 'B', 'C');
    s.trackers[1].archived = true;
    assert.deepEqual(visibleTrackers(s).map((t) => t.name), ['A', 'B', 'C']);
    assert.equal(moveTracker(s, idOf(s, 'C'), 1), true); // before B
    assert.deepEqual(ids(s), ['A', 'X', 'C', 'B']);
    assert.equal(moveTracker(s, idOf(s, 'A'), 2), true); // to the end
    assert.deepEqual(ids(s), ['X', 'C', 'B', 'A']);
  });

  it('leaves the active tracker alone', () => {
    const s = mk('A', 'B', 'C');
    const active = s.settings.activeTrackerId;
    moveTracker(s, active, 2);
    assert.equal(s.settings.activeTrackerId, active);
  });
});

describe('names on load', () => {
  it('keep a valid NAME EACH +1 mode (off for new trackers and older files)', () => {
    const s = newState(NOW);
    assert.equal(s.trackers[0].entryNames, 'off');
    const raw = JSON.parse(JSON.stringify(s));
    raw.trackers[0].entryNames = 'always';
    assert.equal(normalizeState(raw, NOW)?.trackers[0].entryNames, 'always');
    raw.trackers[0].entryNames = 'sometimes';
    assert.equal(normalizeState(raw, NOW)?.trackers[0].entryNames, 'off');
    delete raw.trackers[0].entryNames;
    assert.equal(normalizeState(raw, NOW)?.trackers[0].entryNames, 'off');
  });

  it("clean entries' names and drop blank or bad ones", () => {
    const s = newState(NOW);
    const raw = JSON.parse(JSON.stringify(s));
    raw.trackers[0].days['2026-11-22'] = { goal: 10, events: [
      { at: NOW, v: 1, name: '  Chapter\t3 ' }, { at: NOW, v: 1, name: '   ' }, { at: NOW, v: 1, name: 7 }, { at: NOW, v: 1, name: 'y'.repeat(99) },
    ] };
    const events = normalizeState(raw, NOW)?.trackers[0].days['2026-11-22'].events || [];
    assert.deepEqual(events.map((e) => e.name), ['Chapter 3', undefined, undefined, 'y'.repeat(40)]);
    assert.equal('name' in events[1], false);
  });
});
