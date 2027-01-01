import test from 'node:test';
import assert from 'node:assert/strict';
import { combineWaveforms, interpolateSeries } from '../src/lib/traces.js';
import { makeTrace, pulse, timeGrid } from './signals.js';

test('add, subtract and flip on a shared time grid are exact', () => {
  const t = timeGrid(0, 0.05, 400);
  const a = makeTrace(t, (x) => pulse(x, 8));
  const b = makeTrace(t, (x) => 0.3 * pulse(x, 9));
  assert.deepEqual(combineWaveforms('add', a, b).amplitude, t.map((_, i) => a.amplitude[i] + b.amplitude[i]));
  assert.deepEqual(combineWaveforms('subtract', a, b).amplitude, t.map((_, i) => a.amplitude[i] - b.amplitude[i]));
  assert.deepEqual(combineWaveforms('flip', a).amplitude, a.amplitude.map((v) => -v));
});

test('traces on different grids are combined only where both exist, and the result says so', () => {
  const a = makeTrace(timeGrid(0, 0.05, 400), (x) => x);
  const b = makeTrace(timeGrid(5, 0.1, 100), (x) => 2 * x);
  const r = combineWaveforms('add', a, b);
  assert.ok(r.time[0] >= 5 && r.time[r.time.length - 1] <= 14.9 + 1e-9 && r.notes.length === 2);
  r.time.forEach((t, i) => assert.ok(Math.abs(r.amplitude[i] - 3 * t) < 1e-9));
});

test('interpolation leaves points outside the data blank instead of extrapolating', () => {
  assert.deepEqual(interpolateSeries([0, 1, 2], [0, 10, 20], [-1, 0.5, 2, 3]), ['', 5, 20, '']);
});
