import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CENTER, COLS, DRAIN, GRAINS, GRID, NECK_ROW, PILE, fallRows, grainsMoved, sandCells } from '../src/sand.js';

describe('hourglass sand', () => {
  it('has a symmetric grid with equal chambers', () => {
    for (const row of GRID) {
      assert.equal(row.length, COLS);
      assert.equal(row, [...row].reverse().join(''), `row "${row}" is not mirrored`);
    }
    assert.equal(DRAIN.length, PILE.length);
    assert.equal(GRAINS, DRAIN.length);
    assert.equal(GRID[NECK_ROW][CENTER], '|');
  });

  it('is all on top at 0 and all at the bottom at 1', () => {
    const start = sandCells(0);
    assert.equal(start.top.size, GRAINS);
    assert.equal(start.bottom.size, 0);
    const end = sandCells(1);
    assert.equal(end.top.size, 0);
    assert.equal(end.bottom.size, GRAINS);
  });

  it('moves floor(N × fraction) grains and never loses one', () => {
    let prev = 0;
    for (let i = 0; i <= 1000; i++) {
      const f = i / 1000;
      const { moved, top, bottom } = sandCells(f);
      assert.equal(moved, Math.floor(GRAINS * f + 1e-9));
      assert.equal(top.size + bottom.size, GRAINS);
      assert.ok(moved >= prev, 'monotonic');
      prev = moved;
    }
    assert.equal(grainsMoved(-1), 0);
    assert.equal(grainsMoved(2), GRAINS);
    assert.equal(grainsMoved(0.999), GRAINS - 1, 'the last grain lands exactly at the end');
  });

  it('drains the top centre first and piles the bottom centre first', () => {
    assert.equal(DRAIN[0][1], CENTER);
    assert.equal(DRAIN.at(-1)?.[0], NECK_ROW - 1, 'the dot above the neck goes last');
    assert.equal(PILE[0][0], GRID.length - 2);
    assert.equal(PILE[0][1], CENTER);
    assert.equal(PILE.at(-1)?.[0], NECK_ROW + 1, 'the dot under the neck fills last');
  });

  it('never leaves a grain floating: each mound grain sits on one, and the top sinks level by level', () => {
    const floor = GRID.length - 2;
    for (let moved = 1; moved <= GRAINS; moved++) {
      const pile = new Set(PILE.slice(0, moved).map((c) => `${c[0]},${c[1]}`));
      for (const key of pile) {
        const [r, c] = key.split(',').map(Number);
        if (r < floor) assert.ok(pile.has(`${r + 1},${c}`), `grain ${key} floats at ${moved} moved`);
      }
    }
    for (let i = 1; i < DRAIN.length; i++) assert.ok(DRAIN[i][0] >= DRAIN[i - 1][0], 'top drains row by row');
  });

  it('a falling grain drops to the top of the mound', () => {
    const floor = GRID.length - 2;
    assert.equal(fallRows(0), floor - NECK_ROW);
    assert.equal(fallRows(1), floor - NECK_ROW - 1);
    assert.equal(fallRows(GRAINS), 0);
  });
});
