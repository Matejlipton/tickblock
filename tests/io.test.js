import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mergeRows, mergeState, parseCsv, parseImport, toCsv, toJson } from '../src/io.js';
import { countOf } from '../src/model.js';
import { createTracker, newState } from '../src/trackers.js';
import { NOW, mkTracker } from './helpers.js';

function stateWith(...trackers) {
  const s = newState(NOW);
  s.trackers = trackers;
  s.settings.activeTrackerId = trackers[0].id;
  return s;
}

describe('export', () => {
  it('writes one CSV row per tracker per day, quoting awkward names', () => {
    const a = mkTracker({ '2026-11-21': 3, '2026-11-20': 1 }, { name: 'Tasks' });
    const b = mkTracker({ '2026-11-21': 2 }, { name: 'Say "hi", ok', goal: null });
    assert.equal(
      toCsv(stateWith(a, b)),
      'tracker,date,count,goal,earned,currency\nTasks,2026-11-20,1,10,,\nTasks,2026-11-21,3,10,,\n"Say ""hi"", ok",2026-11-21,2,,,\n',
    );
  });

  it('adds earnings per day for money trackers, and reads them back in', () => {
    const t = mkTracker({}, { name: 'Paid' });
    t.money = { enabled: true, rateCents: 150, currency: 'GBP', askEachTime: false };
    t.days['2026-11-21'] = { goal: 10, events: [{ v: 1, cents: 150 }, { v: 1, cents: 25 }] };
    const csv = toCsv(stateWith(t));
    assert.equal(csv, 'tracker,date,count,goal,earned,currency\nPaid,2026-11-21,2,10,1.75,GBP\n');
    assert.deepEqual(parseCsv(csv), [{ date: '2026-11-21', count: 2, tracker: 'Paid', cents: 175 }]);
    const fresh = stateWith(mkTracker({}, { name: 'Paid' }));
    mergeRows(fresh, parseCsv(csv), NOW);
    assert.equal(fresh.trackers[0].days['2026-11-21'].events[0].cents, 175);
  });

  it('round-trips through JSON import', () => {
    const s = stateWith(mkTracker({ '2026-11-21': 3 }));
    const back = parseImport('backup.json', toJson(s), NOW);
    assert.equal(back.kind, 'state');
    assert.deepEqual(back.state, s);
  });
});

describe('reading import files', () => {
  it('reads our CSV, headerless CSV and other separators', () => {
    assert.deepEqual(parseCsv(toCsv(stateWith(mkTracker({ '2026-11-21': 3 }, { name: 'Water' })))), [
      { date: '2026-11-21', count: 3, tracker: 'Water' },
    ]);
    assert.deepEqual(parseCsv('2026/11/20;4\n2026-11-21\t5\n'), [
      { date: '2026-11-20', count: 4 },
      { date: '2026-11-21', count: 5 },
    ]);
  });

  it('skips junk rows', () => {
    assert.deepEqual(parseCsv('date,count\n2026-13-01,5\n2026-11-20,0\n2026-11-21,abc\nhello\n2026-11-22,2\n'), [
      { date: '2026-11-22', count: 2 },
    ]);
  });

  it('explains files it cannot use', () => {
    assert.throws(() => parseImport('a.json', '{oops', NOW), /isn't valid JSON/);
    assert.throws(() => parseImport('a.json', '{"version":1,"days":{}}', NOW), /current format/);
    assert.throws(() => parseImport('a.csv', 'nothing,here', NOW), /No rows/);
  });
});

describe('merging', () => {
  it('adds new days, keeps the higher total, never lowers a number', () => {
    const mine = mkTracker({ '2026-11-20': 5, '2026-11-21': 2 });
    const s = stateWith(mine);
    const theirs = structuredClone(mine);
    theirs.days = mkTracker({ '2026-11-19': 1, '2026-11-20': 3, '2026-11-21': 4 }).days;
    const res = mergeState(s, stateWith(theirs));
    assert.deepEqual(res, { added: 1, updated: 1, newTrackers: 0 });
    assert.deepEqual([19, 20, 21].map((d) => countOf(mine, `2026-11-${d}`)), [1, 5, 4]);
  });

  it('matches trackers by name when ids differ, and adds unknown trackers', () => {
    const s = stateWith(mkTracker({}, { name: 'Tasks' }));
    const other = stateWith(mkTracker({ '2026-11-20': 2 }, { name: 'tasks' }), mkTracker({ '2026-11-20': 8 }, { name: 'Water' }));
    const res = mergeState(s, other);
    assert.deepEqual(res, { added: 2, updated: 0, newTrackers: 1 });
    assert.deepEqual(s.trackers.map((t) => t.name), ['Tasks', 'Water']);
  });

  it('merges CSV rows into the named tracker, creating it if needed, else the active one', () => {
    const s = stateWith(mkTracker({ '2026-11-20': 5 }, { name: 'Tasks' }));
    const res = mergeRows(s, [
      { date: '2026-11-20', count: 3 },
      { date: '2026-11-21', count: 2 },
      { date: '2026-11-21', count: 6, tracker: 'Water' },
    ], NOW);
    assert.deepEqual(res, { added: 2, updated: 0, newTrackers: 1 });
    assert.equal(countOf(s.trackers[0], '2026-11-20'), 5);
    assert.equal(countOf(s.trackers[0], '2026-11-21'), 2);
    assert.equal(countOf(s.trackers[1], '2026-11-21'), 6);
    assert.ok(s.trackers[1].days['2026-11-21'].events[0].manual);
  });

  it("adds goal changes for days it doesn't have, keeps its own", () => {
    const mine = mkTracker();
    mine.goalChanges = { '2026-11-20': { from: 4, to: 6 } };
    const s = stateWith(mine);
    const theirs = structuredClone(mine);
    theirs.goalChanges = { '2026-11-20': { from: 4, to: 2 }, '2026-11-21': { from: 6, to: null } };
    mergeState(s, stateWith(theirs));
    assert.deepEqual(mine.goalChanges, { '2026-11-20': { from: 4, to: 6 }, '2026-11-21': { from: 6, to: null } });
  });

  it('treats the same id as the same tracker even after a rename', () => {
    const mine = createTracker({ name: 'Studies' }, NOW);
    const s = stateWith(mine);
    const renamed = structuredClone(mine);
    renamed.name = 'Paid work';
    renamed.days = mkTracker({ '2026-11-20': 2 }).days;
    assert.deepEqual(mergeState(s, stateWith(renamed)), { added: 1, updated: 0, newTrackers: 0 });
    assert.equal(s.trackers.length, 1);
    assert.equal(countOf(mine, '2026-11-20'), 2);
  });
});
