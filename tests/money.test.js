import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_CENTS, centsToInput, currencySymbol, formatMoney, formatMoneyShort, formatRateShort, isCurrency, nextCurrency, parseMoney, typedCurrency } from '../src/money.js';

describe('money', () => {
  it('formats cents in the tracker currency', () => {
    assert.equal(formatMoney(175, 'USD'), '$1.75');
    assert.equal(formatMoney(175, 'GBP'), '£1.75');
    assert.equal(formatMoney(175, 'EUR'), '€1.75');
    assert.equal(formatMoney(123456, 'USD'), '$1,234.56');
    assert.equal(formatMoney(5, 'XYZ'), '$0.05'); // unknown currency falls back to USD
    assert.equal(centsToInput(150), '1.50');
  });

  it('finds a typed currency symbol, and steps through the currencies', () => {
    assert.deepEqual(['£4', '4 €', '$1', '4.00', ''].map(typedCurrency), ['GBP', 'EUR', 'USD', undefined, undefined]);
    assert.deepEqual(['USD', 'GBP', 'EUR'].map(nextCurrency), ['GBP', 'EUR', 'USD']);
  });

  it('rounds a rate to whole money, keeping pence under 1', () => {
    const cases = [[1999, '£20'], [1949, '£19'], [1950, '£20'], [100, '£1'], [40, '£0.40'], [0, '£0'], [1234567, '£12.3k']];
    for (const [cents, text] of cases) assert.equal(formatRateShort(cents, 'GBP'), text, String(cents));
  });

  it('shortens big amounts for small tiles', () => {
    const cases = [[975, '£9.75'], [12345, '£123.45'], [99999, '£999.99'], [123456, '£1,235'], [999999, '£10,000'],
      [1234567, '£12.3k'], [9999999, '£99.9k'], [12345678, '£123k'], [0, '£0'], [2000, '£20'], [99900, '£999'], [1999, '£19.99']];
    for (const [cents, text] of cases) assert.equal(formatMoneyShort(cents, 'GBP'), text, String(cents));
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
