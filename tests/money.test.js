import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_CENTS, centsToInput, currencySymbol, formatMoney, isCurrency, parseMoney } from '../src/money.js';

describe('money', () => {
  it('formats cents in the tracker currency', () => {
    assert.equal(formatMoney(175, 'USD'), '$1.75');
    assert.equal(formatMoney(175, 'GBP'), '£1.75');
    assert.equal(formatMoney(175, 'EUR'), '€1.75');
    assert.equal(formatMoney(123456, 'USD'), '$1,234.56');
    assert.equal(formatMoney(5, 'XYZ'), '$0.05'); // unknown currency falls back to USD
    assert.equal(centsToInput(150), '1.50');
  });

  it('reads typed amounts with either decimal mark', () => {
    const cases = { '1.75': 175, '1,75': 175, '£2': 200, ' 3 ': 300, '0.5': 50, '1,234.50': 123450, '1.234,50': 123450, '12': 1200, '.99': 99 };
    for (const [text, cents] of Object.entries(cases)) assert.equal(parseMoney(text), cents, text);
  });

  it('rejects text without a number and negative amounts, caps huge ones', () => {
    for (const bad of ['', 'abc', '£', '-1', '1-']) assert.equal(parseMoney(bad), undefined, bad);
    assert.equal(parseMoney('99999999'), MAX_CENTS);
  });

  it('knows its currencies', () => {
    assert.ok(isCurrency('GBP'));
    assert.equal(isCurrency('PLN'), false);
    assert.equal(currencySymbol('EUR'), '€');
    assert.equal(currencySymbol('nope'), '$');
  });
});
