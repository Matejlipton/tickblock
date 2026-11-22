import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { messageFor } from '../src/copy.js';
import { defaultState } from '../src/model.js';

const T = '2026-11-22';
function mk(days, goal = 10) {
  const s = defaultState();
  s.goal = goal;
  for (const [k, count] of Object.entries(days)) s.days[k] = { count, times: [], goal };
  return s;
}

describe('message line', () => {
  it('opens the day with a stable line', () => {
    const a = messageFor(mk({}), T);
    assert.equal(a, messageFor(mk({}), T));
    assert.doesNotMatch(a, /to go/);
  });

  it('counts down to the goal', () => {
    assert.match(messageFor(mk({ [T]: 3 }), T), /<b>7 to go\.<\/b>$/);
    assert.match(messageFor(mk({ [T]: 9 }), T), /<b>1 to go\.<\/b>$/);
  });

  it('celebrates hitting and passing the goal', () => {
    assert.match(messageFor(mk({ [T]: 10 }), T), /Goal smashed/);
    assert.match(messageFor(mk({ [T]: 12 }), T), /\+2 over goal/);
  });

  it('calls out a new personal best before anything else', () => {
    assert.match(messageFor(mk({ '2026-11-01': 5, [T]: 6 }), T), /New personal best\.<\/b> 6 and counting/);
    assert.match(messageFor(mk({ '2026-11-01': 5, [T]: 5 }), T), /5 to go/);
  });
});
