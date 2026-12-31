import test from 'node:test';
import assert from 'node:assert/strict';
import { applyWindow, computeFFT, toDB, findPeakIndex, refinePeakFreq, computeBandwidth, computeNoiseFloorDB } from '../src/lib/spectrum.js';
import { PEAK_THZ, closeTo, gaussian, mean, nearestIndex, pulse, pulseSpectrum, timeGrid } from './signals.js';

const opts = (o = {}) => ({ windowType: 'none', zeroPadFactor: 1, timeUnit: 'ps', ...o });
const DT = 0.05;
const time = timeGrid(0, DT, 1000);

test('FFT magnitudes match the exact spectrum of a known pulse', () => {
  const { freqs, mags } = computeFFT(time, time.map((t) => pulse(t, 20)), opts());
  for (const f of [0.3, 0.5, 1, 2, 3]) {
    const k = nearestIndex(freqs, f);
    assert.ok(closeTo(mags[k] * DT, pulseSpectrum(freqs[k]), 1e-6), `at ${f} THz`);
  }
});

test('the time unit sets the frequency axis', () => {
  const amp = time.map((t) => pulse(t, 20));
  const peakOf = (scale, timeUnit) => { const r = computeFFT(time.map((t) => t * scale), amp, opts({ timeUnit })); return r.freqs[findPeakIndex(r.mags)]; };
  for (const [scale, unit] of [[1, 'ps'], [1000, 'fs'], [1e-3, 'ns'], [1e-12, 's']]) assert.ok(closeTo(peakOf(scale, unit), PEAK_THZ, 0.02), unit);
});

test('the refined peak frequency is accurate to better than 1 GHz', () => {
  const { freqs, mags } = computeFFT(time, time.map((t) => pulse(t, 20)), opts());
  assert.ok(closeTo(refinePeakFreq(freqs, toDB(mags), findPeakIndex(mags)), PEAK_THZ, 1e-3));
});

test('-10 dB bandwidth of a known pulse, at any zero-padding', () => {
  for (const zeroPadFactor of [1, 4, 8]) {
    const { freqs, mags } = computeFFT(time, time.map((t) => pulse(t, 15)), opts({ zeroPadFactor }));
    const db = toDB(mags);
    const k = findPeakIndex(mags);
    const bw = computeBandwidth(freqs, db, k, db[k] - 10);
    assert.ok(closeTo(bw.lo, 0.1945, 0.002) && closeTo(bw.hi, 2.1996, 0.002), `${bw.lo}-${bw.hi}`);
  }
});

test('noise floor equals the true noise level, for every window', () => {
  const sigma = 1e-3;
  for (const windowType of ['none', 'hann', 'hamming', 'blackman']) {
    const energy = applyWindow(time.map(() => 1), windowType).reduce((sum, w) => sum + w * w, 0);
    const expected = 10 * Math.log10(sigma * sigma * energy);
    const estimates = Array.from({ length: 20 }, (_, seed) => {
      const g = gaussian(1000 + seed);
      return computeNoiseFloorDB(time, time.map((t) => pulse(t, 15) + sigma * g()), 'end', 0.2, opts({ windowType }));
    });
    assert.ok(closeTo(mean(estimates), expected, 0.4), `${windowType}: ${(mean(estimates) - expected).toFixed(2)} dB`); // 20 seeds scatter by about 0.13 dB
  }
});
