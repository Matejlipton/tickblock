import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valueParts } from '../src/statvalue.js';

const show = (text) => valueParts(text).map((p) => (p.unit ? `[${p.text}]` : p.text)).join('');

test('valueParts: units are marked, numbers kept whole', () => {
  assert.equal(show('0'), '0');
  assert.equal(show('12d'), '12[d]');
  assert.equal(show('$30'), '[$]30');
  assert.equal(show('£1.75'), '[£]1.75');
  assert.equal(show('$1,250'), '[$]1,250');
  assert.equal(show('$12.5k'), '[$]12.5[k]');
  assert.equal(show('1h 30m'), '1[h ]30[m]');
  assert.equal(show('—'), '[—]');
  assert.equal(show(''), '');
});

test('valueParts: the parts join back to the text', () => {
  for (const t of ['CA$30', '45s', '142h', '€0.40']) assert.equal(valueParts(t).map((p) => p.text).join(''), t);
});
