import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeTrace, computeFFT, computeNoiseFloorDB, findPeakIndex, fromDB, linearLimit, marginOfLimit, windowWeights } from '../src/lib/spectrum.js';
import { estimateDt } from '../src/lib/traces.js';
import { PEAK_THZ, PULSE_PEAK, addNoise, closeTo, gaussian, humidAir, makeTrace, mean, nearestIndex, pulse, pulseSpectrum, timeGrid, transmittedTrace } from './signals.js';

const fft = (o = {}) => ({ windowType: 'none', zeroPadFactor: 1, timeUnit: 'ps', ...o });
const table = (o = {}) => ({ noiseRegion: 'end', noiseFraction: 0.2, bandwidthMode: 'peak', marginDB: 10, ...o });
const analyze = (trace, fftOpts, tableOpts) => analyzeTrace(trace.time, trace.amplitude, fft(fftOpts), table(tableOpts));
const time = timeGrid(0, 0.05, 1000);
const pulseAt = (t0, t = time) => makeTrace(t, (x) => pulse(x, t0));
const WINDOWS = ['none', 'hann', 'hamming', 'blackman'];

test('FFT magnitudes equal the exact Fourier transform of a known pulse', () => {
  const { freqs, mags } = computeFFT(time, pulseAt(20).amplitude, fft());
  for (const f of [0.3, 0.5, 1, 2, 3]) {
    const k = nearestIndex(freqs, f);
    assert.ok(closeTo(mags[k], pulseSpectrum(freqs[k]), 1e-6), `at ${f} THz`);
  }
});

test('the time unit sets the frequency axis', () => {
  const { amplitude } = pulseAt(20);
  for (const [scale, timeUnit] of [[1, 'ps'], [1000, 'fs'], [1e-3, 'ns'], [1e-12, 's']]) {
    const { freqs, mags } = computeFFT(time.map((t) => t * scale), amplitude, fft({ timeUnit }));
    assert.ok(closeTo(freqs[findPeakIndex(mags)], PEAK_THZ, 0.02), timeUnit);
  }
});

test('the same pulse gives the same spectrum whatever the time step', () => {
  for (const dt of [0.025, 0.0333, 0.05, 0.1]) {
    assert.ok(closeTo(analyze(pulseAt(20, timeGrid(0, dt, Math.round(50 / dt)))).peakDB, 20 * Math.log10(pulseSpectrum(PEAK_THZ)), 0.02), `step ${dt} ps`);
  }
});

test('a rounded time column does not shift the frequency axis', () => {
  const step = 0.033356; // ps, a 5 µm stage step
  const exact = pulseAt(15, timeGrid(0, step, 1200));
  for (const decimals of [2, 3, 4]) {
    const saved = { time: exact.time.map((t) => Number(t.toFixed(decimals))), amplitude: exact.amplitude };
    assert.ok(closeTo(analyze(saved).peakFreq, PEAK_THZ, 0.002), `${decimals} decimals: ${analyze(saved).peakFreq}`);
  }
});

test('the time step survives a wrong time stamp and a gap in the scan', () => {
  const glitch = time.slice();
  glitch[400] = 999;
  assert.ok(closeTo(estimateDt(glitch), 0.05, 1e-9));
  assert.ok(closeTo(estimateDt([...timeGrid(0, 0.05, 300), ...timeGrid(80, 0.05, 300)]), 0.05, 1e-9));
});

test('peak frequency is accurate to better than 1 GHz, and slow drift does not take over', () => {
  for (const drift of [0, 0.05, 0.1, 0.15]) { // share of the pulse peak, across the scan
    const trace = makeTrace(time, (t) => pulse(t, 15) + (drift * PULSE_PEAK * t) / 50);
    assert.ok(closeTo(analyze(trace).peakFreq, PEAK_THZ, drift ? 0.02 : 1e-3), `${drift * 100}% drift: ${analyze(trace).peakFreq}`);
  }
});

test('windows leave the pulse alone wherever it sits in the scan', () => {
  const reference = analyze(pulseAt(25)).peakDB;
  for (const windowType of WINDOWS) for (const t0 of [5, 10, 25, 40]) {
    assert.ok(closeTo(analyze(pulseAt(t0), { windowType }).peakDB, reference, 0.15), `${windowType}, pulse at ${t0} ps`);
  }
  assert.deepEqual(windowWeights(5, 'hann').map((w) => Number(w.toFixed(3))), [0, 0.5, 1, 0.5, 0]); // unchanged for a centred pulse
});

test('a baseline offset does not raise the high-frequency floor of a windowed spectrum', () => {
  const level = (offset) => {
    const { freqs, mags } = computeFFT(time, time.map((t) => pulse(t, 25) + offset * PULSE_PEAK), fft({ windowType: 'hann', zeroPadFactor: 4 }));
    return 10 * Math.log10(mean(mags.filter((_, i) => freqs[i] > 4 && freqs[i] < 6).map((m) => m * m)));
  };
  assert.ok(closeTo(level(0.05), level(0), 0.1));
});

test('noise floor equals the true noise level, for every window', () => {
  const sigma = 1e-3;
  for (const windowType of WINDOWS) {
    const { amplitude } = pulseAt(15);
    const seeds = Array.from({ length: 100 }, (_, i) => 1000 + i);
    const estimates = seeds.map((seed) => computeNoiseFloorDB(time, addNoise({ time, amplitude }, sigma, seed).amplitude, 'end', 0.2, fft({ windowType })));
    // Reference: spectrum of noise alone, windowed around the same place.
    const direct = seeds.slice(0, 20).map((seed) => {
      const g = gaussian(seed);
      const w = windowWeights(time.length, windowType, 300);
      const { mags } = computeFFT(time, w.map((v) => v * sigma * g()), fft());
      return mean(mags.map((m) => m * m));
    });
    assert.ok(closeTo(mean(estimates), 10 * Math.log10(mean(direct)), 0.3), `${windowType}: ${mean(estimates)} vs ${10 * Math.log10(mean(direct))}`);
  }
});

test('dynamic range does not depend on where the pulse sits', () => {
  for (const windowType of WINDOWS) {
    const at = (t0) => mean(Array.from({ length: 20 }, (_, i) => analyze(addNoise(pulseAt(t0), 1e-3, 900 + i), { windowType }).snrDB));
    const values = [5, 10, 25].map(at);
    assert.ok(Math.max(...values) - Math.min(...values) < 0.6, `${windowType}: ${values.map((v) => v.toFixed(1))}`);
  }
});

test('-10 dB bandwidth of a known pulse, in dry and humid air, at any zero-padding', () => {
  for (const humidity of [0, 0.5, 1, 2]) {
    const trace = transmittedTrace(time, 10, humidAir(humidity));
    for (const zeroPadFactor of [1, 2, 4, 8]) {
      const { bw } = analyze(trace, { zeroPadFactor });
      assert.ok(closeTo(bw.lo, 0.1945, 0.015) && closeTo(bw.hi, 2.1996, 0.015), `humidity ${humidity}, ${zeroPadFactor}x: ${bw.lo}-${bw.hi}`);
    }
  }
});

test('on the linear scale, the band ends at the chosen percentage of the peak', () => {
  for (const percent of [70, 50, 10]) {
    const { bw } = analyze(pulseAt(20), { zeroPadFactor: 8 }, { marginDB: marginOfLimit('peak', percent) });
    for (const edge of [bw.lo, bw.hi]) {
      const reached = (100 * pulseSpectrum(edge)) / pulseSpectrum(PEAK_THZ); // from the exact spectrum
      assert.ok(closeTo(reached, percent, 0.01 * percent), `${percent}%: ${reached}% at ${edge} THz`);
    }
  }
});

test('a limit reads the same on both scales, and impossible ones are refused', () => {
  for (const [mode, marginDB, limit] of [['peak', 20, 10], ['peak', 6.0206, 50], ['peak', 0, 100], ['noise', 20, 10], ['noise', 6.0206, 2], ['noise', 0, 1]]) {
    assert.ok(closeTo(linearLimit(mode, marginDB), limit, 1e-4), `${mode}, ${marginDB} dB`);
    assert.ok(closeTo(marginOfLimit(mode, limit), marginDB, 1e-4), `${mode}, ${limit}`);
  }
  for (const [mode, limit] of [['peak', 101], ['peak', 0], ['peak', -5], ['noise', 0.9], ['noise', 0], ['noise', -2]]) assert.equal(marginOfLimit(mode, limit), null);
});

test('noise floor and dynamic range as magnitude and ratio', () => {
  const sigma = 1e-3;
  const seeds = Array.from({ length: 50 }, (_, i) => 3000 + i);
  const results = seeds.map((seed) => analyze(addNoise(pulseAt(20), sigma, seed)));
  const floor = sigma * 0.05 * Math.sqrt(time.length); // σ · Δt · √N
  assert.ok(closeTo(mean(results.map((r) => fromDB(r.noiseFloorDB))) / floor, 1, 0.03));
  assert.ok(closeTo(mean(results.map((r) => fromDB(r.snrDB))) / (pulseSpectrum(PEAK_THZ) / floor), 1, 0.05));
});

test('bandwidth above the noise floor ends where the signal meets the threshold', () => {
  // Signal = floor + 6 dB at 3.47 THz for this pulse and noise level.
  for (const zeroPadFactor of [1, 4]) {
    const edges = Array.from({ length: 25 }, (_, i) => analyze(addNoise(pulseAt(10), 1e-3, 50 + i), { zeroPadFactor }, { bandwidthMode: 'noise', marginDB: 6 }).bw.hi);
    assert.ok(closeTo(mean(edges), 3.47, 0.12), `${zeroPadFactor}x: ${mean(edges)}`);
  }
});
