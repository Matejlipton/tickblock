// Drag a tab sideways to move it. Pointer events, not HTML5 drag-and-drop: the
// webview's native drop handling gets in the way of that, and its ghost image
// can't be styled. A press only becomes a drag after a few px, so clicks,
// double-clicks (rename) and right-clicks work as before.
//
// While dragging, the strip gets `.reordering` (every tab at its rest width, no
// hover lens) and the tab `.dragging`: it lifts and follows the pointer (`--dx`),
// and the tabs it passes slide aside to open the gap where it will land. On
// release the transforms are cleared, `drop(id, slot)` reorders the trackers
// (render() then moves the DOM), and the tab settles from where it was let go.
// Esc or a lost pointer puts everything back. UI only: the caller does the rest.

const THRESHOLD = 5; // px before a press becomes a drag
const EDGE = 28; // px from the strip's edge where it scrolls by itself
const SCROLL_STEP = 7; // px per frame while scrolling

/**
 * @typedef {{ lift: () => void, slot: (dir: number) => void, drop: (id: string, toIndex: number) => void }} DragHandlers
 * @param {HTMLElement} strip
 * @param {DragHandlers} on
 */
export function enableTabDrag(strip, on) {
  /** @type {null | { tab: HTMLElement, pointerId: number, startX: number, x: number, dragging: boolean,
   *   tabs: HTMLElement[], from: number, left: number[], width: number[], gap: number, startScroll: number, slot: number, dx: number, raf: number }} */
  let d = null;
  let swallowClick = false;
  /** @type {number | undefined} */
  let settleTimer;

  const tabsNow = () => /** @type {HTMLElement[]} */ ([...strip.querySelectorAll(':scope > .tab')]);

  strip.addEventListener('pointerdown', (e) => {
    if (d || e.button !== 0 || !(e.target instanceof Element)) return;
    const tab = e.target.closest('.tab');
    if (!(tab instanceof HTMLElement) || tab.classList.contains('renaming') || e.target.closest('input')) return;
    if (tabsNow().length < 2) return;
    d = { tab, pointerId: e.pointerId, startX: e.clientX, x: e.clientX, dragging: false, tabs: [], from: 0, left: [], width: [], gap: 0, startScroll: 0, slot: 0, dx: 0, raf: 0 };
  });

  strip.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.pointerId) return;
    d.x = e.clientX;
    if (!d.dragging) {
      if (Math.abs(e.clientX - d.startX) < THRESHOLD) return;
      begin();
    }
    update();
  });

  strip.addEventListener('pointerup', (e) => {
    if (!d || e.pointerId !== d.pointerId) return;
    if (d.dragging) finish(true);
    else d = null;
  });
  strip.addEventListener('pointercancel', () => { if (d?.dragging) finish(false); else d = null; });
  strip.addEventListener('lostpointercapture', () => { if (d?.dragging) finish(false); });

  // The click that ends a drag isn't a tab switch.
  strip.addEventListener('click', (e) => {
    if (!swallowClick) return;
    e.stopImmediatePropagation();
    e.preventDefault();
  }, true);

  function onKey(/** @type {KeyboardEvent} */ e) {
    if (e.key !== 'Escape' || !d?.dragging) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    finish(false);
  }

  function begin() {
    if (!d) return;
    clearTimeout(settleTimer);
    d.dragging = true;
    strip.classList.remove('settling');
    strip.classList.add('reordering'); // rest widths first, then measure
    d.tabs = tabsNow();
    d.from = d.tabs.indexOf(d.tab);
    d.left = d.tabs.map((t) => t.offsetLeft);
    d.width = d.tabs.map((t) => t.offsetWidth);
    d.gap = parseFloat(getComputedStyle(strip).columnGap) || 0;
    d.startScroll = strip.scrollLeft;
    d.slot = d.from;
    d.tab.classList.add('dragging');
    try { d.tab.setPointerCapture(d.pointerId); } catch { /* pointer already gone: lostpointercapture won't come, the next pointerup ends it */ }
    addEventListener('keydown', onKey, true);
    on.lift();
    const loop = () => {
      if (!d?.dragging) return;
      const r = strip.getBoundingClientRect();
      const step = d.x < r.left + EDGE ? -SCROLL_STEP : d.x > r.right - EDGE ? SCROLL_STEP : 0;
      if (step) {
        const before = strip.scrollLeft;
        strip.scrollLeft += step;
        if (strip.scrollLeft !== before) update();
      }
      d.raf = requestAnimationFrame(loop);
    };
    d.raf = requestAnimationFrame(loop);
  }

  /** Follow the pointer, and slide the tabs between the old and new place aside. */
  function update() {
    if (!d) return;
    const { tabs, from, left, width, gap } = d;
    const last = tabs.length - 1;
    const w = width[from];
    const raw = d.x - d.startX + (strip.scrollLeft - d.startScroll);
    const dx = Math.max(left[0] - left[from], Math.min(left[last] + width[last] - w - left[from], raw));
    d.dx = dx;
    d.tab.style.setProperty('--dx', `${dx}px`);

    const centre = left[from] + dx + w / 2;
    let slot = 0;
    tabs.forEach((_, i) => { if (i !== from && left[i] + width[i] / 2 < centre) slot++; });
    if (slot === d.slot) return;
    on.slot(slot > d.slot ? 1 : -1);
    d.slot = slot;
    tabs.forEach((t, i) => {
      if (i === from) return;
      const shift = from < slot && i > from && i <= slot ? -(w + gap) : slot < from && i >= slot && i < from ? w + gap : 0;
      t.style.transform = shift ? `translateX(${shift}px)` : '';
    });
  }

  /** @param {boolean} commit drop at the new place (false: everything slides back) */
  function finish(commit) {
    if (!d) return;
    const { tab, tabs, from, slot, pointerId, left, dx } = d;
    cancelAnimationFrame(d.raf);
    removeEventListener('keydown', onKey, true);
    d = null;
    swallowClick = true;
    setTimeout(() => { swallowClick = false; });
    if (tab.hasPointerCapture(pointerId)) tab.releasePointerCapture(pointerId);

    if (commit && slot !== from) {
      // The others already stand where the new order puts them: drop their shifts with
      // no transition, reorder, then let the dragged tab settle from where it was let go.
      strip.classList.add('settling');
      tab.classList.remove('dragging');
      tab.style.removeProperty('--dx');
      for (const t of tabs) t.style.transform = '';
      on.drop(tab.dataset.id || '', slot);
      tab.style.transform = `translateX(${left[from] + dx - tab.offsetLeft}px)`;
      void tab.offsetWidth;
      strip.classList.remove('settling');
      tab.style.transform = '';
    } else {
      tab.classList.remove('dragging');
      tab.style.removeProperty('--dx');
      for (const t of tabs) t.style.transform = '';
    }
    // Keep rest widths until the slide/settle is over, then hover can widen tabs again.
    settleTimer = setTimeout(() => strip.classList.remove('reordering'), 220);
  }
}
