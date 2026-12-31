// Time-domain helpers: time grids, interpolation, waveform arithmetic.

import { roundSig } from './format.js';

// Time step of an evenly spaced scan. The span divided by the number of intervals is exact even when
// the file's time column is rounded: 0.0333 ps steps saved as 0.03, 0.07, 0.10 ... have a median
// difference of 0.03, which would shift every frequency by 11%. If the scan has a gap or a wrong time
// stamp (one difference far larger than the rest), the median is used instead.
export function estimateDt(time) {
  const n = time.length;
  if (n < 2) return 1;
  const diffs = [];
  for (let i = 1; i < n; i++) diffs.push(time[i] - time[i - 1]);
  const mean = (time[n - 1] - time[0]) / (n - 1);
  const hasGap = diffs.some((d) => Math.abs(d) > 3 * Math.abs(mean));
  const median = diffs.sort((a, b) => a - b)[Math.floor(diffs.length / 2)];
  return (hasGap && median ? median : mean) || 1;
}

export function interpolateSeries(xs, ys, xGrid) {
  const out = new Array(xGrid.length).fill('');
  if (!xs || !xs.length) return out;
  let j = 0;
  for (let i = 0; i < xGrid.length; i++) {
    const xq = xGrid[i];
    if (xq < xs[0] || xq > xs[xs.length - 1]) continue;
    while (j < xs.length - 2 && xs[j + 1] < xq) j++;
    const x0 = xs[j], x1 = xs[j + 1], y0 = ys[j], y1 = ys[j + 1];
    out[i] = x1 === x0 ? y0 : y0 + ((xq - x0) / (x1 - x0)) * (y1 - y0);
  }
  return out;
}

export function buildLinGrid(min, max, count) {
  if (count < 2 || max <= min) return [min];
  const step = (max - min) / (count - 1);
  return Array.from({ length: count }, (_, i) => min + i * step);
}

// Returns the trace with time ascending (interpolation below assumes it).
export function ascendingTrace(time, amplitude) {
  if (time.length < 2 || time[time.length - 1] >= time[0]) return { time, amplitude };
  return { time: time.slice().reverse(), amplitude: amplitude.slice().reverse() };
}

// Resamples two traces onto one shared uniform time grid, limited to where both exist and
// (optionally) to a user time gate. A shared grid with a shared time origin is essential:
// the phase of the transmission encodes the sample-vs-reference delay.
export function resampleOnCommonGrid(a, b, gateStart, gateEnd) {
  const A = ascendingTrace(a.time, a.amplitude);
  const B = ascendingTrace(b.time, b.amplitude);
  let lo = Math.max(A.time[0], B.time[0]);
  let hi = Math.min(A.time[A.time.length - 1], B.time[B.time.length - 1]);
  if (Number.isFinite(gateStart)) lo = Math.max(lo, gateStart);
  if (Number.isFinite(gateEnd)) hi = Math.min(hi, gateEnd);
  const dt = Math.min(estimateDt(A.time), estimateDt(B.time));
  if (!(hi > lo) || !(dt > 0)) return null;
  const count = Math.min(65536, Math.floor((hi - lo) / dt + 1e-9) + 1);
  if (count < 16) return null;
  const grid = Array.from({ length: count }, (_, i) => lo + i * dt);
  const ya = interpolateSeries(A.time, A.amplitude, grid).map((v) => (typeof v === 'number' ? v : 0));
  const yb = interpolateSeries(B.time, B.amplitude, grid).map((v) => (typeof v === 'number' ? v : 0));
  return { grid, ya, yb, lo, hi };
}

export const ARITH_OPS = [
  { value: 'none', label: 'As is (A)', symbol: '' },
  { value: 'flip', label: 'Flip (−A)', symbol: '−' },
  { value: 'add', label: 'Add (A + B)', symbol: '+' },
  { value: 'subtract', label: 'Subtract (A − B)', symbol: '−' },
];

export const arithNeedsB = (op) => op === 'add' || op === 'subtract';

// Applies a time-domain operation to waveform A (and B for add/subtract).
// For add/subtract, B is linearly interpolated onto A's time samples and the result is limited
// to the time range where both traces exist, so traces with different step sizes or scan
// windows can still be combined. `notes` records any resampling/trimming so the UI can say so.
export function combineWaveforms(op, a, b) {
  const A = ascendingTrace(a.time, a.amplitude);
  if (op === 'none') return { time: A.time, amplitude: A.amplitude.slice(), notes: [] };
  if (op === 'flip') return { time: A.time, amplitude: A.amplitude.map((v) => -v), notes: [] };
  if (!b) return { error: 'Select Dataset B.' };

  const B = ascendingTrace(b.time, b.amplitude);
  const sign = op === 'subtract' ? -1 : 1;
  const notes = [];

  const sameGrid = A.time.length === B.time.length && A.time.every((t, i) => {
    const tol = 1e-9 * Math.max(Math.abs(t), Math.abs(A.time[A.time.length - 1] - A.time[0]), 1e-30);
    return Math.abs(t - B.time[i]) <= tol;
  });
  if (sameGrid) {
    return { time: A.time, amplitude: A.amplitude.map((v, i) => v + sign * B.amplitude[i]), bOnGrid: B.amplitude, notes };
  }

  const bOnA = interpolateSeries(B.time, B.amplitude, A.time);
  const time = [];
  const amplitude = [];
  const bOnGrid = [];
  for (let i = 0; i < A.time.length; i++) {
    if (typeof bOnA[i] !== 'number') continue;
    time.push(A.time[i]);
    amplitude.push(A.amplitude[i] + sign * bOnA[i]);
    bOnGrid.push(bOnA[i]);
  }
  if (time.length < 2) return { error: 'Datasets A and B do not overlap in time.' };
  notes.push("B was resampled onto A's time points (linear interpolation).");
  if (time.length < A.time.length) {
    notes.push(`Result limited to the overlapping time range ${roundSig(time[0], 4)} to ${roundSig(time[time.length - 1], 4)}.`);
  }
  return { time, amplitude, bOnGrid, notes };
}
