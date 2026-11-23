// @ts-check
// The motivating line under the big number. Pure, tested in tests/copy.test.js.
import { bestExcept, parseDayKey, progress } from './model.js';

const OPENERS = [
  'Fresh day, empty counter. <b>Grab the first one.</b>',
  'The first one is the hardest. <b>Go.</b>',
  "Zero is just a starting line. <b>Let's move.</b>",
  'One block at a time. <b>Start stacking.</b>',
];
const EARLY = ['Warmed up.', 'Nice start.', 'Rolling now.', 'Off the mark.'];
const MID = ['Momentum is real.', "You're in the zone.", 'Keep the rhythm.', 'Stacking them up.'];
const LATE = ['Final stretch.', 'So close.', 'Almost there.', 'Finish it.'];
const BONUS = ['Bonus round.', 'Overachiever mode.', 'Pure profit now.', 'Unstoppable.'];

/** Escape text that came from the user (tracker names / units). @param {string} s */
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] || c);

/**
 * HTML for the message line (safe for innerHTML: user text is escaped).
 * Picks are deterministic so the text doesn't flicker between renders.
 * @param {import('./model.js').Tracker} t @param {string} today
 */
export function messageFor(t, today) {
  const { count: n, goal } = progress(t, today);
  if (n === 0) return OPENERS[parseDayKey(today).getDate() % OPENERS.length];
  const prevBest = bestExcept(t, today);
  if (prevBest > 0 && n > prevBest) return `<b>New personal best.</b> ${n} and counting.`;
  if (goal === null) return `${MID[n % MID.length]} <b>${n} ${esc(t.unit)} today.</b>`;
  const left = goal - n;
  if (left > 0) {
    const p = n / goal;
    const pool = p < 0.34 ? EARLY : p < 0.75 ? MID : LATE;
    return `${pool[n % pool.length]} <b>${left} to go.</b>`;
  }
  if (left === 0) return '<b>Goal smashed.</b> Everything from here is bonus.';
  return `${BONUS[n % BONUS.length]} <b>+${-left} over goal.</b>`;
}
