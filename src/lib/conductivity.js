// Thin-film conductivity from THz transmission (Conductivity tab).
// Physics sign convention: fields ~ e^{-iωt}, so a Drude metal has σ2 > 0. Spectra are computed with
// the kernel e^{-i2πft}, like numpy's FFT, which gives the complex conjugate of that convention, so the
// measured ratio is conjugated before the formulas are applied.

import { fitDrude } from './drude.js';
import { WATER_VAPOR_LINES, fourierSum, nextPow2, pulseIndex, timeAxis, toDB } from './spectrum.js';
import { ascendingTrace, resampleOnCommonGrid } from './traces.js';
import { complexDivide, continuousPhase } from './transfer.js';
import { C_UM_PER_PS, UNIT_TO_PS, Z0_OHM } from './units.js';

// Approximate THz refractive indices of common substrates (check literature for your wafer).
export const SUBSTRATE_PRESETS = [
  { label: 'High-resistivity Si (≈3.42)', n: 3.418 },
  { label: 'GaAs, semi-insulating (≈3.59)', n: 3.59 },
  { label: 'Sapphire, c-cut (≈3.07)', n: 3.07 },
  { label: 'MgO (≈3.13)', n: 3.13 },
  { label: 'Crystalline quartz, z-cut (≈2.11)', n: 2.11 },
  { label: 'Fused silica (≈1.95)', n: 1.95 },
];

// Tukey (tapered cosine) window at position u, from 0 (start) to 1 (end of the window). Same shape as
// scipy.signal.windows.tukey(M, alpha) at u = i / (M - 1).
export function tukeyWeight(u, alpha) {
  if (u < 0 || u > 1) return 0;
  const edge = Math.min(u, 1 - u);
  return alpha > 0 && edge < alpha / 2 ? 0.5 * (1 - Math.cos((2 * Math.PI * edge) / alpha)) : 1;
}

// Lag (in samples, refined by a parabola) at which b[i + lag] matches a[segStart..segEnd) best, i.e. the
// peak of their cross-correlation. sign = -1 looks for an inverted copy. The lag is chosen by the plain
// product, not the normalised one: a normalised correlation ignores amplitude, so a substrate echo, which
// is a weak but perfect copy of the pulse, could win over the pulse itself. `corr` reports how good the
// match is (1 = identical shape), `strength` how strong.
export function bestLag(a, b, segStart, segEnd, lagMin, lagMax, sign = 1) {
  const productAt = (lag) => {
    if (segStart + lag < 0 || segEnd + lag > b.length) return -Infinity;
    let sum = 0;
    for (let i = segStart; i < segEnd; i++) sum += a[i] * b[i + lag];
    return sign * sum;
  };
  let strength = -Infinity;
  let best = null;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const p = productAt(lag);
    if (p > strength) { strength = p; best = lag; }
  }
  if (best === null) return null;

  const left = productAt(best - 1);
  const right = productAt(best + 1);
  const curvature = left - 2 * strength + right;
  const refine = Number.isFinite(curvature) && curvature < 0 ? Math.max(-1, Math.min(1, (0.5 * (left - right)) / curvature)) : 0;
  let aa = 0;
  let bb = 0;
  for (let i = segStart; i < segEnd; i++) { aa += a[i] * a[i]; bb += b[i + best] * b[i + best]; }
  return { lag: best + refine, corr: aa > 0 && bb > 0 ? strength / Math.sqrt(aa * bb) : 0, strength };
}

// A trace as evenly spaced samples with times in ps.
function evenTrace({ time, amplitude }, timeUnit) {
  const t = ascendingTrace(time, amplitude);
  const { start, dt } = timeAxis(t.time, timeUnit);
  return { start, dt, values: t.amplitude, end: start + (t.amplitude.length - 1) * dt };
}

// Subtracts the average of the samples before time `until`, where there is no signal yet.
function removeBaseline(trace, until) {
  const count = Math.max(0, Math.min(trace.values.length, Math.ceil((until - trace.start) / trace.dt)));
  if (count < 5) return trace;
  const mean = trace.values.slice(0, count).reduce((a, b) => a + b, 0) / count;
  return { ...trace, values: trace.values.map((v) => v - mean) };
}

// Delay of the sample pulse after the reference pulse (ps), by cross-correlating the ±3 ps around the
// reference pulse. If the two scans have different time grids, both are read off one shared grid by
// linear interpolation; this is only used to find the delay, never for the spectra.
function pulseDelay(reference, sample, pulseTime) {
  const dt = Math.min(reference.dt, sample.dt);
  const around = Math.round(3 / dt);
  const earliest = Math.round(5 / dt);
  const latest = Math.round(30 / dt);
  const read = (trace, t) => {
    const x = (t - trace.start) / trace.dt;
    const i = Math.max(0, Math.min(trace.values.length - 2, Math.floor(x + 1e-6)));
    return x < -1e-6 || x > trace.values.length - 1 + 1e-6 ? 0 : trace.values[i] + (x - i) * (trace.values[i + 1] - trace.values[i]);
  };
  const first = -(around + earliest);
  const times = Array.from({ length: 2 * around + earliest + latest + 1 }, (_, i) => pulseTime + (first + i) * dt);
  const a = times.map((t) => read(reference, t));
  const b = times.map((t) => read(sample, t));
  const found = bestLag(a, b, earliest, earliest + 2 * around, -earliest, latest);
  return found && { delay: found.lag * dt, corr: found.corr };
}

// Standard deviation of the noise in a baseline-corrected trace, from the samples before time `until`.
// NaN if there are too few of them to tell.
function noiseLevel(trace, until) {
  const count = Math.min(trace.values.length, Math.ceil((until - trace.start) / trace.dt));
  if (count < 10) return NaN;
  return Math.sqrt(trace.values.slice(0, count).reduce((sum, v) => sum + v * v, 0) / (count - 1));
}

// Spectrum of the part of a trace inside a Tukey window that starts `before` ps ahead of time `centre`
// and ends `after` ps behind it. White noise with standard deviation σ in the trace gives the spectrum
// an RMS noise of σ · noiseGain.
function windowedSpectrum(trace, centre, { before, after, alpha }, freqs) {
  const first = Math.max(0, Math.ceil((centre - before - trace.start) / trace.dt));
  const last = Math.min(trace.values.length - 1, Math.floor((centre + after - trace.start) / trace.dt));
  const start = trace.start + first * trace.dt;
  const values = [];
  let energy = 0;
  for (let i = first; i <= last; i++) {
    const t = trace.start + i * trace.dt;
    const weight = tukeyWeight((t - (centre - before)) / (before + after), alpha);
    values.push(trace.values[i] * weight);
    energy += weight * weight;
  }
  return { ...fourierSum(values, start, trace.dt, freqs), noiseGain: trace.dt * Math.sqrt(energy) };
}

// Transmission of the substrate without a film, relative to the reference (first pulse, without its delay).
const bareTransmission = (n, refType) => (refType === 'air' ? (4 * n) / (n + 1) ** 2 : 1);

// Sheet conductance G (S) from a transmission T whose substrate delay (ps) is known.
// Substrate reference: G = (1+n)/Z0 · (e^{iωΔt}/T − 1). Air reference: G = (4n/(n+1) · e^{iωΔt}/T − (1+n))/Z0.
function sheetConductance(f, tRe, tIm, delay, n, refType) {
  const abs2 = tRe * tRe + tIm * tIm;
  const c = Math.cos(2 * Math.PI * f * delay);
  const s = Math.sin(2 * Math.PI * f * delay);
  const qRe = (c * tRe + s * tIm) / abs2; // e^{iωΔt}/T
  const qIm = (s * tRe - c * tIm) / abs2;
  const gain = bareTransmission(n, refType) * (1 + n);
  return { g1: (gain * qRe - (1 + n)) / Z0_OHM, g2: (gain * qIm) / Z0_OHM, magnitudeOnly: (gain / Math.sqrt(abs2) - (1 + n)) / Z0_OHM };
}

// Drude fit between the frequencies range[0] and range[1], taken 1 / (window length) apart: anything closer
// would not be an independent measurement. The noise of each point follows from the baseline before the
// pulse, which ends at `quietUntil`.
function fitFilm({ reference, sample, pulseTime, delay, window, quietUntil, range, n, refType }) {
  const spacing = 1 / (window.before + window.after);
  const freqs = [];
  for (let k = Math.ceil(range[0] / spacing - 1e-6); k * spacing <= range[1] + 1e-6; k++) if (k > 0) freqs.push(k * spacing);
  if (freqs.length < 6) return { error: 'Too few independent frequencies for the Drude fit — widen the fit range or lengthen the window.' };
  const R = windowedSpectrum(reference, pulseTime, window, freqs);
  const S = windowedSpectrum(sample, pulseTime + delay, window, freqs);
  const noiseKnown = noiseLevel(reference, quietUntil) > 0 && noiseLevel(sample, quietUntil) > 0;
  const noiseR = R.noiseGain * (noiseKnown ? noiseLevel(reference, quietUntil) : 1);
  const noiseS = S.noiseGain * (noiseKnown ? noiseLevel(sample, quietUntil) : 1);
  const points = freqs.map((f, k) => {
    const t = complexDivide(S.re[k], S.im[k], R.re[k], R.im[k]);
    const relativeNoise = Math.hypot(noiseR / Math.hypot(R.re[k], R.im[k]), noiseS / Math.hypot(S.re[k], S.im[k]));
    return { f, re: t.re, im: -t.im, sigma: (Math.hypot(t.re, t.im) * relativeNoise) / Math.SQRT2 };
  });
  const guesses = points.map(({ f, re, im }) => sheetConductance(f, re, im, delay, n, refType).magnitudeOnly);
  const fit = fitDrude({
    points, n, noiseKnown, A: bareTransmission(n, refType) * (1 + n),
    start: { G0: guesses.reduce((a, b) => a + b, 0) / guesses.length, delay },
  });
  if (!fit) return { error: 'The Drude fit did not converge — check the traces and the fit range.' };
  return { ...fit, from: freqs[0], to: freqs[freqs.length - 1], count: freqs.length };
}

// Returns sheet conductance G = σ1 + iσ2 (in S) per frequency, plus transmission and diagnostics.
// Method (matches the reference analysis notebook):
//   1. Pre-pulse baseline removed from each trace.
//   2. Main-pulse delay Δt of sample vs reference measured by cross-correlation.
//   3. Each trace windowed around its OWN pulse with a Tukey window of the same length
//      (the sample window is shifted by Δt), excluding the substrate echo.
//   4. Both spectra evaluated at the same frequencies from the traces' own time stamps (fourierSum), so
//      the scans may start at different times or use different steps. The phase of T = S/R is the delay.
//   5. The substrate delay is removed with e^{iωΔt}, using the measured Δt (delayMode 'measured',
//      default), (n−1)L/c from nominal values ('nominal'), or the Δt of a Drude fit ('fitted').
//      Measured is robust to errors in n and L, which otherwise create a spurious Im G that
//      grows linearly with frequency. It also removes the film's own phase shift, so σ2 comes out near
//      zero whatever the film; σ1 of metal films is hardly affected.
//      Fitted finds Δt together with G0 and τ (see drude.js), which keeps the film's own phase.
//   6. Magnitude-only G (ignores phase) as a cross-check, and water-masked band averages.
// refType 'substrate': reference is the bare substrate (Δt ≈ (n−1)ΔL/c for a thickness mismatch).
// refType 'air':       reference is an empty beam path (Δt ≈ (n−1)L/c).
export function extractConductivity(p) {
  const { refType, nSub: n, subThicknessUm, deltaLUm, zeroPadFactor, timeUnit, shadeThresholdDB } = p;
  const delayMode = ['nominal', 'fitted'].includes(p.delayMode) ? p.delayMode : 'measured';
  const window = {
    before: p.winBeforePs > 0 ? p.winBeforePs : 3.5,
    after: p.winAfterPs > 0 ? p.winAfterPs : 8,
    alpha: Number.isFinite(p.tukeyAlpha) ? p.tukeyAlpha : 0.3,
  };
  const band = [Number.isFinite(p.bandLo) ? p.bandLo : 0.3, Number.isFinite(p.bandHi) ? p.bandHi : 1.0];
  if (!(n >= 1)) return { error: 'Enter a substrate refractive index ≥ 1.' };
  if (refType === 'air' && delayMode === 'nominal' && !(subThicknessUm > 0)) return { error: 'Nominal delay correction with an air reference needs the substrate thickness.' };

  let reference = evenTrace(p.reference, timeUnit);
  let sample = evenTrace(p.sample, timeUnit);
  if (Math.min(reference.end, sample.end) - Math.max(reference.start, sample.start) < 16 * reference.dt) return { error: 'Sample and reference do not overlap enough in time.' };

  const average = reference.values.reduce((a, b) => a + b, 0) / reference.values.length;
  const pulseTime = reference.start + pulseIndex(reference.values.map((v) => v - average)) * reference.dt;
  const fits = (trace, centre) => centre - window.before > trace.start - trace.dt / 2 && centre + window.after < trace.end + trace.dt / 2;
  if (!fits(reference, pulseTime)) return { error: 'The window extends beyond the reference data — reduce "window before/after".' };
  reference = removeBaseline(reference, pulseTime - window.before);
  sample = removeBaseline(sample, pulseTime - window.before);

  const found = pulseDelay(reference, sample, pulseTime);
  if (!found) return { error: 'Could not measure the sample delay.' };
  const { delay: delayPs, corr: delayCorr } = found;
  if (!fits(sample, pulseTime + delayPs)) return { error: 'The window extends beyond the sample data — reduce "window before/after".' };

  // Same frequency spacing as a zero-padded FFT of the reference scan.
  const spacing = 1 / (nextPow2(reference.values.length * Math.max(1, zeroPadFactor || 1)) * reference.dt);
  const highest = 1 / (2 * Math.max(reference.dt, sample.dt));
  const freqs = Array.from({ length: Math.ceil(highest / spacing) - 1 }, (_, i) => (i + 1) * spacing);
  const R = windowedSpectrum(reference, pulseTime, window, freqs);
  const S = windowedSpectrum(sample, pulseTime + delayPs, window, freqs);
  const refDB = toDB(R.re.map((re, i) => Math.hypot(re, R.im[i])));
  const refPeakDB = refDB.reduce((a, b) => Math.max(a, b), -Infinity);
  const threshold = refPeakDB - (Number.isFinite(shadeThresholdDB) ? shadeThresholdDB : 20);

  const nominalDelay = ((n - 1) * (refType === 'air' ? subThicknessUm : (Number.isFinite(deltaLUm) ? deltaLUm : 0))) / C_UM_PER_PS;
  let fit = null;
  if (delayMode === 'fitted') {
    // Unless given, the range is the unbroken stretch around the reference's peak that is strong enough,
    // from 1.5 cycles per window upwards.
    const strongest = refDB.indexOf(refPeakDB);
    let from = strongest;
    let to = strongest;
    while (from > 0 && refDB[from - 1] >= threshold) from--;
    while (to < freqs.length - 1 && refDB[to + 1] >= threshold) to++;
    const range = [
      p.fitLo > 0 ? p.fitLo : Math.max(freqs[from], 1.5 / (window.before + window.after)),
      p.fitHi > 0 ? p.fitHi : freqs[to],
    ];
    fit = fitFilm({ reference, sample, pulseTime, delay: delayPs, window, quietUntil: pulseTime - window.before, range, n, refType });
    if (fit.error) return { error: fit.error };
  }
  const tauUsedPs = { measured: delayPs, nominal: nominalDelay, fitted: fit?.delay }[delayMode];

  const out = { freqs: [], Tre: [], Tim: [], Tmag: [], sig1: [], sig2: [], sigMag: [], unreliable: [] };
  const strength = [];
  freqs.forEach((f, k) => {
    const t = complexDivide(S.re[k], S.im[k], R.re[k], R.im[k]);
    const tRe = t.re;
    const tIm = -t.im; // into the e^{-iωt} physics convention
    if (!(tRe * tRe + tIm * tIm > 0)) return;
    const { g1, g2, magnitudeOnly } = sheetConductance(f, tRe, tIm, tauUsedPs, n, refType);
    out.freqs.push(f);
    out.Tre.push(tRe); out.Tim.push(tIm); out.Tmag.push(Math.hypot(tRe, tIm));
    out.sig1.push(g1); out.sig2.push(g2); out.sigMag.push(magnitudeOnly);
    out.unreliable.push(refDB[k] < threshold);
    strength.push(10 ** ((refDB[k] - refPeakDB) / 20));
  });
  if (out.freqs.length < 4) return { error: 'Not enough frequency points — widen the window.' };
  out.Tphase = continuousPhase(out.freqs, out.Tre, out.Tim.map((v) => -v), delayPs, strength).map((v) => -v);

  // Band averages (mean ± sd), water-vapor lines masked (±0.02 THz), unreliable bins excluded.
  const inBand = out.freqs.map((f, i) => f >= band[0] && f <= band[1] && !out.unreliable[i]
    && WATER_VAPOR_LINES.every((w) => Math.abs(f - w) > 0.02));
  const stats = (arr) => {
    const v = arr.filter((_, i) => inBand[i]);
    if (!v.length) return null;
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
    return { mean, sd, count: v.length };
  };
  out.bandStats = { band, sig1: stats(out.sig1), sig2: stats(out.sig2), sigMag: stats(out.sigMag) };

  out.delayPs = delayPs;
  out.delayCorr = delayCorr;
  out.tauUsedPs = tauUsedPs;
  out.delayMode = delayMode;
  if (fit) out.fit = fit;
  out.window = window;
  if (refType === 'air' && subThicknessUm > 0) out.impliedN = 1 + (C_UM_PER_PS * delayPs) / subThicknessUm;
  if (refType === 'substrate' && n > 1) out.impliedDeltaLUm = (C_UM_PER_PS * delayPs) / (n - 1);

  // Air reference: substrate echo in the sample gives n and d independently of the nominal values:
  // Δt = (n−1)d/c and τ_echo = 2nd/c (the echo is often inverted behind a metal film).
  if (refType === 'air' && delayPs > 0) {
    const { dt, start, values } = sample;
    const pulseAt = Math.round((pulseTime + delayPs - start) / dt);
    const from = Math.max(0, pulseAt - Math.round(2 / dt));
    const to = Math.min(values.length, pulseAt + Math.round(3 / dt));
    const nearest = Math.round(Math.max(window.after * 0.5, 3) / dt);
    const furthest = Math.min(values.length - to, Math.round(40 / dt));
    if (furthest > nearest) {
      const candidates = [1, -1].map((sign) => ({ sign, ...bestLag(values, values, from, to, nearest, furthest, sign) })).filter((c) => c.strength > 0);
      if (candidates.length) {
        const echo = candidates.reduce((a, b) => (b.strength > a.strength ? b : a));
        const spacingPs = echo.lag * dt;
        const A = (C_UM_PER_PS * spacingPs) / 2; // n·d in µm
        const B = C_UM_PER_PS * delayPs; // (n−1)·d in µm
        if (A > B && B > 0) out.echo = { spacingPs, corr: echo.corr, sign: echo.sign, n: A / (A - B), dUm: A - B };
      }
    }
  }
  return out;
}

// Substrate index from the main-pulse delay between a bare-substrate trace and an air trace:
// n = 1 + c·Δt/L. Δt comes from the cross-correlation peak (parabolically refined), which is
// far more robust than comparing pulse maxima.
export function estimateIndexFromDelay(substrate, air, thicknessUm, timeUnit) {
  if (!(thicknessUm > 0)) return { error: 'Enter the substrate thickness first.' };
  const rs = resampleOnCommonGrid(substrate, air);
  if (!rs) return { error: 'Substrate and air traces do not overlap in time.' };
  const { ya, yb, grid } = rs;
  const N = grid.length;
  const dt = grid[1] - grid[0];
  const maxLag = Math.floor(N / 2);
  let best = -Infinity, bestLag = 0;
  const corr = new Map();
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let acc = 0;
    const i0 = Math.max(0, lag), i1 = Math.min(N, N + lag);
    for (let i = i0; i < i1; i++) acc += ya[i] * yb[i - lag];
    corr.set(lag, acc);
    if (acc > best) { best = acc; bestLag = lag; }
  }
  let frac = 0;
  if (corr.has(bestLag - 1) && corr.has(bestLag + 1)) {
    const yl = corr.get(bestLag - 1), y0 = best, yr = corr.get(bestLag + 1);
    const d = yl - 2 * y0 + yr;
    if (d < 0) frac = Math.max(-1, Math.min(1, 0.5 * (yl - yr) / d));
  }
  const delayPs = (bestLag + frac) * dt * (UNIT_TO_PS[timeUnit] ?? 1);
  const n = 1 + (C_UM_PER_PS * delayPs) / thicknessUm;
  if (!(delayPs > 0)) return { error: 'The substrate pulse does not arrive after the air pulse — check the selected traces.' };
  return { n, delayPs };
}
