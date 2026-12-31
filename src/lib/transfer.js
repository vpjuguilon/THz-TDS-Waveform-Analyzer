// Multiplying and dividing the complex spectra of two traces (Convolution tab).

import { fourierSum, prepareTrace, pulseIndex, timeAxis, toDB } from './spectrum.js';
import { buildLinGrid } from './traces.js';

export function complexMultiply(aRe, aIm, bRe, bIm) {
  return { re: aRe * bRe - aIm * bIm, im: aRe * bIm + aIm * bRe };
}

export function complexDivide(aRe, aIm, bRe, bIm) {
  const denom = bRe * bRe + bIm * bIm;
  if (!(denom > 0)) return { re: 0, im: 0 };
  return { re: (aRe * bRe + aIm * bIm) / denom, im: (aIm * bRe - aRe * bIm) / denom };
}

// Removes 2π jumps, working outwards from `start` in both directions. Starting where the signal is
// strong keeps jumps in the noisy ends of the spectrum from shifting the part that matters.
export function unwrapPhase(phase, start = 0) {
  const out = phase.slice();
  const follow = (i, from) => { out[i] -= 2 * Math.PI * Math.round((out[i] - out[from]) / (2 * Math.PI)); };
  for (let i = start + 1; i < out.length; i++) follow(i, i - 1);
  for (let i = start - 1; i >= 0; i--) follow(i, i + 1);
  return out;
}

// Finds contiguous [start,end] frequency spans where `flags[i]` is true, for shading
// the frequency range where deconvolution is numerically unreliable.
export function findTrueSpans(freqs, flags) {
  const spans = [];
  let start = null;
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] && start === null) start = freqs[i];
    if (!flags[i] && start !== null) { spans.push([start, freqs[i - 1]]); start = null; }
  }
  if (start !== null) spans.push([start, freqs[freqs.length - 1]]);
  return spans;
}

// Unwrapped phase of a spectrum whose pulse sits at `delay` (ps). The steep, known slope -2πf·delay is
// taken out first, so what is left varies slowly and can be unwrapped safely; it goes back in at the end.
// `weight` (0 to 1) says how strong the signal is at each frequency. The remaining freedom, a multiple
// of 2π, is fixed by requiring the phase to head towards zero at zero frequency.
export function continuousPhase(freqs, re, im, delay, weight) {
  const turn = freqs.map((f) => 2 * Math.PI * f * delay);
  const reduced = freqs.map((_, i) => {
    const c = Math.cos(turn[i]);
    const s = Math.sin(turn[i]);
    return Math.atan2(im[i] * c + re[i] * s, re[i] * c - im[i] * s);
  });
  let strongest = 0;
  weight.forEach((w, i) => { if (w > weight[strongest]) strongest = i; });
  const phase = unwrapPhase(reduced, strongest);

  // Straight-line fit over the strong part of the spectrum (within 20 dB of the maximum).
  let n = 0; let sf = 0; let sp = 0; let sff = 0; let sfp = 0;
  phase.forEach((p, i) => {
    if (weight[i] < 0.1 * weight[strongest]) return;
    n++; sf += freqs[i]; sp += p; sff += freqs[i] ** 2; sfp += freqs[i] * p;
  });
  const spread = n * sff - sf * sf;
  const intercept = spread > 0 ? (sp * sff - sf * sfp) / spread : phase[strongest];
  const offset = 2 * Math.PI * Math.round(intercept / (2 * Math.PI));
  return phase.map((p, i) => p - offset - turn[i]);
}

const GRID_POINTS = 2000;
const spectrumCache = new WeakMap(); // amplitude array → { settings: spectrum }, dropped with the dataset

function datasetSpectrum(dataset, freqs, { windowType, timeUnit }) {
  const top = freqs[freqs.length - 1];
  const settings = `${windowType}|${timeUnit}|${top}`;
  const cached = spectrumCache.get(dataset.amplitude) || {};
  if (cached[settings]?.time === dataset.time) return cached[settings];
  const { start, dt } = timeAxis(dataset.time, timeUnit);
  const { values } = prepareTrace(dataset.amplitude, windowType);
  const result = { ...fourierSum(values, start, dt, freqs), delay: start + pulseIndex(values) * dt, time: dataset.time };
  spectrumCache.set(dataset.amplitude, { ...cached, [settings]: result });
  return result;
}

// A card's source is a dataset or an earlier card. Earlier cards are worked out again on the
// frequencies asked for, so chained operations need no interpolation either.
function resolveSource(id, cardIndex, { cards, datasets, opts }) {
  const dataset = datasets.find((d) => d.id === id);
  if (dataset) {
    return {
      name: dataset.name,
      highest: 1 / (2 * timeAxis(dataset.time, opts.timeUnit).dt), // Nyquist frequency
      spectrum: (freqs) => datasetSpectrum(dataset, freqs, opts),
    };
  }
  const index = cards.findIndex((c, i) => c.id === id && i < cardIndex);
  if (index === -1) return null;
  const a = resolveSource(cards[index].sourceAId, index, { cards, datasets, opts });
  const b = resolveSource(cards[index].sourceBId, index, { cards, datasets, opts });
  if (!a || !b) return null;
  return {
    name: cards[index].name,
    highest: Math.min(a.highest, b.highest),
    spectrum: (freqs) => combine(cards[index].operation, a.spectrum(freqs), b.spectrum(freqs)),
  };
}

function combine(operation, a, b) {
  const multiply = operation === 'convolve';
  const re = new Array(a.re.length);
  const im = new Array(a.re.length);
  for (let i = 0; i < re.length; i++) {
    const c = multiply ? complexMultiply(a.re[i], a.im[i], b.re[i], b.im[i]) : complexDivide(a.re[i], a.im[i], b.re[i], b.im[i]);
    re[i] = c.re;
    im[i] = c.im;
  }
  return { re, im, delay: multiply ? a.delay + b.delay : a.delay - b.delay };
}

const magnitude = ({ re, im }) => re.map((r, i) => Math.hypot(r, im[i]));
const largest = (values) => values.reduce((a, b) => Math.max(a, b), 0);

// Works out one card: multiplies ('convolve') or divides ('deconvolve') two complex spectra.
export function combineSpectra(card, cardIndex, { cards, datasets, opts }) {
  if (!card.sourceAId || !card.sourceBId) return { freqs: null, error: 'Select both Dataset A and Dataset B.' };
  const sourceA = resolveSource(card.sourceAId, cardIndex, { cards, datasets, opts });
  const sourceB = resolveSource(card.sourceBId, cardIndex, { cards, datasets, opts });
  if (!sourceA || !sourceB) return { freqs: null, error: 'One or both source datasets are missing — reselect.' };

  const freqs = buildLinGrid(0, Math.min(sourceA.highest, sourceB.highest), GRID_POINTS);
  const a = sourceA.spectrum(freqs);
  const b = sourceB.spectrum(freqs);
  const result = combine(card.operation, a, b);
  const mags = magnitude(result);
  const magsDB = toDB(mags);

  const aMag = magnitude(a);
  const bMag = magnitude(b);
  const aPeak = largest(aMag) || 1;
  const bPeak = largest(bMag) || 1;
  const strength = freqs.map((_, i) => Math.min(aMag[i] / aPeak, bMag[i] / bPeak));

  // Bins where either operand is numerically negligible relative to its own peak (e.g. zero
  // frequency, which baseline removal empties) are meaningless whatever the operation.
  const excluded = strength.map((s) => s < 1e-6);
  let unreliableSpans = [];
  if (card.operation === 'deconvolve') {
    const typed = card.shadeThresholdDB === '' ? NaN : Number(card.shadeThresholdDB);
    const weakest = bPeak * 10 ** (-(Number.isFinite(typed) ? typed : 20) / 20);
    const weak = bMag.map((m) => m < weakest);
    unreliableSpans = findTrueSpans(freqs, weak);
    weak.forEach((w, i) => { if (w) excluded[i] = true; });
  }
  // The y-axis should scale to the trustworthy part of the spectrum only — weak bins can dominate a
  // simple min/max or percentile trim if they make up a large share of the spectrum.
  const reliable = magsDB.filter((_, i) => !excluded[i]);

  return {
    freqs, ...result, mags, magsDB,
    phase: continuousPhase(freqs, result.re, result.im, result.delay, strength),
    scaleMagsDB: reliable.length > 5 ? reliable : magsDB,
    chartData: freqs.map((x, i) => ({ x, y: magsDB[i] })),
    unreliableSpans,
    sourceAName: sourceA.name, sourceBName: sourceB.name,
    error: null,
  };
}
