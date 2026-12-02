import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BIG, SMALL, THIN, canDraw, fitPixel, layout } from '../src/pixelfont.js';

const DIGITS = '0123456789'.split('');

describe('pixel fonts', () => {
  for (const [name, font, w, h] of /** @type {const} */ ([['BIG', BIG, 7, 13], ['SMALL', SMALL, 3, 5], ['THIN', THIN, 5, 7]])) {
    it(`${name} has every digit at ${w}×${h}, only 0/1, all different`, () => {
      const seen = new Set();
      for (const d of DIGITS) {
        const g = font[d];
        assert.ok(g, `missing ${d}`);
        assert.equal(g.length, h, `${name} ${d} rows`);
        for (const row of g) assert.match(row, new RegExp(`^[01]{${w}}$`), `${name} ${d} row "${row}"`);
        assert.ok(g.join('').includes('1'), `${name} ${d} is blank`);
        seen.add(g.join('|'));
      }
      assert.equal(seen.size, DIGITS.length);
    });
  }

  it('THIN has a colon and fits a long run in the mini timer', () => {
    assert.equal(THIN[':'].length, 7);
    assert.equal(layout('105:00', THIN).cols, 5 * 5 + 1 + 5);
    assert.ok(layout('105:00', THIN).cols * (8 / 3) <= 122); // the room beside the ring
  });

  it('BIG is 13 pixels tall: 13 × 6 px = the count row 78 px band', () => {
    assert.equal(BIG[0].length * 6, 78);
  });

  it('SMALL has the letters the focus well needs, at 5 rows', () => {
    for (const ch of ['h', 'm', 's', '/', ' ']) assert.equal(SMALL[ch].length, 5, ch);
    assert.equal(layout('1h 40m', SMALL).cols, 3 + 1 + 3 + 1 + 1 + 1 + 3 + 1 + 3 + 1 + 3);
  });

  it('SMALL has A–Z, + and the ▶ chevron for button labels', () => {
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ+>') {
      assert.equal(SMALL[ch].length, 5, ch);
      assert.ok(SMALL[ch].every((r) => /^[01]{3}$/.test(r)), ch);
    }
  });

  it('canDraw says whether a label can be spelled in pixels, else it stays text', () => {
    assert.ok(canDraw('+1 SESSIONS', SMALL));
    assert.ok(canDraw('+25 PAGES', SMALL));
    assert.ok(!canDraw('+1 CAFÉ', SMALL));
    assert.ok(!canDraw('+0.5 KM', SMALL));
    assert.ok(!canDraw('+1 constructor', SMALL)); // only own glyphs, not object properties
    assert.ok(canDraw('', SMALL));
  });

  it('SMALL spells START for the focus start button, narrower than the time under it', () => {
    const word = layout('START', SMALL);
    assert.equal(word.cols, 5 * 3 + 4);
    assert.equal(word.rows, 5);
    assert.ok(word.cols < layout('25:00', SMALL).cols + 8); // fits the ‹ 25:00 › row's width
  });

  it('lays glyphs out with one blank column between them', () => {
    const one = layout('8', BIG);
    assert.equal(one.cols, 7);
    assert.equal(one.rows, 13);
    assert.equal(one.cells.length, 7 * 13); // every pixel: lit or faint
    assert.equal(layout('12', BIG).cols, 15);
    assert.equal(layout('1234', BIG).cols, 31);
    const clock = layout('25:00', SMALL);
    assert.equal(clock.cols, 3 + 1 + 3 + 1 + 1 + 1 + 3 + 1 + 3);
    // a colon has lit pixels only
    assert.ok(clock.cells.filter((c) => c.c === 8).every((c) => c.on));
    assert.deepEqual(layout('', BIG), { cells: [], cols: 0, rows: 0 });
    assert.equal(layout('x1', BIG).cols, 7); // unknown characters are skipped
  });

  it('marks lit and unlit pixels from the glyph', () => {
    const { cells } = layout('1', BIG);
    const lit = cells.filter((c) => c.on).length;
    assert.equal(lit, BIG[1].join('').split('').filter((b) => b === '1').length);
    assert.ok(cells.some((c) => !c.on));
  });

  it('picks the biggest pixel size that fits, never below the minimum', () => {
    assert.equal(fitPixel(15, 100), 6);
    assert.equal(fitPixel(15, 90), 6);
    assert.equal(fitPixel(15, 89), 5);
    assert.equal(fitPixel(31, 130), 4);
    assert.equal(fitPixel(31, 10), 3);
    assert.equal(fitPixel(0, 0), 6);
  });
  it('fitPixel steps down by `step` (⅔ px = whole screen pixels at 150%)', () => {
    const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
    near(fitPixel(15, 80, 16 / 3, 8 / 3, 2 / 3), 16 / 3);
    near(fitPixel(15, 79, 16 / 3, 8 / 3, 2 / 3), 14 / 3);
    near(fitPixel(15, 70, 16 / 3, 8 / 3, 2 / 3), 14 / 3);
    near(fitPixel(15, 60, 16 / 3, 8 / 3, 2 / 3), 4);
    near(fitPixel(15, 1, 16 / 3, 8 / 3, 2 / 3), 8 / 3);
  });
});
