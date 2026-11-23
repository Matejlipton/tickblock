import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { messageFor } from '../src/copy.js';
import { mkTracker } from './helpers.js';

const T = '2026-11-22';

describe('message line', () => {
  it('opens the day with a stable line', () => {
    const a = messageFor(mkTracker(), T);
    assert.equal(a, messageFor(mkTracker(), T));
    assert.doesNotMatch(a, /to go/);
  });

  it('counts down to the goal', () => {
    assert.match(messageFor(mkTracker({ [T]: 3 }), T), /<b>7 to go\.<\/b>$/);
    assert.match(messageFor(mkTracker({ [T]: 9 }), T), /<b>1 to go\.<\/b>$/);
  });

  it('celebrates hitting and passing the goal', () => {
    assert.match(messageFor(mkTracker({ [T]: 10 }), T), /Goal smashed/);
    assert.match(messageFor(mkTracker({ [T]: 12 }), T), /\+2 over goal/);
  });

  it('calls out a new personal best before anything else', () => {
    assert.match(messageFor(mkTracker({ '2026-11-01': 5, [T]: 6 }), T), /New personal best\.<\/b> 6 and counting/);
    assert.match(messageFor(mkTracker({ '2026-11-01': 5, [T]: 5 }), T), /5 to go/);
  });

  it('without a goal, shows today’s amount in the tracker’s unit (escaped)', () => {
    assert.match(messageFor(mkTracker({ [T]: 3 }, { goal: null, unit: 'glasses' }), T), /<b>3 glasses today\.<\/b>$/);
    assert.match(messageFor(mkTracker({ [T]: 1 }, { goal: null, unit: '<b>x' }), T), /&lt;b&gt;x today/);
  });
});
