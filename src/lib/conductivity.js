// Thin-film conductivity from THz transmission (Conductivity tab).
// Physics sign convention: fields ~ e^{-iωt}, so a Drude metal has σ2 > 0. The FFT used here
// (mathjs, kernel e^{-iωt} with t as the sample index) returns the complex conjugate of that
// convention, so the measured ratio is conjugated before the formulas are applied.

import * as math from 'mathjs';
import { resampleOnCommonGrid } from './traces.js';
import { nextPow2, toDB, WATER_VAPOR_LINES } from './spectrum.js';
import { unwrapPhase } from './transfer.js';
import { UNIT_TO_PS } from './units.js';

// Thin-film (Tinkham) analysis of sample/reference transmission, main pulse only.
// Physics sign convention: fields ~ e^{-iωt}, so a Drude metal has σ2 > 0. The FFT used here
// (mathjs, kernel e^{-iωt} with t as the sample index) returns the complex conjugate of that
// convention, so the measured ratio is conjugated before the formulas are applied.
export const Z0_OHM = 376.730313668; // impedance of free space

export const C_UM_PER_PS = 299.792458; // speed of light in µm/ps

// Approximate THz refractive indices of common substrates (check literature for your wafer).
export const SUBSTRATE_PRESETS = [
  { label: 'High-resistivity Si (≈3.42)', n: 3.418 },
  { label: 'GaAs, semi-insulating (≈3.59)', n: 3.59 },
  { label: 'Sapphire, c-cut (≈3.07)', n: 3.07 },
  { label: 'MgO (≈3.13)', n: 3.13 },
  { label: 'Crystalline quartz, z-cut (≈2.11)', n: 2.11 },
  { label: 'Fused silica (≈1.95)', n: 1.95 },
];

// Tukey (tapered cosine) window, same definition as scipy.signal.windows.tukey(M, alpha).
export function tukeyWindow(M, alpha) {
  const w = new Array(M).fill(1);
  if (M < 2 || !(alpha > 0)) return w;
  const edge = (alpha * (M - 1)) / 2;
  for (let i = 0; i < M; i++) {
    if (i < edge) w[i] = 0.5 * (1 + Math.cos(Math.PI * (i / edge - 1)));
    else if (i > M - 1 - edge) w[i] = 0.5 * (1 + Math.cos(Math.PI * ((M - 1 - i) / edge - 1)));
  }
  return w;
}

// Best lag (in samples, sub-sample via parabolic refinement) maximizing the normalized
// correlation between a[segStart..segEnd) and b shifted by that lag (b later = positive lag).
// sign = -1 looks for an inverted copy (e.g. the substrate echo behind a metal film).
export function bestLag(a, b, segStart, segEnd, lagMin, lagMax, sign = 1) {
  let aa = 0;
  for (let i = segStart; i < segEnd; i++) aa += a[i] * a[i];
  const corrAt = (lag) => {
    let ab = 0, bb = 0;
    for (let i = segStart; i < segEnd; i++) {
      const j = i + lag;
      if (j < 0 || j >= b.length) return -Infinity;
      ab += a[i] * b[j]; bb += b[j] * b[j];
    }
    return bb > 0 && aa > 0 ? (sign * ab) / Math.sqrt(aa * bb) : -Infinity;
  };
  let best = -Infinity, bestL = null;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const c = corrAt(lag);
    if (c > best) { best = c; bestL = lag; }
  }
  if (bestL == null) return null;
  const yl = corrAt(bestL - 1), yr = corrAt(bestL + 1);
  let frac = 0;
  if (Number.isFinite(yl) && Number.isFinite(yr)) {
    const d = yl - 2 * best + yr;
    if (d < 0) frac = Math.max(-1, Math.min(1, (0.5 * (yl - yr)) / d));
  }
  return { lag: bestL + frac, corr: best };
}

// Returns sheet conductance G = σ1 + iσ2 (in S) per frequency, plus transmission and diagnostics.
// Method (matches the reference analysis notebook):
//   1. Both traces on one uniform time grid (shared time origin, so phase = relative delay).
//   2. Pre-pulse baseline removed from each trace.
//   3. Main-pulse delay Δt of sample vs reference measured by cross-correlation.
//   4. Each trace windowed around its OWN pulse with a Tukey window of the same length
//      (the sample window is shifted by Δt), excluding the substrate echo.
//   5. T = S/R; the substrate delay is removed with e^{iωΔt}, using the measured Δt
//      (delayMode 'measured', default) or (n−1)L/c from nominal values ('nominal').
//      Measured is robust to errors in n and L, which otherwise create a spurious Im G that
//      grows linearly with frequency. It assumes the film adds no delay of its own (true for
//      metallic films with nearly real G); for films with large σ2 use 'nominal' with accurate n, L.
//   6. Magnitude-only G (ignores phase) as a cross-check, and water-masked band averages.
// refType 'substrate': reference is the bare substrate (Δt ≈ (n−1)ΔL/c for a thickness mismatch).
// refType 'air':       reference is an empty beam path (Δt ≈ (n−1)L/c).
export function extractConductivity(p) {
  const { sample, reference, refType, nSub, subThicknessUm, deltaLUm, zeroPadFactor, timeUnit, shadeThresholdDB } = p;
  const delayMode = p.delayMode === 'nominal' ? 'nominal' : 'measured';
  const winBefore = Number.isFinite(p.winBeforePs) && p.winBeforePs > 0 ? p.winBeforePs : 3.5;
  const winAfter = Number.isFinite(p.winAfterPs) && p.winAfterPs > 0 ? p.winAfterPs : 8;
  const alpha = Number.isFinite(p.tukeyAlpha) ? p.tukeyAlpha : 0.3;
  const band = [Number.isFinite(p.bandLo) ? p.bandLo : 0.3, Number.isFinite(p.bandHi) ? p.bandHi : 1.0];
  if (!(nSub >= 1)) return { error: 'Enter a substrate refractive index ≥ 1.' };
  if (refType === 'air' && delayMode === 'nominal' && !(subThicknessUm > 0)) return { error: 'Nominal delay correction with an air reference needs the substrate thickness.' };

  const rs = resampleOnCommonGrid(sample, reference);
  if (!rs) return { error: 'Sample and reference do not overlap enough in time.' };
  const { grid } = rs;
  const N = grid.length;
  const toPs = UNIT_TO_PS[timeUnit] ?? 1;
  const dtPs = (grid[1] - grid[0]) * toPs;
  const nb = Math.round(winBefore / dtPs), na = Math.round(winAfter / dtPs);
  const M = nb + na;

  // Reference pulse position, then baseline from before the reference window.
  let refPk = 0;
  for (let i = 1; i < N; i++) if (Math.abs(rs.yb[i]) > Math.abs(rs.yb[refPk])) refPk = i;
  const refStart = refPk - nb;
  if (refStart < 0 || refPk + na > N) return { error: 'The window extends beyond the reference data — reduce "window before/after".' };
  const baseline = (y, upTo) => {
    const k = Math.max(0, Math.min(upTo, N));
    if (k < 5) return 0;
    let acc = 0;
    for (let i = 0; i < k; i++) acc += y[i];
    return acc / k;
  };
  const ref = rs.yb.map((v) => v - baseline(rs.yb, refStart));
  const samRaw = rs.ya.map((v) => v - baseline(rs.ya, refStart));

  // Measured main-pulse delay (sample later = positive), correlating within the reference window.
  const seg0 = Math.max(0, refPk - Math.round(3 / dtPs)), seg1 = Math.min(N, refPk + Math.round(3 / dtPs));
  const lagMax = Math.max(1, Math.min(N - seg1, Math.round(30 / dtPs)));
  const lagMin = -Math.min(seg0, Math.round(5 / dtPs));
  const d = bestLag(ref, samRaw, seg0, seg1, lagMin, lagMax);
  if (!d) return { error: 'Could not measure the sample delay.' };
  const delayPs = d.lag * dtPs;

  // Same-length Tukey windows, each centered on its own pulse.
  const samStart = Math.round(refPk + d.lag) - nb;
  if (samStart < 0 || samStart + M > N) return { error: 'The window extends beyond the sample data — reduce "window before/after".' };
  const sam = samRaw; // baseline already removed
  const tw = tukeyWindow(M, alpha);
  const P = nextPow2(N * Math.max(1, zeroPadFactor || 1));
  const bufR = new Array(P).fill(0), bufS = new Array(P).fill(0);
  for (let i = 0; i < M; i++) {
    bufR[refStart + i] = ref[refStart + i] * tw[i];
    bufS[samStart + i] = sam[samStart + i] * tw[i];
  }
  const R = math.fft(bufR), S = math.fft(bufS);
  const half = Math.floor(P / 2);
  const rMag = new Array(half);
  for (let k = 0; k < half; k++) rMag[k] = Math.hypot(R[k].re, R[k].im);
  const refDB = toDB(rMag);
  const refPeakDB = Math.max(...refDB.slice(1));
  const thr = Number.isFinite(shadeThresholdDB) ? shadeThresholdDB : 20;

  const n = nSub;
  const nominalTau = ((n - 1) * (refType === 'air' ? subThicknessUm : (Number.isFinite(deltaLUm) ? deltaLUm : 0))) / C_UM_PER_PS;
  const tau = delayMode === 'measured' ? delayPs : nominalTau;

  const out = { freqs: [], Tre: [], Tim: [], Tmag: [], Tphase: [], sig1: [], sig2: [], sigMag: [], unreliable: [] };
  for (let k = 1; k < half; k++) {
    const f = k / (P * dtPs);
    const rr = R[k].re, ri = R[k].im, sr = S[k].re, si = S[k].im;
    const den = rr * rr + ri * ri;
    if (!(den > 0)) continue;
    // FFT ratio, conjugated into the e^{-iωt} physics convention.
    const tRe = (sr * rr + si * ri) / den;
    const tIm = -((si * rr - sr * ri) / den);
    const tMag2 = tRe * tRe + tIm * tIm;
    if (!(tMag2 > 0)) continue;
    const invRe = tRe / tMag2, invIm = -tIm / tMag2; // 1/T
    const phi = 2 * Math.PI * f * tau;
    const eRe = Math.cos(phi), eIm = Math.sin(phi);
    const qRe = eRe * invRe - eIm * invIm; // e^{iωΔt}/T
    const qIm = eRe * invIm + eIm * invRe;
    const tAbs = Math.sqrt(tMag2);
    let s1, s2, sm;
    if (refType === 'air') {
      const a = (4 * n) / (n + 1);
      s1 = (a * qRe - (1 + n)) / Z0_OHM;
      s2 = (a * qIm) / Z0_OHM;
      sm = (a / tAbs - (1 + n)) / Z0_OHM;
    } else {
      s1 = ((1 + n) * (qRe - 1)) / Z0_OHM;
      s2 = ((1 + n) * qIm) / Z0_OHM;
      sm = ((1 + n) * (1 / tAbs - 1)) / Z0_OHM;
    }
    out.freqs.push(f);
    out.Tre.push(tRe); out.Tim.push(tIm); out.Tmag.push(tAbs);
    out.Tphase.push(Math.atan2(tIm, tRe));
    out.sig1.push(s1); out.sig2.push(s2); out.sigMag.push(sm);
    out.unreliable.push(refDB[k] < refPeakDB - thr);
  }
  if (out.freqs.length < 4) return { error: 'Not enough frequency points — widen the window.' };
  out.Tphase = unwrapPhase(out.Tphase);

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
  out.delayCorr = d.corr;
  out.tauUsedPs = tau;
  out.delayMode = delayMode;
  out.window = { before: nb * dtPs, after: na * dtPs };
  if (refType === 'air' && subThicknessUm > 0) out.impliedN = 1 + (C_UM_PER_PS * delayPs) / subThicknessUm;
  if (refType === 'substrate' && n > 1) out.impliedDeltaLUm = (C_UM_PER_PS * delayPs) / (n - 1);

  // Air reference: substrate echo in the sample gives n and d independently of the nominal values:
  // Δt = (n−1)d/c and τ_echo = 2nd/c (the echo is often inverted behind a metal film).
  if (refType === 'air' && delayPs > 0) {
    const sPk = Math.round(refPk + d.lag);
    const e0 = Math.max(0, sPk - Math.round(2 / dtPs)), e1 = Math.min(N, sPk + Math.round(3 / dtPs));
    const eMin = Math.round(Math.max(winAfter * 0.5, 3) / dtPs), eMax = Math.min(N - e1, Math.round(40 / dtPs));
    if (eMax > eMin) {
      const cands = [1, -1].map((sg) => ({ sg, r: bestLag(samRaw, samRaw, e0, e1, eMin, eMax, sg) })).filter((c) => c.r);
      if (cands.length) {
        const bestE = cands.reduce((a, b) => (b.r.corr > a.r.corr ? b : a));
        const echoPs = bestE.r.lag * dtPs;
        const A = (C_UM_PER_PS * echoPs) / 2, B = C_UM_PER_PS * delayPs; // n·d and (n−1)·d in µm
        if (A > B && B > 0) out.echo = { spacingPs: echoPs, corr: bestE.r.corr, sign: bestE.sg, n: A / (A - B), dUm: A - B };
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
