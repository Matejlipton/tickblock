// @ts-check
// Export / import formats and merging. Pure; tested in tests/io.test.js.
// The Rust side only shows the file dialogs and reads/writes the text.
import { activeTracker, countOf, earnedOn, isDayKey } from './model.js';
import { centsToInput, parseMoney } from './money.js';
import { tidyGroups } from './groups.js';
import { createTracker, normalizeState } from './trackers.js';

/** @typedef {import('./model.js').State} State @typedef {import('./model.js').Tracker} Tracker */
/** @typedef {{ date: string, count: number, tracker?: string, cents?: number }} CsvRow */

/** Full backup: the whole state. @param {State} s */
export const toJson = (s) => JSON.stringify(s, null, 2);

/**
 * Spreadsheet export: one row per tracker per day. `earned` is the day's total
 * (e.g. 1.75) in the tracker's `currency`; both are blank for trackers that
 * have never recorded money.
 * @param {State} s
 */
export function toCsv(s) {
  const lines = ['tracker,date,count,goal,earned,currency'];
  for (const t of s.trackers) {
    const hasMoney = t.money.enabled || Object.values(t.days).some((d) => d.events.some((e) => e.cents !== undefined));
    for (const key of Object.keys(t.days).sort()) {
      const goal = t.days[key].goal;
      const earned = hasMoney ? centsToInput(earnedOn(t, key)) : '';
      lines.push([csvField(t.name), key, countOf(t, key), goal === null ? '' : goal, earned, hasMoney ? t.money.currency : ''].join(','));
    }
  }
  return `${lines.join('\n')}\n`;
}

/** @param {string} v */
const csvField = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Split one CSV line (handles quotes; accepts `,` `;` or tab). @param {string} line */
function splitCsvLine(line) {
  /** @type {string[]} */
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === ';' || c === '\t') { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/**
 * Read rows from a CSV. With a header row, columns are found by name
 * (`date`, `count`, optional `tracker`); without one, it's `date,count`.
 * Invalid rows are skipped.
 * @param {string} text @returns {CsvRow[]}
 */
export function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) return [];
  const head = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const hasHeader = head.includes('date');
  const col = hasHeader
    ? { date: head.indexOf('date'), count: head.indexOf('count'), tracker: head.indexOf('tracker'), earned: head.indexOf('earned') }
    : { date: 0, count: 1, tracker: -1, earned: -1 };
  /** @type {CsvRow[]} */
  const rows = [];
  for (const line of hasHeader ? lines.slice(1) : lines) {
    const f = splitCsvLine(line);
    const date = (f[col.date] || '').replace(/\//g, '-');
    const count = Number(f[col.count]);
    if (!isDayKey(date) || !Number.isFinite(count) || count <= 0) continue;
    /** @type {CsvRow} */
    const row = { date, count };
    if (col.tracker >= 0 && f[col.tracker]) row.tracker = f[col.tracker];
    const cents = col.earned >= 0 && f[col.earned] ? parseMoney(f[col.earned]) : undefined;
    if (cents !== undefined) row.cents = cents;
    rows.push(row);
  }
  return rows;
}

/**
 * Understand an import file by its extension: CSV rows, or a v2 JSON state.
 * Throws with a readable message if it's neither.
 * @param {string} fileName @param {string} text @param {string} nowIso
 * @returns {{ kind: 'rows', rows: CsvRow[] } | { kind: 'state', state: State }}
 */
export function parseImport(fileName, text, nowIso) {
  if (/\.csv$/i.test(fileName)) {
    const rows = parseCsv(text);
    if (rows.length === 0) throw new Error('No rows with a date and a count in that CSV');
    return { kind: 'rows', rows };
  }
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error("That file isn't valid JSON"); }
  const state = normalizeState(raw, nowIso);
  if (!state) throw new Error("That isn't a Tickblock file in the current format");
  return { kind: 'state', state };
}

/** @param {State} s @param {string} name */
const findByName = (s, name) => s.trackers.find((t) => t.name.toLowerCase() === name.toLowerCase());

/**
 * Merge another state into `s`. Trackers match by id, then by name; unknown ones are added.
 * For a day in both, the side with the higher total wins, so importing never lowers a number.
 * Incoming tab groups not already here (by id) are added; trackers already here keep their own groups.
 * @param {State} s @param {State} incoming
 */
export function mergeState(s, incoming) {
  if (!Array.isArray(s.groups)) s.groups = [];
  for (const g of incoming.groups ?? []) if (!s.groups.some((x) => x.id === g.id)) s.groups.push({ ...g });
  let added = 0;
  let updated = 0;
  let newTrackers = 0;
  for (const inT of incoming.trackers) {
    const target = s.trackers.find((t) => t.id === inT.id) || findByName(s, inT.name);
    if (!target) {
      const copy = structuredClone(inT); // its id can't clash: a matching id would have been found above
      s.trackers.push(copy);
      newTrackers++;
      added += Object.keys(copy.days).length;
      continue;
    }
    for (const [key, day] of Object.entries(inT.days)) {
      if (!target.days[key]) { target.days[key] = structuredClone(day); added++; }
      else if (countOf(inT, key) > countOf(target, key)) { target.days[key] = structuredClone(day); updated++; }
    }
    for (const [key, c] of Object.entries(inT.goalChanges ?? {})) if (!target.goalChanges[key]) target.goalChanges[key] = { ...c };
  }
  tidyGroups(s); // new members joined at the end are pulled to their group; groups nobody joined are dropped
  return { added, updated, newTrackers };
}

/**
 * Merge CSV rows. A row goes to the tracker named in its `tracker` column
 * (created if missing), otherwise to the active tracker. Higher total wins.
 * @param {State} s @param {CsvRow[]} rows @param {string} nowIso
 */
export function mergeRows(s, rows, nowIso) {
  let added = 0;
  let updated = 0;
  let newTrackers = 0;
  for (const row of rows) {
    let t = row.tracker ? findByName(s, row.tracker) : activeTracker(s);
    if (!t) {
      t = createTracker({ name: row.tracker }, nowIso, s.trackers.map((x) => x.id));
      s.trackers.push(t);
      newTrackers++;
    }
    const existing = countOf(t, row.date);
    if (existing >= row.count) continue;
    const goal = t.days[row.date] ? t.days[row.date].goal : t.goal;
    /** @type {import('./model.js').Entry} */
    const entry = { v: row.count, manual: true };
    if (row.cents !== undefined) entry.cents = row.cents;
    t.days[row.date] = { goal, events: [entry] };
    if (existing === 0) added++; else updated++;
  }
  return { added, updated, newTrackers };
}
