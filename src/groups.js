// @ts-check
// Tab groups: trackers dragged together under one group tab that folds/unfolds them.
// Pure (no DOM / I/O); tested in tests/groups.test.js.
//
// Data (optional fields, no version bump): `state.groups = [{ id, name, last }]`
// (`last` = the member used last), `tracker.group` = a group id or null, and
// `settings.openGroup` = the one unfolded group, or null. A group's visible members
// sit next to each other in `state.trackers` and the group sits where its first
// member is, so visibleTrackers() is the strip order with every group open.
// tidyGroups() restores all of that; every action here ends with it.
//
// Indexes (`toIndex`, slots) count visible trackers in that order, like
// moveTracker() in trackers.js: the place the moved tracker (or a group's first
// member) ends up at. It imports only model.js (trackers.js imports it).
import { tabProgress } from './model.js';

/** @typedef {import('./model.js').State} State @typedef {import('./model.js').Tracker} Tracker @typedef {import('./model.js').Group} Group */
/** @typedef {{ kind: 'tracker', id: string } | { kind: 'group', id: string, members: string[], open: boolean }} StripItem */

/** Longest group name: the same as NAME_MAX for tracker names in trackers.js. */
export const GROUP_NAME_MAX = 24;

/** @param {State} s */
const visible = (s) => s.trackers.filter((t) => !t.archived);
/** @param {State} s @returns {Group[]} */
const groupsOf = (s) => (Array.isArray(s.groups) ? s.groups : []);
/** @param {unknown} x @returns {x is Record<string, any>} */
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
/** @param {number} n @param {number} lo @param {number} hi */
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
/** @param {string} name */
const cleanName = (name) => name.replace(/\s+/g, ' ').trim().slice(0, GROUP_NAME_MAX).trim();
/** What the actions compare to report whether anything changed. @param {State} s */
const snapshot = (s) => JSON.stringify([s.trackers.map((t) => [t.id, t.group]), s.groups, s.settings.openGroup]);

/** @param {State} s @param {string | null | undefined} gid */
export const findGroup = (s, gid) => groupsOf(s).find((g) => g.id === gid);

/** A group's visible trackers, in strip order. @param {State} s @param {string} gid */
export const members = (s, gid) => visible(s).filter((t) => t.group === gid);

/** Member colours in order, for the group tab's mosaic. @param {State} s @param {string} gid */
export const mosaic = (s, gid) => members(s, gid).map((t) => t.color);

/**
 * A group's combined progress today, for the ring around its group tab's mosaic: the
 * average of its members' progress to their own goals (each capped at 100%), so trackers
 * counting different things weigh the same. Members with no goal are left out; pct is null
 * when none has a goal. done = every member with a goal has hit it.
 * @param {State} s @param {string} gid @param {string} today
 * @returns {{ pct: number | null, done: boolean }}
 */
export function groupProgress(s, gid, today) {
  const ps = members(s, gid).map((t) => tabProgress(t, today)).filter((p) => p.pct !== null);
  if (ps.length === 0) return { pct: null, done: false };
  const pct = ps.reduce((sum, p) => sum + /** @type {number} */ (p.pct), 0) / ps.length;
  return { pct, done: ps.every((p) => p.done) };
}

/**
 * The tab strip: plain trackers and groups (each with its members and whether it's open), in order.
 * @param {State} s @returns {StripItem[]}
 */
export function stripItems(s) {
  /** @type {StripItem[]} */
  const items = [];
  const seen = new Set();
  for (const t of visible(s)) {
    const g = findGroup(s, t.group);
    if (!g) items.push({ kind: 'tracker', id: t.id });
    else if (!seen.has(g.id)) {
      seen.add(g.id);
      items.push({ kind: 'group', id: g.id, members: members(s, g.id).map((m) => m.id), open: s.settings.openGroup === g.id });
    }
  }
  return items;
}

/** "GROUP", "GROUP 2"… — the first name no group has yet (case-insensitive). @param {State} s */
export function nextGroupName(s) {
  const taken = new Set(groupsOf(s).map((g) => g.name.toLowerCase()));
  if (!taken.has('group')) return 'GROUP';
  for (let n = 2; ; n++) if (!taken.has(`group ${n}`)) return `GROUP ${n}`;
}

/** @param {State} s */
function newGroupId(s) {
  const used = new Set([...groupsOf(s).map((g) => g.id), ...s.trackers.map((t) => t.id)]);
  for (;;) {
    const id = `group-${Math.random().toString(36).slice(2, 6)}`;
    if (!used.has(id)) return id;
  }
}

/**
 * The group whose run a slot of `list` falls inside (between two of its members), with
 * the slots at the run's two edges; null at a run's edge or between different groups.
 * @param {Tracker[]} list @param {number} slot
 * @returns {{ group: string, start: number, end: number } | null}
 */
export function runAt(list, slot) {
  const g = list[slot - 1]?.group;
  if (!g || list[slot]?.group !== g) return null;
  let start = slot - 1;
  while (list[start - 1]?.group === g) start--;
  let end = slot + 1;
  while (list[end]?.group === g) end++;
  return { group: g, start, end };
}

/** Move a slot that falls inside a group's run to the nearer edge (the start when both are as near). @param {Tracker[]} list @param {number} slot */
function snapOut(list, slot) {
  const run = runAt(list, slot);
  return !run ? slot : slot - run.start <= run.end - slot ? run.start : run.end;
}

/**
 * Put `block` (visible trackers, in order) at `slot` among the other visible trackers:
 * just before the one at that place, or after the last one. Archived trackers stay
 * next to the trackers they were next to.
 * @param {State} s @param {Tracker[]} block @param {number} slot
 */
export function placeBlock(s, block, slot) {
  const rest = s.trackers.filter((t) => !block.includes(t));
  const others = rest.filter((t) => !t.archived);
  const at = slot < others.length ? rest.indexOf(others[slot]) : rest.indexOf(others[others.length - 1]) + 1;
  rest.splice(at, 0, ...block);
  s.trackers = rest;
}

/**
 * Drop tracker `dragId` onto `targetId`. A plain tracker → a new group holding the
 * target then the dragged one, where the target is. A tracker in a group, or a
 * group id → the dragged one joins that group at its end (leaving its old group).
 * Returns the group id, or null if refused (unknown ids, onto itself, dragging a group).
 * @param {State} s @param {string} dragId @param {string} targetId
 */
export function groupWith(s, dragId, targetId) {
  const vis = visible(s);
  const drag = vis.find((t) => t.id === dragId);
  if (!drag || dragId === targetId) return null;
  const target = vis.find((t) => t.id === targetId);
  let g = target ? findGroup(s, target.group) : findGroup(s, targetId);
  if (!target && !g) return null;
  const others = vis.filter((t) => t !== drag);
  if (g) {
    if (drag.group === g.id) return g.id;
    const gid = g.id;
    drag.group = gid;
    const after = others.findLastIndex((t) => t.group === gid);
    placeBlock(s, [drag], after < 0 ? others.length : after + 1);
  } else {
    const t = /** @type {Tracker} */ (target);
    const active = s.settings.activeTrackerId;
    g = { id: newGroupId(s), name: nextGroupName(s), last: active === drag.id ? drag.id : t.id };
    if (!Array.isArray(s.groups)) s.groups = [];
    s.groups.push(g);
    t.group = g.id;
    drag.group = g.id;
    placeBlock(s, [drag], others.indexOf(t) + 1);
  }
  tidyGroups(s);
  return g.id;
}

/**
 * Take a tracker out of its group. It lands at visible index `toIndex` (moved to the
 * nearer edge if that's inside a group), or by default just after its old group.
 * A group left empty disappears. Returns whether it was in a group.
 * @param {State} s @param {string} id @param {number} [toIndex]
 */
export function leaveGroup(s, id, toIndex) {
  const vis = visible(s);
  const t = vis.find((x) => x.id === id);
  if (!t || !t.group) return false;
  const gid = t.group;
  const others = vis.filter((x) => x !== t);
  const after = others.findLastIndex((x) => x.group === gid);
  const slot = Number.isInteger(toIndex) ? clamp(/** @type {number} */ (toIndex), 0, others.length) : after < 0 ? vis.indexOf(t) : after + 1;
  t.group = null;
  placeBlock(s, [t], snapOut(others, slot));
  tidyGroups(s);
  return true;
}

/**
 * A tracker dragged to visible index `toIndex` (counted among the other visible trackers),
 * where the tab strip saw it land: inside group `gid` (it joins / stays there, at that
 * place if that's inside the group's run, else pulled to the group), or outside any
 * group (`gid` null: it leaves its group, and never lands inside another group's run).
 * Returns whether the order or its group changed. @param {State} s @param {string} id @param {number} toIndex @param {string | null} gid
 */
export function dropTracker(s, id, toIndex, gid) {
  const vis = visible(s);
  const t = vis.find((x) => x.id === id);
  if (!t || !Number.isInteger(toIndex)) return false;
  const before = snapshot(s);
  const others = vis.filter((x) => x !== t);
  const slot = clamp(toIndex, 0, others.length);
  if (gid && findGroup(s, gid)) {
    t.group = gid;
    placeBlock(s, [t], slot);
  } else {
    t.group = null;
    placeBlock(s, [t], snapOut(others, slot));
  }
  tidyGroups(s);
  return snapshot(s) !== before;
}

/** Dissolve a group: its trackers stay where they are as plain tabs (never deleted). @param {State} s @param {string} gid */
export function ungroup(s, gid) {
  if (!findGroup(s, gid)) return false;
  for (const t of s.trackers) if (t.group === gid) t.group = null;
  s.groups = groupsOf(s).filter((g) => g.id !== gid);
  tidyGroups(s); // also clears openGroup
  return true;
}

/** Rename (trimmed, spaces collapsed, max GROUP_NAME_MAX). Blank keeps the old name. Returns whether it changed. @param {State} s @param {string} gid @param {string} name */
export function renameGroup(s, gid, name) {
  const g = findGroup(s, gid);
  const clean = cleanName(String(name ?? ''));
  if (!g || !clean || clean === g.name) return false;
  g.name = clean;
  tidyGroups(s);
  return true;
}

/**
 * Move a whole group so its first member ends up at visible index `toIndex`
 * (moved to the nearer edge if that would split another group). Returns whether the order changed.
 * @param {State} s @param {string} gid @param {number} toIndex
 */
export function moveGroup(s, gid, toIndex) {
  const block = members(s, gid);
  if (block.length === 0 || !Number.isInteger(toIndex)) return false;
  const before = snapshot(s);
  const others = visible(s).filter((t) => !block.includes(t));
  placeBlock(s, block, snapOut(others, clamp(toIndex, 0, others.length)));
  tidyGroups(s);
  return snapshot(s) !== before;
}

/**
 * Unfold a group (folding any other: one is open at a time). Returns the tracker to
 * switch to: its last-used member, else its first; null for an unknown group.
 * @param {State} s @param {string} gid @returns {string | null}
 */
export function openGroup(s, gid) {
  const g = findGroup(s, gid);
  if (!g || members(s, gid).length === 0) return null;
  s.settings.openGroup = gid;
  tidyGroups(s); // makes `last` a member
  return g.last;
}

/** Fold a group (by default the open one). Returns whether it was open. @param {State} s @param {string | null} [gid] */
export function foldGroup(s, gid = s.settings.openGroup) {
  if (!gid || s.settings.openGroup !== gid) return false;
  s.settings.openGroup = null;
  tidyGroups(s);
  return true;
}

/**
 * A tracker became active: remember it as its group's last-used one and open that
 * group if it's folded (Ctrl+Tab / Ctrl+1..9 landing inside a folded group).
 * Returns whether anything changed. @param {State} s @param {string} trackerId
 */
export function noteActive(s, trackerId) {
  const t = visible(s).find((x) => x.id === trackerId);
  const g = t && findGroup(s, t.group);
  if (!t || !g) return false;
  const changed = g.last !== t.id || s.settings.openGroup !== g.id;
  g.last = t.id;
  s.settings.openGroup = g.id;
  tidyGroups(s);
  return changed;
}

/**
 * Make the groups consistent, whatever was loaded, merged or changed: bad or duplicate
 * groups dropped (and ids that clash with a tracker's), names cleaned (blank → the next
 * free name), unknown group ids on trackers → null, groups with no visible member dropped
 * (one member is fine), members pulled together at the first member's place, `last` a
 * visible member, `openGroup` a known group or null. Returns whether anything changed.
 * @param {State} s
 */
export function tidyGroups(s) {
  const before = snapshot(s);
  const trackerIds = new Set(s.trackers.map((t) => t.id));
  const ids = new Set();
  /** @type {Group[]} */
  const groups = [];
  for (const g of groupsOf(s)) {
    if (!isObj(g) || typeof g.id !== 'string' || !g.id || ids.has(g.id) || trackerIds.has(g.id)) continue;
    ids.add(g.id);
    g.name = typeof g.name === 'string' ? cleanName(g.name) : '';
    if (typeof g.last !== 'string') g.last = null;
    groups.push(g);
  }
  s.groups = groups;

  const vis = visible(s);
  for (const t of s.trackers) if (typeof t.group !== 'string' || !ids.has(t.group)) t.group = null;
  const used = new Set(vis.map((t) => t.group).filter(Boolean));
  s.groups = groups.filter((g) => used.has(g.id));
  for (const t of s.trackers) if (t.group && !used.has(t.group)) t.group = null; // archived members of a dropped group
  for (const g of s.groups) if (!g.name) g.name = nextGroupName(s);

  /** @type {Tracker[]} */
  const order = [];
  const placed = new Set();
  for (const t of vis) {
    if (!t.group) order.push(t);
    else if (!placed.has(t.group)) {
      placed.add(t.group);
      order.push(...vis.filter((m) => m.group === t.group));
    }
  }
  if (order.some((t, i) => t !== vis[i])) {
    let i = 0;
    s.trackers = s.trackers.map((t) => (t.archived ? t : order[i++])); // archived trackers keep their slots
  }

  for (const g of s.groups) {
    const ms = vis.filter((t) => t.group === g.id);
    if (!ms.some((t) => t.id === g.last)) g.last = ms[0].id;
  }
  if (typeof s.settings.openGroup !== 'string' || !s.groups.some((g) => g.id === s.settings.openGroup)) s.settings.openGroup = null;
  return snapshot(s) !== before;
}
