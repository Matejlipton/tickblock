// Folding the stat tiles (state.settings.statsFolded). The row collapses to nothing while the
// Rust side shrinks the window by the same height (actions.js toggleStatsFold), so the
// history card and footer slide up with the bottom edge and no empty space is left.
// FOLD_MS matches --fold-ms in style.css.

export const FOLD_MS = 160;
const GAP = 10; // main's flex gap; the folded row takes its gap with it (margin-top: -10px)

const stats = /** @type {HTMLElement} */ (document.querySelector('.stats'));
const root = document.documentElement;
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let rowH = 86; // last measured height of the open row (a fallback until measured)
let folded = false;
let first = true;

/** Height the window loses when the row folds (the row + its gap), in CSS px. */
export function foldDelta() {
  if (!folded && stats.offsetHeight > 0) rowH = stats.offsetHeight;
  return rowH + GAP;
}

/** Show the row folded or open. Animates, except on the first call (boot) and under reduced motion. @param {boolean} on */
export function syncFold(on) {
  const instant = first || reduce;
  first = false;
  if (on === folded) return;
  foldDelta(); // measure while still open
  folded = on;
  // A fixed height to animate from / to; dropped again once open, so the row can size itself.
  stats.style.setProperty('--stats-h', `${rowH}px`);
  if (instant) {
    root.classList.add('fold-instant');
    root.classList.toggle('stats-folded', on);
    if (!on) stats.style.removeProperty('--stats-h');
    void stats.offsetHeight;
    requestAnimationFrame(() => root.classList.remove('fold-instant'));
    return;
  }
  void stats.offsetHeight;
  stats.classList.add('folding');
  root.classList.toggle('stats-folded', on);
}

stats.addEventListener('transitionend', (e) => {
  if (e.target !== stats || e.propertyName !== 'height') return;
  stats.classList.remove('folding');
  if (!folded) stats.style.removeProperty('--stats-h');
});
