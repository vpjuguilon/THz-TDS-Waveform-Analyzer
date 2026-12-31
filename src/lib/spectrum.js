// FFT and the numbers read off a spectrum: peak, bandwidth, noise floor.

import * as math from 'mathjs';
import { estimateDt } from './traces.js';
import { UNIT_TO_PS } from './units.js';

// Common strong atmospheric water-vapor absorption lines in the THz range (THz), commonly cited in THz-TDS work.
export const WATER_VAPOR_LINES = [0.557, 0.752, 0.988, 1.097, 1.113, 1.163, 1.208, 1.229, 1.412, 1.602, 1.669, 1.718, 1.796, 1.867];

export function nextPow2(n) {
  return Math.pow(2, Math.ceil(Math.log2(Math.max(2, n))));
}

export function applyWindow(data, type) {
  const N = data.length;
  if (type === 'none' || N < 2) return data.slice();
  const out = new Array(N);
  for (let i = 0; i < N; i++) {
    let w = 1;
    if (type === 'hann') w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    else if (type === 'hamming') w = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (N - 1));
    else if (type === 'blackman') {
      w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (N - 1));
    }
    out[i] = data[i] * w;
  }
  return out;
}

export function computeFFT(time, amplitude, opts) {
  const { windowType, zeroPadFactor, timeUnit } = opts;
  const scale = UNIT_TO_PS[timeUnit] ?? 1;
  const dt_ps = estimateDt(time) * scale;

  const N = amplitude.length;
  const windowed = applyWindow(amplitude, windowType);
  const mean = windowed.reduce((a, b) => a + b, 0) / windowed.length;
  const centered = windowed.map((v) => v - mean);

  const paddedLen = nextPow2(N * zeroPadFactor);
  const padded = new Array(paddedLen).fill(0);
  for (let i = 0; i < N; i++) padded[i] = centered[i];

  const spectrum = math.fft(padded);
  const half = Math.floor(paddedLen / 2);
  const freqs = new Array(half);
  const mags = new Array(half);
  const re = new Array(half);
  const im = new Array(half);
  for (let k = 0; k < half; k++) {
    freqs[k] = k / (paddedLen * dt_ps); // THz, since dt_ps is in picoseconds
    const c = spectrum[k];
    mags[k] = Math.hypot(c.re, c.im);
    re[k] = c.re;
    im[k] = c.im;
  }
  return { freqs, mags, re, im };
}

// Converts magnitudes to dB using a floor set RELATIVE to this spectrum's own peak
// (~ -300 dB below it) rather than an absolute constant. An absolute clamp produced a
// fixed -240 dB artifact whenever real magnitudes approached it, which then distorted
// axis auto-scaling downstream.
export function toDB(mags) {
  let peak = 0;
  for (let i = 0; i < mags.length; i++) if (mags[i] > peak) peak = mags[i];
  const floor = peak > 0 ? peak * 1e-15 : Number.MIN_VALUE;
  return mags.map((m) => 20 * Math.log10(Math.max(m, floor)));
}

export function findPeakIndex(mags) {
  let idx = 0;
  for (let i = 1; i < mags.length; i++) if (mags[i] > mags[idx]) idx = i;
  return idx;
}

// Refines the peak location to sub-bin precision by fitting a parabola through the peak
// bin and its two neighbours (done in dB, where a spectral peak is closer to quadratic).
// A raw single-bin argmax jitters between adjacent bins on noisy broadband spectra, which
// makes peak frequency unstable when comparing datasets.
export function refinePeakFreq(freqs, magsDB, peakIndex) {
  if (peakIndex <= 0 || peakIndex >= magsDB.length - 1) return freqs[peakIndex];
  const yL = magsDB[peakIndex - 1];
  const y0 = magsDB[peakIndex];
  const yR = magsDB[peakIndex + 1];
  const denom = yL - 2 * y0 + yR;
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-12) return freqs[peakIndex];
  let delta = (0.5 * (yL - yR)) / denom;
  if (!Number.isFinite(delta) || Math.abs(delta) > 1) return freqs[peakIndex];
  const df = freqs[peakIndex + 1] - freqs[peakIndex];
  return freqs[peakIndex] + delta * df;
}

export function interpCrossing(f1, m1, f2, m2, target) {
  if (m2 === m1) return f1;
  const t = (target - m1) / (m2 - m1);
  return f1 + t * (f2 - f1);
}

// Walks outward from the peak to find where the spectrum drops below `thresholdDB`.
// A crossing only counts if the spectrum STAYS below the threshold for `persist`
// consecutive bins — otherwise a single noisy bin, or a narrow absorption notch (e.g. a
// water-vapour line), would prematurely truncate the reported bandwidth.
export function computeBandwidth(freqs, magsDB, peakIndex, thresholdDB, persist = 5) {
  const staysBelow = (start, step) => {
    for (let k = 0; k < persist; k++) {
      const j = start + k * step;
      if (j < 0 || j >= magsDB.length) return true; // ran off the end: treat as a real crossing
      if (magsDB[j] >= thresholdDB) return false;
    }
    return true;
  };

  let lo = freqs[0];
  let hi = freqs[freqs.length - 1];

  for (let i = peakIndex; i > 0; i--) {
    if (magsDB[i] >= thresholdDB && magsDB[i - 1] < thresholdDB && staysBelow(i - 1, -1)) {
      lo = interpCrossing(freqs[i - 1], magsDB[i - 1], freqs[i], magsDB[i], thresholdDB);
      break;
    }
  }
  for (let i = peakIndex; i < magsDB.length - 1; i++) {
    if (magsDB[i] >= thresholdDB && magsDB[i + 1] < thresholdDB && staysBelow(i + 1, 1)) {
      hi = interpCrossing(freqs[i], magsDB[i], freqs[i + 1], magsDB[i + 1], thresholdDB);
      break;
    }
  }
  return { lo, hi, width: Math.max(0, hi - lo) };
}

// Estimates the noise spectral floor from a signal-free stretch of the trace.
//
// Two corrections matter here, and both previously biased the floor LOW (inflating the
// reported SNR/dynamic range by roughly 9 dB combined):
//   1. An unnormalized DFT's magnitude scales as sqrt(N), so a short segment produces a
//      smaller magnitude than the same noise would over the full trace. Since the peak is
//      measured from the full trace, the segment must be scaled by sqrt(N_full/N_seg) to
//      be comparable.
//   2. Averaging in dB (mean of logs) sits below the true level because log is concave.
//      Averaging power in linear units and converting once at the end is unbiased.
export function computeNoiseFloorDB(time, amplitude, region, fraction, opts) {
  const N = time.length;
  const n = Math.max(8, Math.floor(N * fraction));
  const segTime = region === 'end' ? time.slice(N - n) : time.slice(0, n);
  const segAmp = region === 'end' ? amplitude.slice(N - n) : amplitude.slice(0, n);
  const { mags } = computeFFT(segTime, segAmp, opts);
  if (!mags.length) return -Infinity;

  const lengthScale = Math.sqrt(N / n);
  let sumSq = 0;
  for (let i = 0; i < mags.length; i++) {
    const m = mags[i] * lengthScale;
    sumSq += m * m;
  }
  const rms = Math.sqrt(sumSq / mags.length);
  return 20 * Math.log10(Math.max(rms, Number.MIN_VALUE));
}
