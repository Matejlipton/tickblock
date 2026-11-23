// Entry point: wire buttons and shortcuts, handle midnight, load history.
import * as act from './actions.js';
import { setSoundSource, toast } from './fx/juice.js';
import { bestExcept, countOf, dayKey, goalMet } from './model.js';
import { celebrateOnce, loadState, onStoreError, store } from './store.js';
import { $, el } from './ui/dom.js';
import { closePopover, openPopover } from './ui/popover.js';
import { render } from './ui/render.js';

setSoundSource(() => store.state.settings.sound);
onStoreError((msg) => toast(msg, 'amber'));

/* ---------- buttons ---------- */
el.add.addEventListener('click', act.addOne);
el.undo.addEventListener('click', act.undoOne);
$('goalMinus').addEventListener('click', () => act.changeGoal(-1));
$('goalPlus').addEventListener('click', () => act.changeGoal(+1));
el.soundBtn.addEventListener('click', act.toggleSound);
el.pin.addEventListener('click', act.togglePin);
$('minBtn').addEventListener('click', act.minimizeWindow);
$('closeBtn').addEventListener('click', act.closeWindow);
$('exportBtn').addEventListener('click', act.exportHistory);
$('importBtn').addEventListener('click', act.importHistory);
$('folderBtn').addEventListener('click', act.openDataFolder);
$('popMinus').addEventListener('click', () => act.editOpenDay(-1));
$('popPlus').addEventListener('click', () => act.editOpenDay(+1));

// A mouse click shouldn't leave a button focused, so Space/Enter keep meaning "+1".
// Keyboard-activated clicks (detail 0) keep focus for people navigating with Tab.
document.addEventListener('click', (e) => {
  const button = e.target instanceof Element ? e.target.closest('button') : null;
  if (button && e.detail > 0) button.blur();
});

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
  if (e.key === 'Escape') { closePopover(); return; }
  const t = e.target;
  const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || (t instanceof HTMLElement && t.isContentEditable);
  if (typing) return;
  // A button focused with Tab: let Enter/Space press that button.
  if ((e.key === 'Enter' || e.key === ' ') && t instanceof HTMLButtonElement) return;
  if (e.repeat || e.altKey || e.metaKey) return;

  const key = e.key.toLowerCase();
  if (e.ctrlKey) {
    if (key === 'z' && !e.shiftKey) { e.preventDefault(); closePopover(); act.undoOne(); }
    return;
  }
  if (key === ' ' || key === 'enter' || key === '+' || key === '=') {
    e.preventDefault(); closePopover(); act.addOne();
  } else if (key === 'backspace' || key === '-') {
    e.preventDefault(); closePopover(); act.undoOne();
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
    for (const note of notes) toast(note, 'amber');
  } catch (e) {
    render();
    toast(`COULDN'T LOAD HISTORY: ${e}`, 'amber');
  }
})();
