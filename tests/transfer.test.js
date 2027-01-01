import test from 'node:test';
import assert from 'node:assert/strict';
import { combineSpectra } from '../src/lib/transfer.js';
import { addNoise, closeTo, makeTrace, mean, nearestIndex, pulse, pulseSpectrum, timeGrid } from './signals.js';

const opts = { windowType: 'none', zeroPadFactor: 1, timeUnit: 'ps' };
const card = (id, sourceAId, sourceBId, operation = 'deconvolve') => ({ id, name: id, operation, sourceAId, sourceBId, shadeThresholdDB: 20 });
const run = (traces, cards = [card('c', 'A', 'B')], o = opts) => {
  const datasets = Object.entries(traces).map(([id, t]) => ({ id, name: id, ...t }));
  return combineSpectra(cards[cards.length - 1], cards.length - 1, { cards, datasets, opts: o });
};
const inBand = (r, key, lo = 0.2, hi = 2.5) => r[key].filter((_, i) => r.freqs[i] >= lo && r.freqs[i] <= hi);
const grid = timeGrid(0, 0.05, 1000);
const trace = (scale, t0, t = grid) => makeTrace(t, (x) => scale * pulse(x, t0));
const delayFromPhase = (r) => {
  const a = nearestIndex(r.freqs, 0.4);
  const b = nearestIndex(r.freqs, 1.8);
  return -(r.phase[b] - r.phase[a]) / (2 * Math.PI * (r.freqs[b] - r.freqs[a]));
};

test('a sample that transmits 70% reads 70% at every frequency, whatever its delay', () => {
  for (const t0 of [10, 20, 30]) for (const delay of [0, 0.035, 0.5, 4, 12]) {
    const mags = inBand(run({ A: trace(0.7, t0 + delay), B: trace(1, t0) }), 'mags');
    assert.ok(Math.min(...mags) > 0.6999 && Math.max(...mags) < 0.7001, `pulse at ${t0}, delay ${delay}: ${Math.min(...mags)}-${Math.max(...mags)}`);
  }
});

test('scans that start elsewhere or use another step give the same transmission and delay', () => {
  const B = trace(1, 20);
  for (const [name, t] of [['starts 2 ps later', timeGrid(2, 0.05, 1000)], ['half a step off', timeGrid(0.025, 0.05, 1000)], ['twice the step', timeGrid(0, 0.1, 500)], ['shorter scan', timeGrid(5, 0.04, 800)]]) {
    const r = run({ A: trace(0.7, 24, t), B });
    const mags = inBand(r, 'mags');
    assert.ok(Math.min(...mags) > 0.699 && Math.max(...mags) < 0.701, `${name}: ${Math.min(...mags)}-${Math.max(...mags)}`);
    assert.ok(closeTo(delayFromPhase(r), 4, 1e-3), `${name}: ${delayFromPhase(r)} ps`);
  }
});

test('the phase has no stray multiples of 2π, even with noise', () => {
  for (let seed = 0; seed < 100; seed++) {
    const r = run({ A: addNoise(trace(0.7, 19), 3e-3, 2 * seed + 1), B: addNoise(trace(1, 15), 3e-3, 2 * seed + 2) });
    const f = inBand(r, 'freqs', 0.4, 1.8);
    const offset = mean(inBand(r, 'phase', 0.4, 1.8).map((p, i) => p + 2 * Math.PI * f[i] * 4));
    assert.ok(Math.abs(offset) < 0.5, `seed ${seed}: ${offset}`);
  }
});

test('convolution multiplies the spectra', () => {
  const r = run({ A: trace(1, 10), B: trace(0.5, 12) }, [card('c', 'A', 'B', 'convolve')]);
  for (const f of [0.5, 1, 2]) {
    const k = nearestIndex(r.freqs, f);
    assert.ok(closeTo(r.mags[k], 0.5 * pulseSpectrum(r.freqs[k]) ** 2, 1e-6));
  }
});

test('cards can be chained', () => {
  const r = run({ A: trace(0.6, 22), B: trace(1, 20), C: trace(0.5, 15), D: trace(1, 14, timeGrid(0, 0.1, 400)) }, [card('first', 'A', 'B'), card('second', 'C', 'D'), card('ratio', 'first', 'second')]);
  const mags = inBand(r, 'mags');
  assert.ok(Math.min(...mags) > 1.199 && Math.max(...mags) < 1.201, `${Math.min(...mags)}-${Math.max(...mags)}`);
  assert.ok(closeTo(delayFromPhase(r), 1, 1e-3)); // (22 - 20) - (15 - 14)
});

test('a card with a missing source says so, and cannot use itself or a later card', () => {
  assert.match(run({ A: trace(1, 10) }, [card('c', 'A', '')]).error, /Select both/);
  assert.match(run({ A: trace(1, 10) }, [card('c', 'A', 'gone')]).error, /missing/);
  assert.match(run({ A: trace(1, 10) }, [card('c', 'A', 'c')]).error, /missing/);
});

test('the shaded range is where the reference is weak', () => {
  const { unreliableSpans } = run({ A: trace(0.7, 24), B: trace(1, 20) });
  const upper = unreliableSpans[unreliableSpans.length - 1][0];
  assert.ok(closeTo(20 * Math.log10(pulseSpectrum(upper) / pulseSpectrum(0.9947)), -20, 0.1));
});
