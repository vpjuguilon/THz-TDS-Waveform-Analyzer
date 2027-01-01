import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDbYDomain, niceTicks, paddedRange } from '../src/lib/axis.js';

test('a flat curve gets a sensible axis instead of one scaled to rounding errors', () => {
  const flat = Array.from({ length: 200 }, (_, i) => -3.098 * (1 + (i % 3) * 2e-16)); // e.g. one trace divided by a copy of itself
  const [lo, hi] = computeDbYDomain(flat);
  assert.ok(Math.abs(lo + 4.098) < 1e-9 && Math.abs(hi + 2.098) < 1e-9);
  assert.deepEqual(paddedRange([[1, 1 + 2e-16, 1 - 2e-16]]).map((v) => Number(v.toFixed(6))), [0.9, 1.1]);
  assert.deepEqual(paddedRange([[0, 0, 0]]), [-1, 1]);
});

test('ordinary curves keep a margin of 10% (dB) or 8% (linear)', () => {
  assert.deepEqual(computeDbYDomain([-20, -10, 0]), [-22, 2]);
  assert.deepEqual(paddedRange([[-1, 1]]), [-1.16, 1.16]);
  assert.ok(paddedRange([[1e-9, 2e-9]])[1] < 2.1e-9); // small signals are not flat
});

test('ticks fall on round numbers inside the range', () => {
  assert.deepEqual(niceTicks(0, 6), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(niceTicks(-0.13, 0.47), [-0.1, 0, 0.1, 0.2, 0.3, 0.4]);
});
