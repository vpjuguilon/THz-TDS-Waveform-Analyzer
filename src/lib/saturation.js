// Power-dependence tables and the saturation fit (Power Fit tab).

import { emptyPowerRows, newPowerDataset } from './defaults.js';
import { roundSig } from './format.js';
import { toNumber } from './units.js';

// Fits amplitude(P) = Amax * P / (P + Psat) via damped Gauss-Newton (Levenberg-Marquardt style).
// Only 2 free parameters, so a hand-rolled solver is simple and fast enough for this data size.
//
// The fit runs on data normalized to order 1 (x / max(x), y / max(y)) and the parameters are
// rescaled afterwards. This makes the solver scale-invariant: its internal thresholds (singular
// determinant, convergence) are absolute numbers, which previously caused the solver to abort on
// its first iteration whenever the data were far from order 1 — e.g. small lock-in amplitudes
// (~1e-4) plotted against power in mW — silently returning the initial guess (Psat = median power)
// instead of a real fit. Whether it failed depended on the axis units, which is why the fit
// appeared to work in fluence mode but not in power mode.
export function fitSaturationCurve(powers, amps) {
  const raw = powers.map((p, i) => ({ p, a: amps[i] })).filter((pt) => Number.isFinite(pt.p) && Number.isFinite(pt.a) && pt.p > 0);
  if (raw.length < 2) return null;

  const xScale = Math.max(...raw.map((pt) => pt.p));
  const yScale = Math.max(...raw.map((pt) => Math.abs(pt.a))) || 1;
  if (!(xScale > 0) || !(yScale > 0)) return null;
  const pts = raw.map((pt) => ({ p: pt.p / xScale, a: pt.a / yScale }));

  let Amax = Math.max(...pts.map((pt) => pt.a)) * 1.3 || 1;
  const sortedP = [...pts.map((pt) => pt.p)].sort((a, b) => a - b);
  let Psat = sortedP[Math.floor(sortedP.length / 2)] || 1;
  if (!(Psat > 0)) Psat = 1;

  let lambda = 1e-3;
  let prevSSE = Infinity;

  for (let iter = 0; iter < 500; iter++) {
    let JTJ00 = 0, JTJ01 = 0, JTJ11 = 0, JTr0 = 0, JTr1 = 0, sse = 0;
    for (const { p, a } of pts) {
      const denom = p + Psat;
      const model = (Amax * p) / denom;
      const r = model - a;
      const dAmax = p / denom;
      const dPsat = -(Amax * p) / (denom * denom);
      JTJ00 += dAmax * dAmax;
      JTJ01 += dAmax * dPsat;
      JTJ11 += dPsat * dPsat;
      JTr0 += dAmax * r;
      JTr1 += dPsat * r;
      sse += r * r;
    }
    const a00 = JTJ00 * (1 + lambda);
    const a11 = JTJ11 * (1 + lambda);
    const det = a00 * a11 - JTJ01 * JTJ01;
    // Relative singularity test (scale-free), not an absolute cutoff.
    if (!(Math.abs(det) > 1e-14 * Math.abs(a00 * a11))) { lambda *= 3; if (lambda > 1e8) break; continue; }
    const deltaAmax = (-JTr0 * a11 + JTr1 * JTJ01) / det;
    const deltaPsat = (-a00 * JTr1 + JTJ01 * JTr0) / det;
    const nextAmax = Amax + deltaAmax;
    const nextPsat = Psat + deltaPsat > 0 ? Psat + deltaPsat : Psat * 0.5;

    let nextSSE = 0;
    for (const { p, a } of pts) {
      const model = (nextAmax * p) / (p + nextPsat);
      nextSSE += (model - a) * (model - a);
    }
    if (Number.isFinite(nextSSE) && nextSSE < sse) {
      Amax = nextAmax;
      Psat = nextPsat;
      lambda = Math.max(lambda * 0.6, 1e-8);
      // Relative convergence: stop once an accepted step improves SSE by < 1e-12 of its value.
      if (Math.abs(prevSSE - nextSSE) <= 1e-12 * Math.max(nextSSE, 1e-30)) { prevSSE = nextSSE; break; }
      prevSSE = nextSSE;
    } else {
      lambda *= 3;
      if (lambda > 1e8) break;
    }
  }

  if (!Number.isFinite(Amax) || !Number.isFinite(Psat) || Psat <= 0) return null;
  return { Amax: Amax * yScale, Psat: Psat * xScale };
}

// Changes how many rows or datasets are shown. Whatever is beyond the new count is hidden, not deleted:
// typing 12 passes through 1, which used to wipe every row but the first.
export function resizePower(power, { numPowers = power.numPowers, numDatasets = power.numDatasets }) {
  const datasets = power.datasets.map((d) => ({ ...d, rows: [...d.rows, ...emptyPowerRows(Math.max(0, numPowers - d.rows.length))] }));
  while (datasets.length < numDatasets) datasets.push(newPowerDataset(datasets.length, numPowers));
  return { ...power, numPowers, numDatasets, datasets };
}

// The datasets and rows that the current counts leave visible.
export const shownDatasets = ({ numPowers, numDatasets, datasets }) => (
  datasets.slice(0, numDatasets).map((d) => ({ ...d, rows: d.rows.slice(0, numPowers) }))
);

// Pump fluence per pulse, averaged over the spot: F [mJ/cm^2] = 400 * P[mW] / (pi * f_rep[MHz] * d[um]^2).
// NaN if a laser setting is missing, so an incomplete panel can't produce a wrong fluence.
export function fluence(powerMw, { repRate, spotDiameter }) {
  const rep = toNumber(repRate);
  const d = toNumber(spotDiameter);
  if (!Number.isFinite(powerMw) || !(rep > 0) || !(d > 0)) return NaN;
  return (400 * powerMw) / (Math.PI * rep * d * d);
}

// Peak-to-peak amplitude of a table row, or NaN if min or max is not filled in.
export const peakToPeak = (row) => toNumber(row.max) - toNumber(row.min);

// Complete rows as { x, y } points; `toX` converts power to the plotted unit.
export function powerPoints(rows, toX = (mw) => mw) {
  return rows
    .map((row) => ({ x: toX(toNumber(row.power)), y: peakToPeak(row) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

// Rows of the exported CSV. Every dataset gets its own power and fluence columns, because datasets need
// not share the same powers.
export function powerCsvRows(datasets, laser, amplitudeLabel) {
  const header = datasets.flatMap((d) => [`${d.name}: Power (mW)`, `${d.name}: Fluence (mJ/cm2)`, `${d.name}: Peak-to-peak (${amplitudeLabel})`]);
  const cell = (v) => (Number.isFinite(v) ? roundSig(v) : '');
  const count = Math.max(...datasets.map((d) => d.rows.length));
  const body = Array.from({ length: count }, (_, i) => datasets.flatMap((d) => {
    const row = d.rows[i] || {};
    const power = toNumber(row.power);
    return [cell(power), cell(fluence(power, laser)), cell(peakToPeak(row))];
  }));
  return [header, ...body];
}
