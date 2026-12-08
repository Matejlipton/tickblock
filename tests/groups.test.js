import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GROUP_NAME_MAX, dropTracker, findGroup, foldGroup, groupProgress, groupWith, leaveGroup, members, mosaic, moveGroup, nextGroupName, noteActive,
  openGroup, renameGroup, stripItems, tidyGroups, ungroup,
} from '../src/groups.js';
import { mergeState } from '../src/io.js';
import { NAME_MAX, deleteTracker, moveTracker, newState, normalizeState, visibleTrackers } from '../src/trackers.js';
import { NOW, mkTracker } from './helpers.js';

/** A state with one tracker per name (ids = lowercased names, so tests can use them). */
const mk = (...names) => {
  const s = newState(NOW);
  s.trackers = names.map((name) => Object.assign(mkTracker({}, { name }), { id: name.toLowerCase() }));
  s.settings.activeTrackerId = s.trackers[0].id;
  return s;
};
const nameOf = (s, id) => s.trackers.find((t) => t.id === id).name;
/** The strip as text: plain tabs by name, groups as `GROUP[B C]` (`{…}` when open). */
const strip = (s) =>
  stripItems(s).map((it) => {
    if (it.kind === 'tracker') return nameOf(s, it.id);
    const inner = it.members.map((id) => nameOf(s, id)).join(' ');
    return `${findGroup(s, it.id).name}${it.open ? `{${inner}}` : `[${inner}]`}`;
  });
const order = (s) => s.trackers.map((t) => t.name);

/** Every group's visible members sit together, and the strip opened up is visibleTrackers() order. */
function assertTidy(s) {
  const vis = visibleTrackers(s);
  const flat = stripItems(s).flatMap((it) => (it.kind === 'tracker' ? [it.id] : it.members));
  assert.deepEqual(flat, vis.map((t) => t.id));
  for (const g of s.groups) {
    const at = vis.map((t, i) => (t.group === g.id ? i : -1)).filter((i) => i >= 0);
    assert.ok(at.length > 0, `${g.name} has members`);
    assert.equal(at.at(-1) - at[0], at.length - 1, `${g.name} is contiguous`);
    assert.ok(at.some((i) => vis[i].id === g.last), `${g.name}'s last is a member`);
  }
  for (const t of s.trackers) assert.ok(t.group === null || s.groups.some((g) => g.id === t.group));
  assert.ok(s.settings.openGroup === null || s.groups.some((g) => g.id === s.settings.openGroup));
}

describe('groupWith', () => {
  it('a tracker dropped on a plain tracker makes a group: target then dragged, at the target\'s place', () => {
    const s = mk('A', 'B', 'C', 'D');
    s.settings.activeTrackerId = 'd';
    const gid = groupWith(s, 'a', 'c');
    assert.ok(gid);
    assert.deepEqual(strip(s), ['B', 'GROUP[C A]', 'D']);
    assert.deepEqual(order(s), ['B', 'C', 'A', 'D']);
    assert.equal(findGroup(s, gid).last, 'c');
    assertTidy(s);
  });

  it('the last-used member is the active one when it\'s the dragged tracker', () => {
    const s = mk('A', 'B');
    const gid = groupWith(s, 'a', 'b');
    assert.equal(findGroup(s, gid).last, 'a');
  });

  it('names new groups GROUP, GROUP 2… (first free, case-insensitive)', () => {
    const s = mk('A', 'B', 'C', 'D', 'E', 'F');
    const g1 = groupWith(s, 'b', 'a');
    renameGroup(s, g1, 'group 2');
    const g2 = groupWith(s, 'd', 'c');
    const g3 = groupWith(s, 'f', 'e');
    assert.deepEqual([findGroup(s, g2).name, findGroup(s, g3).name], ['GROUP', 'GROUP 3']);
    assert.equal(nextGroupName(s), 'GROUP 4');
    assert.notEqual(g1, g2);
  });

  it('dropped on a member or on the group itself → joins at the end', () => {
    const s = mk('A', 'B', 'C', 'D', 'E');
    const gid = groupWith(s, 'b', 'a');
    assert.equal(groupWith(s, 'e', 'a'), gid);
    assert.deepEqual(strip(s), ['GROUP[A B E]', 'C', 'D']);
    assert.equal(groupWith(s, 'c', gid), gid);
    assert.deepEqual(strip(s), ['GROUP[A B E C]', 'D']);
    assertTidy(s);
  });

  it('a member dragged into another group leaves its old one (which stays with one member)', () => {
    const s = mk('A', 'B', 'C', 'D');
    const g1 = groupWith(s, 'b', 'a');
    const g2 = groupWith(s, 'd', 'c');
    groupWith(s, 'b', 'c');
    assert.deepEqual(strip(s), ['GROUP[A]', 'GROUP 2[C D B]']);
    groupWith(s, 'a', g2);
    assert.equal(findGroup(s, g1), undefined); // empty → gone
    assert.deepEqual(strip(s), ['GROUP 2[C D B A]']);
    assertTidy(s);
  });

  it('no nesting, no self-drops, no unknown ids', () => {
    const s = mk('A', 'B', 'C');
    const gid = groupWith(s, 'b', 'a');
    const before = structuredClone(s);
    assert.equal(groupWith(s, gid, 'c'), null); // a group can't be dragged into anything
    assert.equal(groupWith(s, 'c', 'c'), null);
    assert.equal(groupWith(s, 'nope', 'a'), null);
    assert.equal(groupWith(s, 'c', 'nope'), null);
    assert.equal(groupWith(s, 'b', 'a'), gid); // already in it: nothing moves
    assert.deepEqual(s, before);
  });
});

describe('leaveGroup / ungroup', () => {
  it('by default the tracker lands just after its old group', () => {
    const s = mk('A', 'B', 'C', 'D');
    groupWith(s, 'b', 'a');
    groupWith(s, 'c', 'a');
    assert.equal(leaveGroup(s, 'a'), true);
    assert.deepEqual(strip(s), ['GROUP[B C]', 'A', 'D']);
    assert.equal(leaveGroup(s, 'a'), false); // not in a group
    assertTidy(s);
  });

  it('lands at a given index, never inside a group', () => {
    const s = mk('A', 'B', 'C', 'D', 'E');
    groupWith(s, 'b', 'a'); // [A B] C D E
    groupWith(s, 'e', 'd'); // [A B] C [D E]
    groupWith(s, 'c', 'a'); // [A B C] [D E]
    leaveGroup(s, 'c', 0);
    assert.deepEqual(strip(s), ['C', 'GROUP[A B]', 'GROUP 2[D E]']);
    leaveGroup(s, 'a', 3); // others: C B D E → slot 3 is between D and E: as near to both edges → before D
    assert.deepEqual(strip(s), ['C', 'GROUP[B]', 'A', 'GROUP 2[D E]']);
    leaveGroup(s, 'b', 3); // others: C A D E → between D and E again
    assert.deepEqual(strip(s), ['C', 'A', 'B', 'GROUP 2[D E]']);
    assertTidy(s);
  });

  it('the last member leaving removes the group (and folds it)', () => {
    const s = mk('A', 'B', 'C');
    const gid = groupWith(s, 'b', 'a');
    openGroup(s, gid);
    leaveGroup(s, 'a');
    assert.deepEqual(strip(s), ['GROUP{B}', 'A', 'C']);
    leaveGroup(s, 'b');
    assert.deepEqual(s.groups, []);
    assert.equal(s.settings.openGroup, null);
    assert.deepEqual(strip(s), ['B', 'A', 'C']);
  });

  it('ungroup keeps every tracker in place as plain tabs', () => {
    const s = mk('A', 'B', 'C', 'D');
    const gid = groupWith(s, 'd', 'b'); // A [B D] C
    openGroup(s, gid);
    assert.equal(ungroup(s, gid), true);
    assert.deepEqual(strip(s), ['A', 'B', 'D', 'C']);
    assert.equal(s.trackers.length, 4);
    assert.equal(s.settings.openGroup, null);
    assert.ok(s.trackers.every((t) => t.group === null));
    assert.equal(ungroup(s, gid), false);
  });
});

describe('renameGroup', () => {
  it('trims, collapses spaces, caps the length; blank or the same name changes nothing', () => {
    const s = mk('A', 'B');
    const gid = groupWith(s, 'b', 'a');
    assert.equal(GROUP_NAME_MAX, NAME_MAX);
    assert.equal(renameGroup(s, gid, '  Deep   work '), true);
    assert.equal(findGroup(s, gid).name, 'Deep work');
    assert.equal(renameGroup(s, gid, '   '), false);
    assert.equal(renameGroup(s, gid, 'Deep work'), false);
    assert.equal(renameGroup(s, 'nope', 'X'), false);
    renameGroup(s, gid, 'x'.repeat(40));
    assert.equal(findGroup(s, gid).name.length, GROUP_NAME_MAX);
  });
});

describe('moveGroup', () => {
  it('moves the whole block left and right; same place changes nothing', () => {
    const s = mk('A', 'B', 'C', 'D', 'E');
    const gid = groupWith(s, 'c', 'b'); // A [B C] D E
    assert.equal(moveGroup(s, gid, 3), true); // others A D E → after E
    assert.deepEqual(order(s), ['A', 'D', 'E', 'B', 'C']);
    assert.equal(moveGroup(s, gid, 0), true);
    assert.deepEqual(order(s), ['B', 'C', 'A', 'D', 'E']);
    assert.equal(moveGroup(s, gid, 0), false);
    assert.equal(moveGroup(s, gid, 99), true); // clamped to the end
    assert.deepEqual(order(s), ['A', 'D', 'E', 'B', 'C']);
    assert.equal(moveGroup(s, gid, NaN), false);
    assert.equal(moveGroup(s, 'nope', 0), false);
    assertTidy(s);
  });

  it('never splits another group', () => {
    const s = mk('A', 'B', 'C', 'D', 'E', 'F');
    const g1 = groupWith(s, 'b', 'a'); // [A B] C D E F
    groupWith(s, 'e', 'd');
    groupWith(s, 'f', 'd'); // [A B] C [D E F]
    moveGroup(s, g1, 2); // others C D E F: slot 2 is inside D E F → nearer edge (before D)
    assert.deepEqual(strip(s), ['C', 'GROUP[A B]', 'GROUP 2[D E F]']);
    moveGroup(s, g1, 3); // others C D E F: slot 3 → nearer edge is after F
    assert.deepEqual(strip(s), ['C', 'GROUP 2[D E F]', 'GROUP[A B]']);
    assertTidy(s);
  });
});

describe('open / fold / noteActive', () => {
  it('opening returns the last-used member (else the first); only one group is open', () => {
    const s = mk('A', 'B', 'C', 'D');
    const g1 = groupWith(s, 'b', 'a');
    const g2 = groupWith(s, 'd', 'c');
    assert.equal(openGroup(s, g1), 'a');
    assert.equal(s.settings.openGroup, g1);
    noteActive(s, 'd');
    assert.equal(s.settings.openGroup, g2); // the other one folded
    assert.deepEqual(strip(s), ['GROUP[A B]', 'GROUP 2{C D}']);
    assert.equal(openGroup(s, g2), 'd');
    findGroup(s, g2).last = 'gone';
    assert.equal(openGroup(s, g2), 'c');
    assert.equal(openGroup(s, 'nope'), null);
  });

  it('folding clears the open group; folding a closed one does nothing', () => {
    const s = mk('A', 'B', 'C', 'D');
    const g1 = groupWith(s, 'b', 'a');
    const g2 = groupWith(s, 'd', 'c');
    openGroup(s, g1);
    assert.equal(foldGroup(s, g2), false);
    assert.equal(foldGroup(s, g1), true);
    assert.equal(s.settings.openGroup, null);
    openGroup(s, g2);
    assert.equal(foldGroup(s), true); // the open one
    assert.equal(foldGroup(s), false);
  });

  it('noteActive remembers the member and opens its folded group; plain trackers change nothing', () => {
    const s = mk('A', 'B', 'C');
    const gid = groupWith(s, 'b', 'a');
    assert.equal(noteActive(s, 'b'), true);
    assert.deepEqual([findGroup(s, gid).last, s.settings.openGroup], ['b', gid]);
    assert.equal(noteActive(s, 'b'), false);
    foldGroup(s, gid);
    assert.equal(noteActive(s, 'c'), false);
    assert.equal(s.settings.openGroup, null);
    assert.equal(noteActive(s, 'nope'), false);
  });

  it('mosaic lists member colours in order', () => {
    const s = mk('A', 'B', 'C');
    s.trackers[0].color = 'cyan';
    s.trackers[2].color = 'magenta';
    const gid = groupWith(s, 'c', 'a');
    assert.deepEqual(mosaic(s, gid), ['cyan', 'magenta']);
    assert.deepEqual(members(s, gid).map((t) => t.id), ['a', 'c']);
    assert.deepEqual(mosaic(s, 'nope'), []);
  });
});

describe('moveTracker with groups', () => {
  it('a slot inside the open group joins it', () => {
    const s = mk('A', 'B', 'C', 'D');
    const gid = groupWith(s, 'c', 'b'); // A [B C] D
    openGroup(s, gid);
    assert.equal(moveTracker(s, 'd', 2), true); // others A B C: slot 2 = between B and C
    assert.deepEqual(strip(s), ['A', 'GROUP{B D C}']);
    assertTidy(s);
  });

  it('a slot inside a folded group lands at its nearer edge, outside it', () => {
    const s = mk('A', 'B', 'C', 'D', 'E');
    groupWith(s, 'c', 'b');
    groupWith(s, 'd', 'b'); // A [B C D] E, folded
    assert.equal(moveTracker(s, 'a', 1), false); // others B C D E: slot 1 → nearer edge = before B, where A is
    assert.equal(moveTracker(s, 'e', 3), false); // others A B C D: slot 3 → nearer edge = after D, where E is
    assert.deepEqual(strip(s), ['A', 'GROUP[B C D]', 'E']);
    assert.equal(moveTracker(s, 'e', 2), true); // slot 2 → nearer edge = before B
    assert.deepEqual(strip(s), ['A', 'E', 'GROUP[B C D]']);
    assert.equal(moveTracker(s, 'a', 9), true); // past the end: after the group, still outside it
    assert.deepEqual(strip(s), ['E', 'GROUP[B C D]', 'A']);
    assertTidy(s);
  });

  it('a member reordered inside its group (edges included) stays in it', () => {
    const s = mk('A', 'B', 'C', 'D');
    groupWith(s, 'c', 'b');
    groupWith(s, 'd', 'b'); // A [B C D]
    moveTracker(s, 'b', 3); // to the group's end
    assert.deepEqual(strip(s), ['A', 'GROUP[C D B]']);
    moveTracker(s, 'b', 1); // back to its start
    assert.deepEqual(strip(s), ['A', 'GROUP[B C D]']);
    assertTidy(s);
  });

  it('a member moved away from its group leaves it; the last one leaving removes the group', () => {
    const s = mk('A', 'B', 'C', 'D');
    groupWith(s, 'c', 'b'); // A [B C] D
    moveTracker(s, 'b', 0);
    assert.deepEqual(strip(s), ['B', 'A', 'GROUP[C]', 'D']);
    moveTracker(s, 'c', 3);
    assert.deepEqual(strip(s), ['B', 'A', 'D', 'C']);
    assert.deepEqual(s.groups, []);
  });

  it('a member dropped inside another open group moves to that group', () => {
    const s = mk('A', 'B', 'C', 'D');
    groupWith(s, 'b', 'a');
    const g2 = groupWith(s, 'd', 'c'); // [A B] [C D]
    openGroup(s, g2);
    moveTracker(s, 'a', 2); // others B C D: between C and D
    assert.deepEqual(strip(s), ['GROUP[B]', 'GROUP 2{C A D}']);
    assertTidy(s);
  });

  it('stays tidy through a long run of mixed moves', () => {
    const s = mk('A', 'B', 'C', 'D', 'E', 'F', 'G');
    s.trackers.splice(3, 0, Object.assign(mkTracker({}, { name: 'X' }), { id: 'x', archived: true }));
    let seed = 7;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    for (let i = 0; i < 400; i++) {
      const id = ids[rnd(ids.length)];
      const gids = s.groups.map((g) => g.id);
      switch (rnd(6)) {
        case 0: groupWith(s, id, rnd(2) && gids.length ? gids[rnd(gids.length)] : ids[rnd(ids.length)]); break;
        case 1: moveTracker(s, id, rnd(8)); break;
        case 2: leaveGroup(s, id, rnd(2) ? rnd(8) : undefined); break;
        case 3: if (gids.length) moveGroup(s, gids[rnd(gids.length)], rnd(8)); break;
        case 4: if (gids.length) openGroup(s, gids[rnd(gids.length)]); break;
        default: noteActive(s, id);
      }
      assertTidy(s);
      assert.equal(s.trackers.length, 8);
    }
  });
});

describe('dropTracker (where the tab strip saw a dragged tab land)', () => {
  it('a plain tab dropped inside an open group joins it at that place, edges included', () => {
    const s = mk('A', 'B', 'C', 'D');
    const gid = groupWith(s, 'c', 'b'); // A GROUP[B C] D
    openGroup(s, gid);
    assert.ok(dropTracker(s, 'a', 0, gid)); // just after the group tab, before B
    assert.deepEqual(strip(s), ['GROUP{A B C}', 'D']);
    assert.ok(dropTracker(s, 'd', 3, gid)); // after the last member
    assert.deepEqual(strip(s), ['GROUP{A B C D}']);
    assertTidy(s);
  });

  it("a member dropped outside leaves it; it never lands inside another group's run", () => {
    const s = mk('A', 'B', 'C', 'D', 'E');
    const g1 = groupWith(s, 'c', 'b'); // A GROUP[B C] D E
    const g2 = groupWith(s, 'e', 'd'); // A GROUP[B C] GROUP 2[D E]
    openGroup(s, g1);
    assert.ok(dropTracker(s, 'b', 0, null)); // dragged out to the very front
    assert.deepEqual(strip(s), ['B', 'A', 'GROUP{C}', 'GROUP 2[D E]']);
    assert.ok(dropTracker(s, 'c', 3, null)); // between D and E of the folded GROUP 2 → its nearer edge
    assert.equal(findGroup(s, g1), undefined); // C was its last member
    assert.deepEqual(strip(s), ['B', 'A', 'C', 'GROUP 2[D E]']);
    assert.deepEqual(members(s, g2).map((t) => t.id), ['d', 'e']);
    assertTidy(s);
  });

  it('a member dropped back inside its own group at another place reorders it; the same place changes nothing', () => {
    const s = mk('A', 'B', 'C');
    const gid = groupWith(s, 'b', 'a'); // GROUP[A B] C
    groupWith(s, 'c', 'a'); // GROUP[A B C]
    openGroup(s, gid);
    assert.equal(dropTracker(s, 'a', 0, gid), false);
    assert.ok(dropTracker(s, 'a', 2, gid));
    assert.deepEqual(strip(s), ['GROUP{B C A}']);
    assertTidy(s);
  });
});

describe('groupProgress (the ring on the group tab)', () => {
  const DAY = '2026-11-22';
  /** Give tracker `id` `n` entries today, with goal `goal`. */
  const log = (s, id, n, goal = 10) => {
    const t = s.trackers.find((x) => x.id === id);
    t.goal = goal;
    t.days[DAY] = { goal, events: Array.from({ length: n }, () => ({ v: 1 })) };
  };

  it("averages members' progress to their own goals, each capped at 100%", () => {
    const s = mk('A', 'B', 'C', 'D');
    const gid = groupWith(s, 'b', 'a');
    groupWith(s, 'c', 'a');
    log(s, 'a', 10); // 100%
    log(s, 'b', 6, 4); // 150% → 100
    log(s, 'c', 1); // 10%
    log(s, 'd', 10); // not in the group
    assert.deepEqual(groupProgress(s, gid, DAY), { pct: 70, done: false });
  });

  it('done once every member with a goal hit it; NO GOAL members are left out', () => {
    const s = mk('A', 'B');
    const gid = groupWith(s, 'b', 'a');
    log(s, 'a', 3, 3);
    s.trackers.find((t) => t.id === 'b').goal = null;
    s.trackers.find((t) => t.id === 'b').days[DAY] = { goal: null, events: [{ v: 1 }] };
    assert.deepEqual(groupProgress(s, gid, DAY), { pct: 100, done: true });
  });

  it('no member with a goal → no ring (pct null), not done', () => {
    const s = mk('A', 'B');
    const gid = groupWith(s, 'b', 'a');
    for (const t of s.trackers) t.goal = null;
    assert.deepEqual(groupProgress(s, gid, DAY), { pct: null, done: false });
    assert.deepEqual(groupProgress(s, 'nope', DAY), { pct: null, done: false });
  });
});

describe('deleteTracker with groups', () => {
  it('deleting the only member removes the group; deleting one of two keeps a group of one', () => {
    const s = mk('A', 'B', 'C', 'D');
    const g1 = groupWith(s, 'b', 'a');
    const g2 = groupWith(s, 'd', 'c');
    openGroup(s, g2);
    deleteTracker(s, 'a');
    assert.deepEqual(strip(s), ['GROUP[B]', 'GROUP 2{C D}']);
    deleteTracker(s, 'b');
    assert.equal(findGroup(s, g1), undefined);
    deleteTracker(s, 'c');
    assert.equal(findGroup(s, g2).last, 'd');
    assertTidy(s);
  });
});

describe('tidyGroups / normalizeState', () => {
  it('a file without groups loads with none', () => {
    const raw = JSON.parse(JSON.stringify(mk('A', 'B')));
    delete raw.groups;
    delete raw.settings.openGroup;
    for (const t of raw.trackers) delete t.group;
    const s = normalizeState(raw, NOW);
    assert.deepEqual([s.groups, s.settings.openGroup, s.trackers.map((t) => t.group)], [[], null, [null, null]]);
  });

  it('groups survive a save and load', () => {
    const s = mk('A', 'B', 'C');
    const gid = groupWith(s, 'c', 'a');
    renameGroup(s, gid, 'Work');
    noteActive(s, 'c');
    const back = normalizeState(JSON.parse(JSON.stringify(s)), NOW);
    assert.deepEqual([back.groups, back.settings.openGroup, strip(back)], [s.groups, gid, ['Work{A C}', 'B']]);
  });

  it('cleans bad data', () => {
    const raw = JSON.parse(JSON.stringify(mk('A', 'B', 'C', 'D', 'E', 'F')));
    raw.groups = [
      { id: 'g1', name: '  Work  ', last: 'nope', extra: 1 },
      { id: 'g1', name: 'Dup', last: null }, // duplicate id
      { id: 'g2', name: '', last: 'e' }, // blank name
      { id: 'g3', name: 'Empty', last: null }, // no members
      { id: 'a', name: 'Clash', last: null }, // id of a tracker
      { name: 'No id' }, 'junk', null,
    ];
    const g = (id, group) => (raw.trackers.find((t) => t.id === id).group = group);
    g('a', 'g1'); g('c', 'g1'); // not together: C is pulled next to A
    g('b', 'ghost'); // unknown → plain
    g('e', 'g2'); g('f', 7);
    raw.settings.openGroup = 'g3'; // dropped → reset
    const s = normalizeState(raw, NOW);
    assert.deepEqual(s.groups, [{ id: 'g1', name: 'Work', last: 'a' }, { id: 'g2', name: 'GROUP', last: 'e' }]);
    assert.deepEqual(strip(s), ['Work[A C]', 'B', 'D', 'GROUP[E]', 'F']);
    assert.equal(s.settings.openGroup, null);
    assertTidy(s);
  });

  it('archived members keep their slots; a group with only archived members is dropped', () => {
    const s = mk('A', 'X', 'B', 'C', 'Y');
    s.trackers[1].archived = true;
    s.trackers[4].archived = true;
    s.groups = [{ id: 'g1', name: 'G', last: null }, { id: 'g2', name: 'H', last: null }];
    s.trackers[0].group = 'g1';
    s.trackers[3].group = 'g1'; // A … C: B moves out of the way
    s.trackers[1].group = 'g1';
    s.trackers[4].group = 'g2';
    assert.equal(tidyGroups(s), true);
    assert.deepEqual(order(s), ['A', 'X', 'C', 'B', 'Y']);
    assert.deepEqual(s.groups.map((x) => x.id), ['g1']);
    assert.deepEqual(s.trackers.map((t) => t.group), ['g1', 'g1', 'g1', null, null]);
    assert.equal(tidyGroups(s), false);
  });
});

describe('mergeState with groups', () => {
  it('adds incoming groups that are new by id, with their new trackers pulled together', () => {
    const s = mk('A', 'B');
    const mine = groupWith(s, 'b', 'a');
    const inc = mk('A', 'B', 'P', 'Q', 'R');
    const theirs = groupWith(inc, 'r', 'p'); // A B [P R] Q
    inc.groups.push({ id: mine, name: 'Other name', last: null }); // same id as mine: not added
    inc.trackers.find((t) => t.id === 'a').group = theirs; // A is already here: keeps its own group
    tidyGroups(inc);
    mergeState(s, normalizeState(JSON.parse(JSON.stringify(inc)), NOW));
    assert.deepEqual(strip(s), ['GROUP[A B]', 'GROUP[P R]', 'Q']);
    assert.deepEqual(s.groups.map((g) => g.id), [mine, theirs]);
    assertTidy(s);
  });

  it('an incoming group whose trackers are all already here is not added', () => {
    const s = mk('A', 'B');
    const inc = mk('A', 'B');
    groupWith(inc, 'b', 'a');
    mergeState(s, inc);
    assert.deepEqual(s.groups, []);
    assert.deepEqual(strip(s), ['A', 'B']);
  });
});
