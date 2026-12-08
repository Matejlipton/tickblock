import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FIELDS, KINDS, SECTIONS, applyField, cleanValue, fieldById, fieldsIn } from '../src/fields.js';
import { goalOf } from '../src/model.js';
import { mkTracker } from './helpers.js';

const ctx = { today: '2026-11-22' };

// These invariants check every descriptor, including ones added in later phases.
describe('field list is well-formed', () => {
  it('has unique ids, known kinds and existing sections', () => {
    const ids = FIELDS.map((f) => f.id);
    assert.equal(new Set(ids).size, ids.length, 'duplicate field id');
    const sections = new Set(SECTIONS.map((s) => s.id));
    for (const f of FIELDS) {
      assert.ok(KINDS.includes(f.kind), `${f.id}: unknown kind ${f.kind}`);
      assert.ok(sections.has(f.section), `${f.id}: unknown section ${f.section}`);
      assert.equal(typeof f.get, 'function', `${f.id}: get`);
      assert.equal(typeof f.set, 'function', `${f.id}: set`);
      assert.ok(f.label && f.label === f.label.toUpperCase(), `${f.id}: label should be uppercase`);
      if (f.kind === 'number') assert.ok(f.min !== undefined && f.max !== undefined && f.stepBy, `${f.id}: number needs min/max/stepBy`);
      if (f.kind === 'color') assert.ok(f.options?.length, `${f.id}: colour needs options`);
      if (f.kind === 'choice') assert.ok(f.choices?.length, `${f.id}: choice needs choices`);
      if (f.kind === 'money') assert.ok(f.max !== undefined, `${f.id}: money needs max`);
    }
  });

  it('every field reads a value from a fresh tracker', () => {
    const t = mkTracker();
    for (const f of FIELDS) assert.notEqual(f.get(t), undefined, f.id);
  });

  it('every section has at least one field', () => {
    const t = mkTracker();
    for (const s of SECTIONS) assert.ok(fieldsIn(s.id, t).length > 0, s.id);
  });
});

describe('cleaning raw input', () => {
  it('parses, rounds and clamps numbers; null only when allowed', () => {
    const goal = fieldById('goal');
    const step = fieldById('step');
    assert.equal(cleanValue(goal, ' 12 '), 12);
    assert.equal(cleanValue(goal, 7.6), 8);
    assert.equal(cleanValue(goal, 0), 1);
    assert.equal(cleanValue(goal, 1e12), goal.max);
    assert.equal(cleanValue(goal, null), null);
    assert.equal(cleanValue(goal, 'abc'), undefined);
    assert.equal(cleanValue(step, null), undefined);
  });

  it('reads money as typed text or cents, and only listed currencies', () => {
    const rate = fieldById('rate');
    assert.equal(cleanValue(rate, '1,75'), 175);
    assert.equal(cleanValue(rate, '£2'), 200);
    assert.equal(cleanValue(rate, 150), 150);
    assert.equal(cleanValue(rate, -5), undefined);
    assert.equal(cleanValue(rate, 'abc'), undefined);
    assert.equal(cleanValue(rate, '999999'), rate.max);
    assert.equal(cleanValue(fieldById('currency'), 'GBP'), 'GBP');
    assert.equal(cleanValue(fieldById('currency'), 'PLN'), undefined);
  });

  it('accepts only listed colours and real booleans', () => {
    assert.equal(cleanValue(fieldById('color'), 'cyan'), 'cyan');
    assert.equal(cleanValue(fieldById('color'), 'purple'), undefined);
    assert.equal(cleanValue({ kind: 'toggle' }, true), true);
    assert.equal(cleanValue({ kind: 'toggle' }, 'yes'), undefined);
  });
});

describe('applying edits', () => {
  it('renames with tidy whitespace and refuses blank names', () => {
    const t = mkTracker();
    assert.equal(applyField(t, 'name', '  Paid   work ', ctx), true);
    assert.equal(t.name, 'Paid work');
    assert.equal(applyField(t, 'name', '  ', ctx), false);
  });

  it('changes colour and reports no-ops', () => {
    const t = mkTracker();
    assert.equal(applyField(t, 'color', 'magenta', ctx), true);
    assert.equal(applyField(t, 'color', 'magenta', ctx), false);
    assert.equal(t.color, 'magenta');
  });

  it('sets, clamps and clears the goal; today follows it', () => {
    const t = mkTracker({ [ctx.today]: 3 });
    assert.equal(applyField(t, 'goal', '15', ctx), true);
    assert.equal(goalOf(t, ctx.today), 15);
    applyField(t, 'goal', null, ctx);
    assert.equal(t.goal, null);
    assert.equal(goalOf(t, ctx.today), null);
    applyField(t, 'goal', -4, ctx);
    assert.equal(t.goal, 1);
  });

  it('sets unit and step within limits', () => {
    const t = mkTracker();
    assert.equal(applyField(t, 'unit', '  ml ', ctx), true);
    assert.equal(t.unit, 'ml');
    assert.equal(applyField(t, 'unit', '', ctx), false);
    applyField(t, 'unit', 'x'.repeat(30), ctx);
    assert.equal(t.unit.length, 12);
    assert.equal(applyField(t, 'step', 250, ctx), true);
    assert.equal(t.step, 250);
    applyField(t, 'step', 0, ctx);
    assert.equal(t.step, 1);
  });

  it('shows money details only while earnings are on', () => {
    const t = mkTracker();
    assert.deepEqual(fieldsIn('money', t).map((f) => f.id), ['moneyEnabled']);
    assert.equal(applyField(t, 'moneyEnabled', true, ctx), true);
    assert.deepEqual(fieldsIn('money', t).map((f) => f.id), ['moneyEnabled', 'currency', 'rate', 'askEachTime']);
    applyField(t, 'currency', 'GBP', ctx);
    applyField(t, 'rate', '1.75', ctx);
    applyField(t, 'askEachTime', true, ctx);
    assert.deepEqual(t.money, { enabled: true, rateCents: 175, currency: 'GBP', askEachTime: true });
  });

  it('rejects unknown fields loudly and bad values quietly', () => {
    const t = mkTracker();
    assert.throws(() => applyField(t, 'nope', 1, ctx), /unknown field/);
    assert.equal(applyField(t, 'step', 'abc', ctx), false);
  });
});

describe('focus fields', () => {
  it('minutes show only while the focus timer is on, and are clamped to 1…180', () => {
    const t = mkTracker();
    assert.deepEqual(fieldsIn('focus', t).map((f) => f.id), ['focusEnabled']);
    assert.equal(applyField(t, 'focusEnabled', true, ctx), true);
    assert.deepEqual(fieldsIn('focus', t).map((f) => f.id), ['focusEnabled', 'focusMinutes', 'focusLogTime']);
    assert.equal(applyField(t, 'focusMinutes', '50', ctx), true);
    assert.equal(t.focus.minutes, 50);
    applyField(t, 'focusMinutes', 0, ctx);
    assert.equal(t.focus.minutes, 1);
    applyField(t, 'focusMinutes', 999, ctx);
    assert.equal(t.focus.minutes, 180);
    assert.equal(applyField(t, 'focusMinutes', 180, ctx), false);
  });
});

describe('LOG TIME', () => {
  it('is on for new trackers and toggles per tracker', () => {
    const a = mkTracker();
    const b = mkTracker();
    assert.equal(a.focus.logTime, true);
    assert.equal(applyField(a, 'focusLogTime', false, ctx), true);
    assert.equal(a.focus.logTime, false);
    assert.equal(b.focus.logTime, true, 'another tracker keeps its own choice');
    assert.equal(applyField(a, 'focusLogTime', 'no', ctx), false, 'only true/false');
  });
});

describe('NAME EACH +1', () => {
  it('is OFF for new trackers and takes only OFF / OPTIONAL / ALWAYS', () => {
    const t = mkTracker();
    const f = fieldById('entryNames');
    assert.equal(f?.section, 'counting');
    assert.deepEqual(f?.choices?.map((c) => c.label), ['OFF', 'OPTIONAL', 'ALWAYS']);
    assert.equal(t.entryNames, 'off');
    assert.equal(applyField(t, 'entryNames', 'always', ctx), true);
    assert.equal(t.entryNames, 'always');
    assert.equal(applyField(t, 'entryNames', 'always', ctx), false, 'no change');
    assert.equal(applyField(t, 'entryNames', 'sometimes', ctx), false);
    assert.equal(t.entryNames, 'always');
  });
});
