import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { COLS, PIECES, PIECE_COUNT, ROWS, SPAWN_GAP, fallingPiece, landedCount, tileWell } from '../src/blocks.js';

const key = (/** @type {number[]} */ c) => `${c[0]},${c[1]}`;

describe('focus well blocks', () => {
  it('tiles every cell of the well exactly once with four-cell pieces', () => {
    assert.equal(PIECE_COUNT, (COLS * ROWS) / 4);
    const seen = new Set();
    for (const p of PIECES) {
      assert.equal(p.cells.length, 4);
      for (const c of p.cells) {
        assert.ok(c[0] >= 0 && c[0] < ROWS && c[1] >= 0 && c[1] < COLS, `${key(c)} is inside`);
        assert.ok(!seen.has(key(c)), `${key(c)} is covered once`);
        seen.add(key(c));
      }
    }
    assert.equal(seen.size, COLS * ROWS);
  });

  it('makes every piece one connected shape', () => {
    for (const p of PIECES) {
      const cells = new Set(p.cells.map(key));
      const reached = new Set([key(p.cells[0])]);
      const todo = [p.cells[0]];
      while (todo.length) {
        const [r, c] = /** @type {number[]} */ (todo.pop());
        for (const n of [[r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]]) {
          if (cells.has(key(n)) && !reached.has(key(n))) { reached.add(key(n)); todo.push(n); }
        }
      }
      assert.equal(reached.size, 4, `${p.kind} at ${p.cells.map(key)} is connected`);
    }
  });

  it('drops each piece straight down onto the floor or earlier pieces', () => {
    const filled = new Set();
    for (const p of PIECES) {
      const own = new Set(p.cells.map(key));
      for (const [r, c] of p.cells) {
        assert.ok(r === ROWS - 1 || filled.has(key([r + 1, c])) || own.has(key([r + 1, c])), `${key([r, c])} rests on something`);
        for (let above = r - 1; above >= 0; above--) assert.ok(!filled.has(key([above, c])), `nothing earlier above ${key([r, c])}`);
      }
      for (const k of own) filled.add(k);
    }
  });

  it('lands floor(N × fraction) pieces, the last exactly at the end', () => {
    assert.equal(landedCount(0), 0);
    assert.equal(landedCount(1), PIECE_COUNT);
    assert.equal(landedCount(-1), 0);
    assert.equal(landedCount(2), PIECE_COUNT);
    assert.equal(landedCount(0.9999), PIECE_COUNT - 1);
    let prev = 0;
    for (let i = 0; i <= 1000; i++) {
      const n = landedCount(i / 1000);
      assert.equal(n, Math.floor(PIECE_COUNT * (i / 1000) + 1e-9));
      assert.ok(n >= prev);
      prev = n;
    }
  });

  it('starts each piece above the walls and steps it down to its spot without hitting anything', () => {
    for (let k = 0; k < PIECE_COUNT; k++) {
      const landed = new Set(PIECES.slice(0, k).flatMap((p) => p.cells.map(key)));
      const first = fallingPiece(k / PIECE_COUNT + 1e-12);
      assert.ok(first);
      assert.equal(first.index, k);
      assert.equal(Math.max(...first.cells.map((c) => c[0])), -SPAWN_GAP - 1, 'its bottom row sits SPAWN_GAP rows above the walls');
      let prevLift = Infinity;
      for (let s = 0; s < 50; s++) {
        const f = (k + s / 50) / PIECE_COUNT;
        const now = fallingPiece(f);
        assert.ok(now && now.index === k);
        const lift = PIECES[k].cells[0][0] - now.cells[0][0];
        assert.ok(lift >= 1 && lift <= prevLift, 'only moves down, stays above its spot until it lands');
        prevLift = lift;
        now.cells.forEach(([r, c], i) => {
          assert.equal(c, PIECES[k].cells[i][1], 'falls straight down');
          if (r >= 0) assert.ok(!landed.has(key([r, c])), 'never overlaps a landed piece');
        });
      }
      assert.equal(prevLift, 1, 'one row above its spot just before landing');
    }
    assert.equal(fallingPiece(1), null);
  });

  it('is the same layout every time', () => {
    assert.deepEqual(tileWell(COLS, ROWS, 11), PIECES);
  });
});
