// Drag a tab sideways to move it. Pointer events, not HTML5 drag-and-drop: the
// webview's native drop handling gets in the way of that, and its ghost image
// can't be styled. A press only becomes a drag after a few px, so clicks,
// double-clicks (rename) and right-clicks work as before.
//
// While dragging, the strip gets `.reordering` (every tab at its rest width, no
// hover lens) and the dragged thing `.dragging`: it lifts and follows the pointer
// (`--dx`), and what it passes slides aside to open the gap where it will land.
// Esc or a lost pointer puts everything back. UI only: the caller does the rest.
//
// Tab groups (groups.js): the strip is a row of "units": plain tabs, and per group
// either its group tab + its members' tabs (open) or the whole folded group (one unit).
//  - Dragging a tab: hold it over the middle of another tab or a group tab for DWELL ms
//    and the target gets `.merge-target` (a dashed frame); let go there = group them.
//    Dropped between a group tab / member and a member of an open group, it joins that
//    group; a member let go past its group's frame leaves it. An open group's frame and
//    band (`--fl` / `--fr` on `.grp`) follow its tabs as they slide.
//  - Dragging a group tab moves the whole group (`.grp`) as one unit.

const THRESHOLD = 5; // px before a press becomes a drag
const EDGE = 28; // px from the strip's edge where it scrolls by itself
const SCROLL_STEP = 7; // px per frame while scrolling
const DWELL = 400; // ms over a tab's middle before letting go there groups them

/**
 * @typedef {{
 *   lift: () => void, slot: (dir: number) => void, ready: () => void,
 *   dropTab: (id: string, toIndex: number, group: string | null) => void,
 *   merge: (dragId: string, targetId: string) => void,
 *   dropGroup: (gid: string, toIndex: number) => void,
 * }} DragHandlers
 *   toIndex counts visible trackers (a folded group = its members), not including the dragged ones.
 * @typedef {{ el: HTMLElement, mark: HTMLElement, kind: 'tab' | 'gtab' | 'grp', id: string, group: string | null,
 *   count: number, left: number, width: number }} Unit
 *   mark = what gets the merge frame; count = trackers it stands for; group = the group it belongs to / is
 */

/**
 * @param {HTMLElement} strip
 * @param {DragHandlers} on
 */
export function enableTabDrag(strip, on) {
  /** @type {null | { el: HTMLElement, pointerId: number, startX: number, x: number, dragging: boolean, mode: 'tab' | 'group',
   *   units: Unit[], from: number, gap: number, startScroll: number, slot: number, dx: number, raf: number,
   *   cand: Unit | null, merging: boolean, dwell: number }} */
  let d = null;
  let swallowClick = false;
  /** @type {number | undefined} */
  let settleTimer;

  /** @param {Element} el */
  const id = (el) => /** @type {HTMLElement} */ (el).dataset.id || /** @type {HTMLElement} */ (el).dataset.group || '';

  /** The strip as units, in order, for dragging in `mode`. @param {'tab' | 'group'} mode */
  function unitsFor(mode) {
    const base = strip.getBoundingClientRect().left - strip.scrollLeft;
    /** @param {HTMLElement} el @param {Omit<Unit, 'el' | 'left' | 'width' | 'mark'> & { mark?: HTMLElement }} u */
    const unit = (el, u) => {
      const r = el.getBoundingClientRect();
      return /** @type {Unit} */ ({ el, mark: u.mark || el, left: r.left - base, width: r.width, ...u });
    };
    /** @type {Unit[]} */
    const out = [];
    for (const node of /** @type {HTMLElement[]} */ ([...strip.children])) {
      if (node.classList.contains('tab')) out.push(unit(node, { kind: 'tab', id: id(node), group: null, count: 1 }));
      else if (node.classList.contains('grp')) {
        const gid = node.dataset.group || '';
        const gtab = /** @type {HTMLElement} */ (node.firstElementChild);
        const ms = /** @type {HTMLElement[]} */ ([...node.querySelectorAll('.mem-in > .tab')]);
        if (mode === 'group' || !node.classList.contains('open')) {
          out.push(unit(node, { kind: mode === 'group' ? 'grp' : 'gtab', mark: gtab, id: gid, group: gid, count: ms.length }));
        } else {
          out.push(unit(gtab, { kind: 'gtab', id: gid, group: gid, count: 0 }));
          for (const m of ms) out.push(unit(m, { kind: 'tab', id: id(m), group: gid, count: 1 }));
        }
      }
    }
    return out;
  }

  strip.addEventListener('pointerdown', (e) => {
    if (d || e.button !== 0 || !(e.target instanceof Element)) return;
    if (e.target.closest('input')) return;
    const gtab = e.target.closest('.gtab');
    const tab = gtab || e.target.closest('.tab');
    if (!(tab instanceof HTMLElement) || tab.classList.contains('renaming')) return;
    const el = gtab ? /** @type {HTMLElement} */ (gtab.parentElement) : tab;
    if (strip.querySelectorAll('.tab').length + strip.querySelectorAll('.grp').length < 2) return;
    d = { el, pointerId: e.pointerId, startX: e.clientX, x: e.clientX, dragging: false, mode: gtab ? 'group' : 'tab',
      units: [], from: 0, gap: 0, startScroll: 0, slot: 0, dx: 0, raf: 0, cand: null, merging: false, dwell: 0 };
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
    d.units = unitsFor(d.mode);
    const el = d.el;
    d.from = d.units.findIndex((u) => u.el === el);
    if (d.from < 0) { strip.classList.remove('reordering'); d = null; return; }
    d.gap = parseFloat(getComputedStyle(strip).columnGap) || 0;
    d.startScroll = strip.scrollLeft;
    d.slot = d.from;
    el.classList.add('dragging');
    try { el.setPointerCapture(d.pointerId); } catch { /* pointer already gone: lostpointercapture won't come, the next pointerup ends it */ }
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

  /**
   * Whether the dragged one is past unit `i` (so `i` stands before it). A tab: its centre 3/4 of
   * the way across `i` from the side it came from, which leaves `i`'s middle free for holding over
   * to group. A whole group (much wider than a tab): its leading edge past `i`'s centre.
   * @param {number} i @param {number} centre
   */
  function passed(i, centre) {
    if (!d) return false;
    const x = d.units[i];
    if (d.mode === 'group') {
      const half = d.units[d.from].width / 2;
      return (i < d.from ? centre - half : centre + half) > x.left + x.width / 2;
    }
    return centre > x.left + x.width * (i < d.from ? 0.25 : 0.75);
  }

  /** How far unit `i` is slid aside for the current slot. @param {number} i */
  function shiftOf(i) {
    if (!d || i === d.from) return 0;
    const { from, slot } = d;
    const step = d.units[from].width + d.gap;
    return from < slot && i > from && i <= slot ? -step : slot < from && i >= slot && i < from ? step : 0;
  }

  /** The dragged unit's group, if it's a member. */
  const ownGroup = () => (d && d.mode === 'tab' ? d.units[d.from].group : null);
  /** @param {string} gid */
  const isOpen = (gid) => !!strip.querySelector(`.grp.open[data-group="${CSS.escape(gid)}"]`);

  /** The units other than the dragged one, in order. */
  const others = () => (d ? d.units.filter((_, i) => i !== d?.from) : []);

  /** Natural right edge of a group's frame (its last unit's right). @param {string} gid */
  function groupRight(gid) {
    if (!d) return 0;
    const us = d.units.filter((u) => u.group === gid);
    return Math.max(...us.map((u) => u.left + u.width));
  }

  /** The group the dragged tab would land in at the current slot (null = none). @param {number} centre */
  function landing(centre) {
    if (!d || d.mode !== 'tab') return null;
    const os = others();
    const before = os[d.slot - 1];
    const after = os[d.slot];
    // between a group tab / member and a member of an open group: inside it
    if (before && after && after.kind === 'tab' && after.group && before.group === after.group && isOpen(after.group)) return after.group;
    // just past the end of its own (open) group: stays in while still over the frame
    const own = ownGroup();
    if (own && before && before.group === own && after?.group !== own && centre <= groupRight(own) + 3) return own;
    return null;
  }

  /** Follow the pointer, slide the units between the old and new place aside, and watch for a merge. */
  function update() {
    if (!d) return;
    const { units, from } = d;
    const last = units.length - 1;
    const u = units[from];
    const w = u.width;
    const raw = d.x - d.startX + (strip.scrollLeft - d.startScroll);
    // A tab may overhang the strip's ends by half its width: enough to pass the first / last unit
    // (passed() wants 3/4 of it) and to get out of a group's frame at the end of the strip.
    const over = d.mode === 'group' ? 1 : w / 2 + 6;
    const dx = Math.max(units[0].left - u.left - over, Math.min(units[last].left + units[last].width - w - u.left + over, raw));
    d.dx = dx;
    d.el.style.setProperty('--dx', `${dx}px`);
    const centre = u.left + dx + w / 2;

    let slot = 0;
    units.forEach((x, i) => { if (i !== from && passed(i, centre)) slot++; });
    if (slot !== d.slot) {
      on.slot(slot > d.slot ? 1 : -1);
      d.slot = slot;
      units.forEach((x, i) => {
        if (i === from) return;
        const shift = shiftOf(i);
        x.el.style.transform = shift ? `translateX(${shift}px)` : '';
      });
    }

    // Over the middle of another tab / group tab (where it stands now): hold still there to group with it.
    // Reordering goes on underneath: a unit only slides aside once it's 3/4 passed, so its middle stays put.
    if (d.mode === 'tab') {
      const own = ownGroup();
      const cand = units.find((x, i) => {
        if (i === from || (own && x.group === own)) return false;
        const left = x.left + shiftOf(i);
        return centre >= left + x.width * 0.25 && centre <= left + x.width * 0.75;
      }) || null;
      if (cand !== d.cand) {
        clearTimeout(d.dwell);
        d.cand?.mark.classList.remove('merge-target');
        d.cand = cand;
        d.merging = false;
        if (cand) {
          d.dwell = window.setTimeout(() => {
            if (!d || d.cand !== cand) return;
            d.merging = true;
            cand.mark.classList.add('merge-target');
            on.ready();
          }, DWELL);
        }
      }
    }
    frames(centre);
  }

  /** Open groups' frames hug their tabs as they slide: `--fl` / `--fr` move the frame's left / right edge in. @param {number} centre */
  function frames(centre) {
    if (!d || d.mode !== 'tab') return;
    const { units, from } = d;
    const land = landing(centre);
    const os = others();
    for (const grp of /** @type {HTMLElement[]} */ ([...strip.querySelectorAll('.grp.open')])) {
      const gid = grp.dataset.group || '';
      const idx = units.map((x, i) => (x.group === gid ? i : -1)).filter((i) => i >= 0);
      if (idx.length === 0) continue;
      const natL = units[idx[0]].left;
      const natR = Math.max(...idx.map((i) => units[i].left + units[i].width));
      const rest = idx.filter((i) => i !== from);
      let L = Math.min(...rest.map((i) => units[i].left + shiftOf(i)));
      let R = Math.max(...rest.map((i) => units[i].left + shiftOf(i) + units[i].width));
      if (land === gid) { // it lands in this group: the frame keeps room for it
        const prev = os[d.slot - 1];
        const at = prev ? prev.left + shiftOf(units.indexOf(prev)) + prev.width + d.gap : L;
        L = Math.min(L, at);
        R = Math.max(R, at + units[from].width);
      }
      grp.style.setProperty('--fl', `${Math.round(L - natL)}px`);
      grp.style.setProperty('--fr', `${Math.round(natR - R)}px`);
      grp.classList.toggle('losing', idx.includes(from) && land !== gid);
    }
  }

  /** @param {boolean} commit drop at the new place (false: everything slides back) */
  function finish(commit) {
    if (!d) return;
    const { el, units, from, slot, pointerId, mode, cand, merging } = d;
    const centre = units[from].left + d.dx + units[from].width / 2;
    const land = landing(centre);
    cancelAnimationFrame(d.raf);
    clearTimeout(d.dwell);
    removeEventListener('keydown', onKey, true);
    cand?.mark.classList.remove('merge-target');
    d = null;
    swallowClick = true;
    setTimeout(() => { swallowClick = false; });
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);

    const u = units[from];
    const toIndex = units.filter((_, i) => i !== from).slice(0, slot).reduce((n, x) => n + x.count, 0);
    const moved = slot !== from || (mode === 'tab' && land !== u.group);
    const before = el.getBoundingClientRect();

    // The others already stand where the new order puts them: drop their shifts with no
    // transition, change the order, then let the dragged one settle from where it was let go.
    strip.classList.add('settling');
    el.classList.remove('dragging');
    el.style.removeProperty('--dx');
    for (const x of units) x.el.style.transform = '';
    for (const grp of /** @type {HTMLElement[]} */ ([...strip.querySelectorAll('.grp')])) {
      grp.style.removeProperty('--fl');
      grp.style.removeProperty('--fr');
      grp.classList.remove('losing');
    }
    if (commit && merging && cand) on.merge(u.id, cand.id);
    else if (commit && moved) {
      if (mode === 'group') on.dropGroup(u.id, toIndex);
      else on.dropTab(u.id, toIndex, land);
      if (el.isConnected) {
        const after = el.getBoundingClientRect();
        el.style.transform = `translateX(${before.left - after.left}px)`;
        void el.offsetWidth;
      }
    }
    strip.classList.remove('settling');
    el.style.transform = '';
    // Keep rest widths until the slide/settle is over, then hover can widen tabs again.
    settleTimer = setTimeout(() => strip.classList.remove('reordering'), 220);
  }
}
