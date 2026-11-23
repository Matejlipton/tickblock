// 18-week history grid (columns = weeks Mon–Sun) plus the 7-day average.
import { activeTracker, addDays, averageLastDays, countOf, dayKey, dayLabel, goalOf, heatLevel, heatmapStart } from '../model.js';
import { store } from '../store.js';
import { el } from './dom.js';

export const WEEKS = 18;

export function renderHeatmap() {
  const { today } = store;
  const t = activeTracker(store.state);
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
    const n = countOf(t, k);
    c.className = `cell l${heatLevel(n, goalOf(t, k))}${k === today ? ' today' : ''}${k > today ? ' future' : ''}`;
    /** @type {HTMLElement} */ (c).dataset.key = k;
    /** @type {HTMLElement} */ (c).title = `${dayLabel(d)} — ${n} ${t.unit}`;
  });

  el.avg.textContent = `7-DAY AVG ${averageLastDays(t, today, 7).toFixed(1)}`;
}
