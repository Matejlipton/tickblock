import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addEntry, earnedOn, foreignOn, lastAmount } from '../src/model.js';
import { MAX_CENTS } from '../src/money.js';
import { cleanRates, parseRates, plausibleRates, toTracker } from '../src/rates.js';
import { newState, normalizeState } from '../src/trackers.js';
import { NOW, mkTracker } from './helpers.js';

const T = '2026-11-22';
const RATES = { checked: T, perEur: { EUR: 1, USD: 1.1, GBP: 0.88 } }; // £1 = $1.25
const reply = [{ date: T, base: 'EUR', quote: 'GBP', rate: 0.88 }, { date: T, base: 'EUR', quote: 'USD', rate: 1.1 }];

describe('exchange rates', () => {
  it('reads the service reply, and refuses one with a currency missing or broken', () => {
    assert.deepEqual(parseRates(reply, T), RATES);
    for (const bad of [null, {}, [], [null], reply.slice(1), [reply[0], { ...reply[1], rate: 0 }], [reply[0], { ...reply[1], rate: '1.1' }]]) {
      assert.equal(parseRates(bad, T), null, JSON.stringify(bad));
    }
    assert.equal(cleanRates({ ...RATES, checked: 'yesterday' }), null);
  });

  it('refuses a wild jump from the last rates, unless those are over a week old', () => {
    const next = (GBP, checked = '2026-11-23') => ({ checked, perEur: { ...RATES.perEur, GBP } });
    assert.equal(plausibleRates(next(8.8), null), true); // nothing to compare with
    assert.equal(plausibleRates(next(0.9), RATES), true);
    assert.equal(plausibleRates(next(8.8), RATES), false);
    assert.equal(plausibleRates(next(0.088), RATES), false);
    assert.equal(plausibleRates(next(8.8, '2026-11-29'), RATES), false);
    assert.equal(plausibleRates(next(8.8, '2026-11-30'), RATES), true);
  });

  it('converts to whole cents and keeps what was typed', () => {
    assert.deepEqual(toTracker(400, 'GBP', 'USD', RATES), { cents: 500, orig: { cents: 400, currency: 'GBP' } });
    assert.deepEqual(toTracker(333, 'EUR', 'USD', RATES), { cents: 366, orig: { cents: 333, currency: 'EUR' } });
    assert.equal(toTracker(MAX_CENTS, 'GBP', 'USD', RATES)?.cents, MAX_CENTS);
  });

  it('needs a rate only for another currency', () => {
    assert.deepEqual(toTracker(400, 'USD', 'USD', null), { cents: 400 });
    assert.equal(toTracker(400, 'GBP', 'USD', null), undefined);
  });
});

describe('entries in another currency', () => {
  const mixed = () => {
    const t = mkTracker();
    t.money = { enabled: true, rateCents: 100, currency: 'USD', askEachTime: true };
    addEntry(t, T, T, NOW, { cents: 2000 });
    addEntry(t, T, T, NOW, toTracker(400, 'GBP', 'USD', RATES));
    addEntry(t, T, T, NOW, toTracker(100, 'GBP', 'USD', RATES));
    addEntry(t, T, T, NOW, toTracker(100, 'EUR', 'USD', RATES));
    return t;
  };

  it('add up in the tracker currency, with the original amounts listed per currency', () => {
    const t = mixed();
    assert.equal(earnedOn(t, T), 2000 + 500 + 125 + 110);
    assert.deepEqual(foreignOn(t, T), [{ currency: 'GBP', cents: 500, value: 625 }, { currency: 'EUR', cents: 100, value: 110 }]);
    assert.deepEqual(foreignOn(t, '2026-11-21'), []);
  });

  it('are skipped when prefilling the next amount', () => {
    assert.equal(lastAmount(mixed()), 2000);
  });

  it('survive saving and loading; a broken original is dropped, its value kept', () => {
    const s = newState(NOW);
    s.settings.rates = RATES;
    s.trackers = [mixed()];
    s.settings.activeTrackerId = s.trackers[0].id;
    const raw = JSON.parse(JSON.stringify(s));
    assert.deepEqual(normalizeState(raw, NOW), s);
    raw.trackers[0].days[T].events[1].orig.currency = 'XYZ';
    raw.settings.rates.perEur.USD = -1;
    const fixed = normalizeState(raw, NOW);
    assert.deepEqual(fixed?.trackers[0].days[T].events[1], { at: NOW, v: 1, cents: 500 });
    assert.equal(fixed?.settings.rates, null);
  });
});
