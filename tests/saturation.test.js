import test from 'node:test';
import assert from 'node:assert/strict';
import { fitSaturationCurve } from '../src/lib/saturation.js';
import { closeTo } from './signals.js';

const model = (P, Amax, Psat) => P.map((p) => (Amax * p) / (p + Psat));
const relative = (value, expected, tolerance) => closeTo(value / expected, 1, tolerance);

test('exact data give back Amax and Psat, whatever the units', () => {
  const P = [10, 20, 30, 40, 50];
  for (const Amax of [5e-6, 5e-3, 5, 5e3]) for (const scale of [1e-3, 1, 1e3]) {
    const fit = fitSaturationCurve(P.map((p) => p * scale), model(P, Amax, 30));
    assert.ok(relative(fit.Amax, Amax, 1e-6) && relative(fit.Psat, 30 * scale, 1e-6), `Amax ${Amax}, power scale ${scale}`);
  }
});

test('noisy data give the least-squares answer found by scipy.optimize.least_squares', () => {
  const P = [10, 20, 30, 40, 50, 60, 70, 80];
  const A = [1.27, 1.96, 2.55, 2.81, 3.17, 3.29, 3.54, 3.61];
  const fit = fitSaturationCurve(P, A);
  assert.ok(relative(fit.Amax, 4.985803, 1e-5) && relative(fit.Psat, 29.801985, 1e-5), JSON.stringify(fit));
});

test('fewer than two usable points give no fit', () => {
  assert.equal(fitSaturationCurve([10], [1]), null);
  assert.equal(fitSaturationCurve([0, 0, 10], [0, 0, 1]), null);
});
