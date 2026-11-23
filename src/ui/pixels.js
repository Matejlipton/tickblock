// Draws pixel-font text (src/pixelfont.js) into an <svg> as square pixels:
// lit pixels get class "on", unlit pixels inside a digit "off" (shown faintly).
// Used by the big count (ui/card.js) and the focus timer (ui/focus.js).
import { layout } from '../pixelfont.js';

const SVG = 'http://www.w3.org/2000/svg';
/** @type {WeakMap<SVGSVGElement, string>} what each svg shows now, so redraws are free */
const drawn = new WeakMap();

/** An empty pixel svg. @param {string} cls */
export function pixelSvg(cls) {
  const s = /** @type {SVGSVGElement} */ (document.createElementNS(SVG, 'svg'));
  s.setAttribute('class', cls);
  s.setAttribute('shape-rendering', 'crispEdges');
  s.setAttribute('aria-hidden', 'true');
  return s;
}

/**
 * @param {SVGSVGElement} svg @param {string} text
 * @param {import('../pixelfont.js').Font} font @param {number} px screen px per pixel
 */
export function drawPixels(svg, text, font, px) {
  const key = `${text}@${px}`;
  if (drawn.get(svg) === key && svg.firstChild) return;
  drawn.set(svg, key);
  const { cells, cols, rows } = layout(text, font);
  svg.replaceChildren(...cells.map(({ r, c, on }) => {
    const n = document.createElementNS(SVG, 'rect');
    n.setAttribute('x', String(c));
    n.setAttribute('y', String(r));
    n.setAttribute('width', '1');
    n.setAttribute('height', '1');
    n.setAttribute('class', on ? 'on' : 'off');
    return n;
  }));
  const w = Math.max(1, cols);
  const h = Math.max(1, rows);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.style.width = `${w * px}px`;
  svg.style.height = `${h * px}px`;
}
