// Entry point: wire buttons and shortcuts, handle midnight, load history.
import * as act from './actions.js';
import { setSoundSource, toast } from './fx/juice.js';
import { bestExcept, countOf, dayKey, goalMet } from './model.js';
import { celebrateOnce, loadState, onStoreError, store } from './store.js';
import { $, el } from './ui/dom.js';
import { closePopover, openPopover } from './ui/popover.js';
import { render } from './ui/render.js';
import { closeMenu, isMenuOpen } from './ui/menu.js';
import { bandMini, focusRoot } from './ui/focus.js';
import { gameRoot } from './ui/game.js';
import { tabAddButton, tabStrip } from './ui/tabs.js';
import { enableTabDrag } from './ui/tabdrag.js';

setSoundSource(() => store.state.settings.sound);
onStoreError((msg) => toast(msg, 'amber'));

/* ---------- buttons ---------- */
el.add.addEventListener('click', (e) => (e.shiftKey ? act.addOneManual() : act.addOne())); // Shift+click: log a +1 by hand
el.undo.addEventListener('click', act.undoOne);
$('goalMinus').addEventListener('click', () => act.changeGoal(-1));
$('goalPlus').addEventListener('click', () => act.changeGoal(+1));
el.soundBtn.addEventListener('click', act.toggleSound);
el.pin.addEventListener('click', act.togglePin);
el.fold.addEventListener('click', act.toggleStatsFold);
$('closeActBtn').addEventListener('click', act.cycleCloseAction);
$('minBtn').addEventListener('click', act.minimizeWindow);
$('closeBtn').addEventListener('click', act.closeWindow);
$('exportBtn').addEventListener('click', act.exportHistory);
$('importBtn').addEventListener('click', act.importHistory);
$('folderBtn').addEventListener('click', act.openDataFolder);
$('popMinus').addEventListener('click', () => act.editOpenDay(-1));
$('popPlus').addEventListener('click', () => act.editOpenDay(+1));
el.edit.addEventListener('click', () => act.openTrackerEditor());

// A mouse click shouldn't leave a button focused, so Space/Enter keep meaning "+1".
// Keyboard-activated clicks (detail 0) keep focus for people navigating with Tab.
document.addEventListener('click', (e) => {
  const button = e.target instanceof Element ? e.target.closest('button') : null;
  if (button && e.detail > 0) button.blur();
});

/* ---------- focus: ▶ on the card, and the well's controls ---------- */
// ‹ › change the time on press, and keep going while held.
let holdTimer = 0;
const stopHold = () => { clearTimeout(holdTimer); holdTimer = 0; };
for (const root of [focusRoot, gameRoot]) {
  root.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-act]') : null;
    const what = b instanceof HTMLElement ? b.dataset.act : '';
    if (what === 'primary') act.focusPrimary();
    else if (what === 'stop') act.askStopFocus();
    else if (what === 'mini') act.toggleMini();
    else if ((what === 'less' || what === 'more') && e.detail === 0) act.adjustFocus(what === 'more' ? 1 : -1); // keyboard
    // The icon inside may have just been swapped, so the document-level blur below can't find this button.
    if (b instanceof HTMLElement && e.detail > 0) b.blur();
  });
  root.addEventListener('pointerdown', (e) => {
    const b = e.target instanceof Element ? e.target.closest('.ft-arrow') : null;
    if (!(b instanceof HTMLElement)) return;
    const dir = b.dataset.act === 'more' ? 1 : -1;
    if (!act.adjustFocus(dir)) return;
    const repeat = (/** @type {number} */ delay) => { holdTimer = window.setTimeout(() => { if (act.adjustFocus(dir)) repeat(90); }, delay); };
    repeat(420);
  });
  root.addEventListener('pointerleave', stopHold);
}
// The mini button in the card's header sits outside both roots.
bandMini.addEventListener('click', act.toggleMini);
addEventListener('pointerup', stopHold);
addEventListener('pointercancel', stopHold);

// The focus tick (time, well, tab) runs only while the page is visible. Minimized, the
// Rust side hides the page and keeps time itself (its `focus-finished` still ticks once);
// coming back draws the current state straight away.
let tickTimer = 0;
function tickWhileVisible() {
  clearInterval(tickTimer);
  tickTimer = 0;
  if (document.hidden) return;
  act.tickFocus();
  tickTimer = window.setInterval(act.tickFocus, 250);
}
document.addEventListener('visibilitychange', tickWhileVisible);
tickWhileVisible();

/* ---------- tab strip ---------- */
tabStrip.addEventListener('click', (e) => {
  if (!(e.target instanceof Element)) return;
  if (e.target.closest('.tab-add') === tabAddButton) { act.newTracker(); return; }
  const gtab = e.target.closest('.gtab');
  // the 2nd click of a double-click (rename) doesn't fold the group straight back
  if (gtab instanceof HTMLElement) { if (e.detail < 2 && gtab.dataset.group) act.toggleGroup(gtab.dataset.group); return; }
  const tab = e.target.closest('.tab');
  if (tab instanceof HTMLElement && tab.dataset.id) act.switchTracker(tab.dataset.id);
});
tabStrip.addEventListener('dblclick', (e) => {
  const gtab = e.target instanceof Element ? e.target.closest('.gtab') : null;
  if (gtab instanceof HTMLElement && gtab.dataset.group) { act.startGroupRename(gtab.dataset.group); return; }
  const tab = e.target instanceof Element ? e.target.closest('.tab') : null;
  if (tab instanceof HTMLElement && tab.dataset.id) act.startRename(tab.dataset.id);
});
// Drag a tab sideways to move it (registered after the click handler, but it swallows the click that ends a drag in the capture phase).
enableTabDrag(tabStrip, act.tabDrag);
// Right-click a tab: open the editor for that tracker. A group tab: its RENAME / UNGROUP menu.
tabStrip.addEventListener('contextmenu', (e) => {
  const gtab = e.target instanceof Element ? e.target.closest('.gtab') : null;
  if (gtab instanceof HTMLElement && gtab.dataset.group) { e.preventDefault(); act.openGroupMenuFor(gtab.dataset.group); return; }
  const tab = e.target instanceof Element ? e.target.closest('.tab') : null;
  if (!(tab instanceof HTMLElement) || !tab.dataset.id) return;
  e.preventDefault();
  act.switchTracker(tab.dataset.id);
  act.openTrackerEditor();
});
// A mouse wheel scrolls an overflowing strip sideways.
tabStrip.addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { tabStrip.scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });

/* ---------- heatmap popover ---------- */
el.heat.addEventListener('click', (e) => {
  const cell = e.target instanceof Element ? e.target.closest('.cell') : null;
  if (cell instanceof HTMLElement && !cell.classList.contains('future')) {
    e.stopPropagation();
    openPopover(cell);
  }
});
document.addEventListener('click', (e) => {
  if (e.target instanceof Node && !el.pop.contains(e.target)) closePopover();
});

/* ---------- keyboard ---------- */
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (isMenuOpen()) closeMenu();
    else if (act.isCloseAskOpen()) act.cancelCloseAsk();
    else if (act.isEndOpen()) act.cancelEnd();
    else if (act.isAmountOpen()) act.closeAmount();
    else if (act.isLogOpen()) act.closeLog();
    else if (act.isEditorOpen()) act.closeEditor();
    else closePopover();
    return;
  }
  const t = e.target;
  const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || (t instanceof HTMLElement && t.isContentEditable);
  if (typing) return;
  // X BUTTON box open: its own keys only.
  if (act.isCloseAskOpen()) {
    if (!act.closeAskKey(e) && !(t instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' '))) e.preventDefault();
    return;
  }
  // SAVE / DISCARD open: its own keys, plus switching tabs (which hides it); nothing else.
  if (act.isEndOpen()) {
    if (act.endKey(e)) return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey && key === 'tab') { e.preventDefault(); act.cycleTracker(e.shiftKey ? -1 : 1); }
    else if (e.ctrlKey && !e.repeat && /^digit[1-9]$/.test(e.code.toLowerCase())) { e.preventDefault(); act.switchToIndex(Number(e.code.slice(-1)) - 1); }
    else if (!(t instanceof HTMLButtonElement && (e.key === 'Enter' || e.key === ' '))) e.preventDefault();
    return;
  }
  // A button focused with Tab: let Enter/Space press that button.
  if ((e.key === 'Enter' || e.key === ' ') && t instanceof HTMLButtonElement) return;
  if (e.altKey || e.metaKey) return;

  const key = e.key.toLowerCase();
  const editing = act.isEditorOpen();
  if (!e.ctrlKey && !editing && (key === 'arrowleft' || key === 'arrowright')) { // hold to repeat
    if (act.adjustFocus(key === 'arrowright' ? 1 : -1)) e.preventDefault();
    return;
  }
  if (e.ctrlKey) {
    // Switching tabs works while editing (the editor follows); counting shortcuts don't.
    if (key === 'tab') { e.preventDefault(); act.cycleTracker(e.shiftKey ? -1 : 1); return; } // repeat allowed: hold to flip
    if (e.repeat) return;
    if (/^digit[1-9]$/.test(e.code.toLowerCase())) { e.preventDefault(); act.switchToIndex(Number(e.code.slice(-1)) - 1); }
    else if (key === 't') { e.preventDefault(); act.newTracker(); }
    else if (key === 'e') { e.preventDefault(); if (editing) act.closeEditor(); else act.openTrackerEditor(); }
    else if (key === 'z' && !e.shiftKey && !editing) { e.preventDefault(); closePopover(); act.undoOne(); }
    return;
  }
  if (e.repeat || editing) return;
  if (key === ' ' || key === 'enter' || key === '+' || key === '=') {
    e.preventDefault(); closePopover(); act.addOne();
  } else if (key === 'backspace' || key === '-') {
    e.preventDefault(); closePopover(); act.undoOne();
  } else if (key === 'f') {
    e.preventDefault(); closePopover(); act.focusPrimary();
  } else if (key === 'm') {
    e.preventDefault(); act.toggleMini();
  }
});

/* ---------- new day at midnight (or after the PC wakes up) ---------- */
function checkDay() {
  const k = dayKey(new Date());
  if (k === store.today) return;
  store.today = k;
  closePopover();
  render();
}
setInterval(checkDay, 20_000);
addEventListener('focus', checkDay);

/* ---------- boot ---------- */
(async function boot() {
  try {
    const { notes } = await loadState();
    const { state, today } = store;
    if (state.settings.pinned) act.applyPin(true);
    // Don't re-celebrate what already happened earlier today.
    for (const t of state.trackers) {
      if (t.goal !== null && goalMet(t, today)) celebrateOnce('goal', t.id, today);
      const prevBest = bestExcept(t, today);
      if (prevBest > 0 && countOf(t, today) > prevBest) celebrateOnce('best', t.id, today);
    }
    render();
    act.fitWindow();
    // Keep the window's bottom edge on the footer when the content's height changes (fonts, a fold ending…).
    const main = document.querySelector('main');
    const refit = new ResizeObserver(() => act.fitWindow());
    refit.observe(main);
    refit.observe(tabStrip, { box: 'border-box' }); // the strip gets a little taller once there's a group
    main.addEventListener('transitionend', (e) => { if (e.propertyName === 'height') act.fitWindow(); });
    for (const note of notes) toast(note, 'amber');
    act.finishFocusOnBoot();
    act.listenForTimer();
    act.listenForTray();
    act.listenForMini();
  } catch (e) {
    render();
    act.fitWindow();
    toast(`COULDN'T LOAD HISTORY: ${e}`, 'amber');
  }
})();
