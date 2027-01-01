// FFT and the numbers read off a spectrum: peak, bandwidth, noise floor.

import * as math from 'mathjs';
import { estimateDt } from './traces.js';
import { UNIT_TO_PS } from './units.js';

// Common strong atmospheric water-vapor absorption lines in the THz range (THz), commonly cited in THz-TDS work.
export const WATER_VAPOR_LINES = [0.557, 0.752, 0.988, 1.097, 1.113, 1.163, 1.208, 1.229, 1.412, 1.602, 1.669, 1.718, 1.796, 1.867];

export function nextPow2(n) {
  return Math.pow(2, Math.ceil(Math.log2(Math.max(2, n))));
}

const average = (values) => values.reduce((a, b) => a + b, 0) / values.length;

// Start and step of a trace in ps. Scans are treated as evenly spaced.
export function timeAxis(time, timeUnit) {
  const scale = UNIT_TO_PS[timeUnit] ?? 1;
  return { start: time[0] * scale, dt: estimateDt(time) * scale };
}

// ---------- window ----------

// Window shapes as a function of position u: 0 at one end of the scan, 0.5 at the pulse, 1 at the other end.
const WINDOWS = {
  hann: (u) => 0.5 - 0.5 * Math.cos(2 * Math.PI * u),
  hamming: (u) => 0.54 - 0.46 * Math.cos(2 * Math.PI * u),
  blackman: (u) => 0.42 - 0.5 * Math.cos(2 * Math.PI * u) + 0.08 * Math.cos(4 * Math.PI * u),
};

// Window weights that are 1 at sample `center` and taper towards both ends of the scan. Centred on the
// pulse, the window leaves its amplitude alone wherever it sits in the scan. Centred on the scan instead,
// a Hann window would attenuate a pulse at 10% of the scan by 20 dB while leaving a later echo untouched.
export function windowWeights(count, type, center = (count - 1) / 2) {
  const shape = WINDOWS[type];
  if (!shape || count < 2) return new Array(count).fill(1);
  return Array.from({ length: count }, (_, i) => {
    if (i <= center) return shape(center > 0 ? (0.5 * i) / center : 0.5);
    return shape(0.5 + (0.5 * (i - center)) / (count - 1 - center));
  });
}

// Index of the THz pulse: the sample furthest from zero.
export function pulseIndex(amplitude) {
  let best = 0;
  for (let i = 1; i < amplitude.length; i++) if (Math.abs(amplitude[i]) > Math.abs(amplitude[best])) best = i;
  return best;
}

// Removes the baseline, then applies the window. The order matters: subtracting the mean after
// windowing puts a step back at both ends of the trace, which raises the high-frequency floor.
export function prepareTrace(amplitude, windowType) {
  const baseline = average(amplitude);
  const flat = amplitude.map((v) => v - baseline);
  const weights = windowWeights(flat.length, windowType, pulseIndex(flat));
  return { values: flat.map((v, i) => v * weights[i]), weights };
}

// ---------- FFT ----------

// Magnitude spectrum, scaled like the continuous Fourier transform: |Σ E(tₙ) e^{-i2πftₙ}| · Δt, in
// amplitude units per THz. Without Δt, halving the time step would double every magnitude (+6 dB).
export function computeFFT(time, amplitude, { windowType, zeroPadFactor, timeUnit }) {
  const { dt } = timeAxis(time, timeUnit);
  const { values } = prepareTrace(amplitude, windowType);
  const paddedLen = nextPow2(values.length * zeroPadFactor);
  const padded = new Array(paddedLen).fill(0);
  for (let i = 0; i < values.length; i++) padded[i] = values[i];

  const spectrum = math.fft(padded);
  const half = paddedLen / 2;
  const freqs = new Array(half);
  const mags = new Array(half);
  for (let k = 0; k < half; k++) {
    freqs[k] = k / (paddedLen * dt); // THz, because dt is in ps
    mags[k] = Math.hypot(spectrum[k].re, spectrum[k].im) * dt;
  }
  return { freqs, mags };
}

// Complex spectrum Σ xₙ e^{-i2πf(start + n·dt)} · dt at any list of frequencies (THz, with times in ps).
// Used instead of the FFT wherever two traces are compared: both spectra are evaluated at exactly the
// same frequencies and share one time origin, so scans that start at different times or use different
// steps can be divided without interpolating anything.
export function fourierSum(values, start, dt, freqs) {
  const re = new Array(freqs.length);
  const im = new Array(freqs.length);
  for (let k = 0; k < freqs.length; k++) {
    const w = -2 * Math.PI * freqs[k];
    const stepRe = Math.cos(w * dt);
    const stepIm = Math.sin(w * dt);
    let cRe = Math.cos(w * start);
    let cIm = Math.sin(w * start);
    let sumRe = 0;
    let sumIm = 0;
    for (let n = 0; n < values.length; n++) {
      sumRe += values[n] * cRe;
      sumIm += values[n] * cIm;
      const next = cRe * stepRe - cIm * stepIm; // rotate by one time step
      cIm = cRe * stepIm + cIm * stepRe;
      cRe = next;
    }
    re[k] = sumRe * dt;
    im[k] = sumIm * dt;
  }
  return { re, im };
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

// Ratio of amplitudes that a level in dB stands for.
export const fromDB = (db) => 10 ** (db / 20);

// ---------- peak ----------

// Strongest bin at or above `minFreq`.
export function findPeakIndex(mags, freqs = null, minFreq = 0) {
  let idx = -1;
  for (let i = 0; i < mags.length; i++) {
    if (freqs && freqs[i] < minFreq) continue;
    if (idx === -1 || mags[i] > mags[idx]) idx = i;
  }
  return Math.max(0, idx);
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

// ---------- bandwidth ----------

export function interpCrossing(f1, m1, f2, m2, target) {
  if (m2 === m1) return f1;
  const t = (target - m1) / (m2 - m1);
  return f1 + t * (f2 - f1);
}

// The margin that sets the bandwidth limit is kept in dB. On the linear scale it is given as a percentage of
// the peak (mode 'peak') or as a multiple of the noise floor (mode 'noise').
export const linearLimit = (mode, marginDB) => (mode === 'peak' ? 100 * fromDB(-marginDB) : fromDB(marginDB));

// The same in reverse. Null for a limit that makes no sense: above the peak, or below the noise floor.
export function marginOfLimit(mode, limit) {
  const ratio = mode === 'peak' ? 100 / limit : limit;
  return ratio >= 1 && Number.isFinite(ratio) ? 20 * Math.log10(ratio) : null;
}

const CONFIRM_THZ = 0.2; // a band edge must be confirmed over this much of the spectrum beyond it ...
const CONFIRM_SHARE = 0.85; // ... with at least this share of it below the threshold

// Walks outward from the peak to find where the spectrum drops below `thresholdDB`. An edge only
// counts if the next 0.2 THz is mostly below the threshold too, so water-vapor lines (which come in
// groups up to about 0.15 THz wide) and noise spikes don't end the band early. The rule is a width in
// THz, not a number of bins, so zero-padding doesn't change the answer.
export function computeBandwidth(freqs, magsDB, peakIndex, thresholdDB) {
  const bins = Math.max(3, Math.ceil(CONFIRM_THZ / (freqs[1] - freqs[0])));
  const staysBelow = (start, step) => {
    let below = 0;
    let total = 0;
    for (let j = start; total < bins && j >= 0 && j < magsDB.length; j += step) {
      total++;
      if (magsDB[j] < thresholdDB) below++;
    }
    return below >= CONFIRM_SHARE * total;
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

// ---------- noise floor ----------

// RMS level of the noise in the spectrum (dB), from a signal-free stretch of the trace. White noise
// with standard deviation σ gives a spectrum of RMS magnitude σ · Δt · √Σw² over the full, windowed
// trace. Working from σ avoids the two mistakes that once put this about 9 dB too low: comparing a
// short segment's spectrum with the full trace's, and averaging in dB instead of in power.
export function computeNoiseFloorDB(time, amplitude, region, fraction, { windowType, timeUnit }) {
  const n = Math.min(amplitude.length, Math.max(8, Math.floor(amplitude.length * fraction)));
  const segment = region === 'end' ? amplitude.slice(-n) : amplitude.slice(0, n);
  const mean = average(segment);
  const variance = segment.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1);
  const energy = prepareTrace(amplitude, windowType).weights.reduce((sum, w) => sum + w * w, 0);
  const rms = Math.sqrt(variance * energy) * timeAxis(time, timeUnit).dt;
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
}

// ---------- everything the TDS & FFT tab shows for one dataset ----------

export function analyzeTrace(time, amplitude, fftOpts, { noiseRegion, noiseFraction, bandwidthMode, marginDB }) {
  const { freqs, mags } = computeFFT(time, amplitude, fftOpts);
  const magsDB = toDB(mags);

  // Anything with fewer than three cycles in the whole scan is baseline drift as far as this scan can
  // tell, so it isn't allowed to win the peak search.
  const scanLengthPs = timeAxis(time, fftOpts.timeUnit).dt * amplitude.length;
  const peakIndex = findPeakIndex(mags, freqs, 3 / scanLengthPs);
  const peakDB = magsDB[peakIndex];

  const noiseFloorDB = computeNoiseFloorDB(time, amplitude, noiseRegion, noiseFraction, fftOpts);
  const thresholdDB = bandwidthMode === 'peak' ? peakDB - marginDB : noiseFloorDB + marginDB;

  let min = amplitude[0];
  let max = amplitude[0];
  for (const v of amplitude) { if (v < min) min = v; if (v > max) max = v; }

  return {
    freqs, mags, magsDB, peakIndex, peakDB, noiseFloorDB,
    peakFreq: refinePeakFreq(freqs, magsDB, peakIndex),
    snrDB: peakDB - noiseFloorDB,
    bw: computeBandwidth(freqs, magsDB, peakIndex, thresholdDB),
    peakToPeak: max - min,
  };
}
