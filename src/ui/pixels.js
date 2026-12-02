// Draws pixel-font text (src/pixelfont.js) into an <svg> as square pixels:
// lit pixels get class "on", unlit pixels inside a digit "off" (shown faintly).
// Used by the big count (ui/card.js), the focus start button (ui/focus.js) and the
// focus well (ui/game.js). Also the small pixel icons for the focus buttons.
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

/** @type {WeakMap<Element, string>} what each word box shows now */
const words = new WeakMap();

/**
 * A button label in pixel letters, one svg per character (class "px-word" on `box`), so
 * CSS can make each letter hop in turn (the letter wave; `--i` = its place). The box's
 * flex gap is one blank pixel column. Cheap to call again with the same text.
 * @param {HTMLElement} box @param {string} text
 * @param {import('../pixelfont.js').Font} font @param {number} px screen px per pixel
 */
export function drawWord(box, text, font, px) {
  const key = `${text}@${px}`;
  if (words.get(box) === key) return;
  words.set(box, key);
  box.classList.add('px-word');
  box.style.gap = `${px}px`;
  box.style.setProperty('--px', `${px}px`);
  box.replaceChildren(...[...text].map((ch, i) => {
    const s = pixelSvg('px-letter');
    drawPixels(s, ch, font, px);
    s.style.setProperty('--i', String(i));
    return s;
  }));
}

/** Forget what `box` shows (after its content was replaced by plain text). @param {HTMLElement} box */
export function clearWord(box) {
  words.delete(box);
  box.classList.remove('px-word');
}

/** 5×5 pixel icons for the focus buttons. */
export const ICONS = {
  play: ['01000', '01100', '01110', '01100', '01000'],
  pause: ['11011', '11011', '11011', '11011', '11011'],
  stop: ['11111', '11111', '11111', '11111', '11111'],
  check: ['00000', '00001', '00010', '10100', '01000'],
  close: ['10001', '01010', '00100', '01010', '10001'],
};

/** An icon from ICONS as an svg (lit pixels get class "on"). @param {string[]} rows */
export function pixelIcon(rows) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', `0 0 ${rows[0].length} ${rows.length}`);
  s.setAttribute('class', 'icon');
  s.setAttribute('shape-rendering', 'crispEdges');
  s.setAttribute('aria-hidden', 'true');
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch !== '1') return;
    const n = document.createElementNS(SVG, 'rect');
    n.setAttribute('x', String(c));
    n.setAttribute('y', String(r));
    n.setAttribute('width', '1');
    n.setAttribute('height', '1');
    n.setAttribute('class', 'on');
    s.append(n);
  }));
  return s;
}
