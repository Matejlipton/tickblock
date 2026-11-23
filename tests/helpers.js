// Shared test helpers (not a test file itself: it doesn't end in .test.js).
import { createTracker } from '../src/trackers.js';

export const NOW = '2026-11-22T10:00:00.000Z';

/**
 * A tracker whose `days` are given as { 'YYYY-MM-DD': count } or { key: { count, goal } }.
 * Each count becomes that many 1-entries.
 */
export function mkTracker(days = {}, { goal = 10, step = 1, name = 'Tasks', unit = 'tasks' } = {}) {
  const t = createTracker({ name, goal, step, unit }, NOW);
  for (const [k, v] of Object.entries(days)) {
    const { count, goal: g = goal } = typeof v === 'number' ? { count: v } : v;
    t.days[k] = { goal: g, events: Array.from({ length: count }, () => ({ v: 1 })) };
  }
  return t;
}
