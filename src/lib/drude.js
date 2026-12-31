// Drude fit of a thin film on a substrate, together with the substrate delay (Conductivity tab).
//
//   T(ω) = A · e^{iωδ} / (1 + n + Z0·G(ω)),   G(ω) = G0 / (1 − iωτ)
//
// δ is the extra delay of the sample, for instance from a thicker piece of substrate. It has to be
// fitted along with τ: for small ωτ the film's own phase shift looks just like a delay, so removing a
// delay first, by whatever method, takes part of the film's response with it.
// Conductances in S, times in ps, frequencies in THz, fields ~ e^{-iωt}.

import { Z0_OHM } from './units.js';

const SCAN_TAUS = [0.002, 0.005, 0.01, 0.02, 0.04, 0.08, 0.15, 0.3, 0.6, 1.2]; // ps

// Sheet conductance of a Drude film at frequency f, as { re, im }.
export function drudeConductance(G0, tau, f) {
  const x = 2 * Math.PI * f * tau;
  return { re: G0 / (1 + x * x), im: (G0 * x) / (1 + x * x) };
}

const times = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
const over = (a, b) => {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};

// Model transmission, and its derivatives with respect to G0, τ and δ.
function transmission(f, [G0, tau, delay], n, A) {
  const w = 2 * Math.PI * f;
  const g = drudeConductance(1, tau, f); // 1 / (1 − iωτ)
  const D = { re: 1 + n + Z0_OHM * G0 * g.re, im: Z0_OHM * G0 * g.im };
  const T = over({ re: A * Math.cos(w * delay), im: A * Math.sin(w * delay) }, D);
  const byG = over({ re: -Z0_OHM * T.re, im: -Z0_OHM * T.im }, D);
  const gSlope = times({ re: 0, im: w * G0 }, times(g, g)); // d(G0·g)/dτ = G0·iω·g²
  return { T, slopes: [times(byG, g), times(byG, gSlope), { re: -w * T.im, im: w * T.re }] };
}

// Solves a small linear system by elimination; null if it is singular.
function solve(matrix, vector) {
  const rows = matrix.map((row, i) => [...row, vector[i]]);
  const size = rows.length;
  for (let k = 0; k < size; k++) {
    let pivot = k;
    for (let i = k + 1; i < size; i++) if (Math.abs(rows[i][k]) > Math.abs(rows[pivot][k])) pivot = i;
    [rows[k], rows[pivot]] = [rows[pivot], rows[k]];
    if (!(Math.abs(rows[k][k]) > 0)) return null;
    for (let i = 0; i < size; i++) {
      if (i === k) continue;
      const factor = rows[i][k] / rows[k][k];
      for (let j = k; j <= size; j++) rows[i][j] -= factor * rows[k][j];
    }
  }
  return rows.map((row, i) => row[size] / row[i]);
}

// Least squares by Levenberg-Marquardt. `evaluate(p)` returns { chi2, JTJ, JTr }.
function minimise(evaluate, start) {
  let best = { p: start, ...evaluate(start) };
  let damping = 1e-3;
  for (let i = 0; i < 300 && damping < 1e12; i++) {
    const damped = best.JTJ.map((row, j) => row.map((v, k) => (j === k ? v * (1 + damping) : v)));
    const step = solve(damped, best.JTr);
    const p = step && best.p.map((v, j) => v - step[j]);
    const next = p && evaluate(p);
    if (!next || !(next.chi2 < best.chi2)) { damping *= 10; continue; }
    const improvement = best.chi2 - next.chi2;
    best = { p, ...next };
    damping /= 10;
    if (improvement < 1e-10 * next.chi2) break;
  }
  return best;
}

// Fits G0, τ ≥ 0 and δ to a measured transmission.
//   points   { f, re, im, sigma }: transmission, and the noise of its real and of its imaginary part
//   A        1 + n with a bare substrate as reference, 4n / (n + 1) with air
//   start    { G0, delay }: first guesses
//   noiseKnown  false if `sigma` only has the right proportions, not the right size
//
// `errors` are standard deviations. If the data miss the model by more than their noise, the errors are
// scaled up to match; they never cover systematic errors such as a wrong n.
//
// Near τ = 0 a scattering time and a delay have the same effect to first order, so a short τ can't be told
// from zero. If τ = 0 fits within two standard deviations, `tauLimit` is the longest τ that still does
// (95% confidence) and `delayRange` holds the delays that go with τ = 0 and with that limit.
export function fitDrude({ points, n, A, start, noiseKnown }) {
  const evaluate = (p) => {
    let chi2 = 0;
    const JTJ = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const JTr = [0, 0, 0];
    points.forEach(({ f, re, im, sigma }) => {
      const { T, slopes } = transmission(f, p, n, A);
      const r = { re: (T.re - re) / sigma, im: (T.im - im) / sigma };
      chi2 += r.re * r.re + r.im * r.im;
      slopes.forEach((a, j) => {
        JTr[j] += (a.re * r.re + a.im * r.im) / sigma;
        slopes.forEach((b, k) => { JTJ[j][k] += (a.re * b.re + a.im * b.im) / (sigma * sigma); });
      });
    });
    return { chi2, JTJ, JTr };
  };
  // Best G0 and δ for a fixed τ, starting from those of a nearby fit.
  const fitAt = (tau, near) => {
    const { p, chi2, JTJ } = minimise(([G0, delay]) => {
      const all = evaluate([G0, tau, delay]);
      return { chi2: all.chi2, JTJ: [0, 2].map((j) => [0, 2].map((k) => all.JTJ[j][k])), JTr: [all.JTr[0], all.JTr[2]] };
    }, [near.p[0], near.p[2]]);
    return { p: [p[0], tau, p[1]], chi2, JTJ };
  };

  // Scan τ upwards, each step starting from the last, then let all three go from the best one.
  const atZero = fitAt(0, { p: [start.G0, 0, start.delay] });
  const scan = [];
  SCAN_TAUS.forEach((tau) => scan.push(fitAt(tau, scan[scan.length - 1] || atZero)));
  const free = minimise(evaluate, scan.reduce((a, b) => (b.chi2 < a.chi2 ? b : a)).p);
  const best = free.p[1] > 0 && free.chi2 < atZero.chi2 ? free : atZero;
  if (!best.p.every(Number.isFinite)) return null;

  const excess = best.chi2 / (2 * points.length - 3); // 1 when the misfit is all noise
  const scale = noiseKnown ? Math.max(1, excess) : excess;
  const resolved = atZero.chi2 - best.chi2 > 4 * scale;
  const { JTJ } = resolved ? best : fitAt(best.p[1], best);
  const errorOf = (j) => Math.sqrt((solve(JTJ, JTJ.map((_, k) => (k === j ? 1 : 0)))?.[j] ?? NaN) * scale);
  const result = { G0: best.p[0], tau: best.p[1], delay: best.p[2], errors: { G0: errorOf(0), tau: resolved ? errorOf(1) : NaN, delay: errorOf(resolved ? 2 : 1) } };
  if (!resolved) {
    const allowed = best.chi2 + 4 * scale;
    let below = best;
    let above = fitAt(Math.max(2 * best.p[1], 0.001), best);
    while (above.chi2 < allowed && above.p[1] < 10) { below = above; above = fitAt(2 * above.p[1], above); }
    for (let i = 0; i < 20; i++) {
      const middle = fitAt((below.p[1] + above.p[1]) / 2, below);
      if (middle.chi2 < allowed) below = middle; else above = middle;
    }
    Object.assign(result, { tauLimit: above.p[1], delayRange: [atZero.p[2], above.p[2]] });
    // G0 also depends on which τ is right; the limit is two standard deviations away.
    result.errors.G0 = Math.hypot(result.errors.G0, (above.p[0] - best.p[0]) / 2);
  }

  // Typical distance between data and model, and what noise alone would give, both relative to |T|.
  const rms = (values) => Math.sqrt(values.reduce((a, b) => a + b, 0) / values.length);
  const misfit = rms(points.map(({ f, re, im }) => {
    const { T } = transmission(f, best.p, n, A);
    return ((T.re - re) ** 2 + (T.im - im) ** 2) / (re * re + im * im);
  }));
  const noise = noiseKnown ? rms(points.map(({ re, im, sigma }) => (2 * sigma * sigma) / (re * re + im * im))) : NaN;
  return { ...result, misfit, noise };
}
