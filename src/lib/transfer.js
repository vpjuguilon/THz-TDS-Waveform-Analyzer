// Multiplying and dividing complex spectra (Convolution tab).

import { computeFFT } from './spectrum.js';

export function complexMultiply(aRe, aIm, bRe, bIm) {
  return { re: aRe * bRe - aIm * bIm, im: aRe * bIm + aIm * bRe };
}

export function complexDivide(aRe, aIm, bRe, bIm) {
  const denom = bRe * bRe + bIm * bIm;
  if (denom < 1e-30) return { re: 0, im: 0 };
  return { re: (aRe * bRe + aIm * bIm) / denom, im: (aIm * bRe - aRe * bIm) / denom };
}

export function unwrapPhase(phase) {
  const out = phase.slice();
  for (let i = 1; i < out.length; i++) {
    let diff = out[i] - out[i - 1];
    while (diff > Math.PI) { out[i] -= 2 * Math.PI; diff = out[i] - out[i - 1]; }
    while (diff < -Math.PI) { out[i] += 2 * Math.PI; diff = out[i] - out[i - 1]; }
  }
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

// Resolves a card's source id to either a Tab 1 dataset (computing its FFT fresh) or an
// earlier Tab 3 card's already-computed complex spectrum.
export function resolveConvSource(id, datasetsList, processingOptsLocal, resolvedSoFar, rawFftCache) {
  if (!id) return null;
  const ds = datasetsList.find((d) => d.id === id);
  if (ds) {
    const settingsKey = JSON.stringify(processingOptsLocal);
    const cached = rawFftCache.get(id);
    if (cached && cached.time === ds.time && cached.amplitude === ds.amplitude && cached.settingsKey === settingsKey) {
      return { freqs: cached.freqs, re: cached.re, im: cached.im, mags: cached.mags, name: ds.name };
    }
    const { freqs, re, im, mags } = computeFFT(ds.time, ds.amplitude, processingOptsLocal);
    rawFftCache.set(id, { time: ds.time, amplitude: ds.amplitude, settingsKey, freqs, re, im, mags });
    return { freqs, re, im, mags, name: ds.name };
  }
  const card = resolvedSoFar.find((r) => r.id === id);
  if (card && card.freqs) return { freqs: card.freqs, re: card.re, im: card.im, mags: card.mags, name: card.name };
  return null;
}
