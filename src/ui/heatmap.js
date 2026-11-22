// 18-week history grid (columns = weeks Mon–Sun) plus the 7-day average.
import { addDays, averageLastDays, countOf, dayKey, dayLabel, goalOf, heatLevel, heatmapStart } from '../model.js';
import { store } from '../store.js';
import { el } from './dom.js';

export const WEEKS = 18;

export function renderHeatmap() {
  const { state, today } = store;
  const start = heatmapStart(today, WEEKS);

  el.heat.style.gridTemplateColumns = `repeat(${WEEKS}, 1fr)`;
  if (el.heat.children.length !== WEEKS * 7) {
    el.heat.replaceChildren(...Array.from({ length: WEEKS * 7 }, () => {
      const c = document.createElement('i');
      c.className = 'cell';
      return c;
    }));
  }
  [...el.heat.children].forEach((c, i) => {
    const d = addDays(start, i);
    const k = dayKey(d);
    const n = countOf(state, k);
    const lvl = heatLevel(n, goalOf(state, k));
    c.className = `cell l${lvl}${k === today ? ' today' : ''}${k > today ? ' future' : ''}`;
    /** @type {HTMLElement} */ (c).dataset.key = k;
    /** @type {HTMLElement} */ (c).title = `${dayLabel(d)} — ${n} ${n === 1 ? 'task' : 'tasks'}`;
  });

  el.avg.textContent = `7-DAY AVG ${averageLastDays(state, today, 7).toFixed(1)}`;
}
