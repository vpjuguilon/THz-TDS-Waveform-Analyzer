import test from 'node:test';
import assert from 'node:assert/strict';
import { drudeConductance } from '../src/lib/drude.js';
import { extractConductivity } from '../src/lib/conductivity.js';
import { C_UM_PER_PS } from '../src/lib/units.js';
import { addNoise, closeTo, drude, mean, nearestIndex, sd, substrateTransmission, timeGrid, transmittedTrace } from './signals.js';

const n = 3.13; // MgO
const L = 500; // µm
const time = timeGrid(0, 0.05, 1000);
const air = transmittedTrace(time, 10, () => [1, 0]);
const bare = transmittedTrace(time, 10, substrateTransmission({ G: null, n, L }));
const peak = Math.max(...bare.amplitude.map(Math.abs));
const film = (G0, tau, dL) => transmittedTrace(time, 10, substrateTransmission({ G: drude(G0, tau), n, L: L + dL }));
const base = { nSub: n, subThicknessUm: L, zeroPadFactor: 1, timeUnit: 'ps', delayMode: 'fitted', refType: 'substrate' };
const mismatch = (fit) => (C_UM_PER_PS * fit.delay) / (n - 1); // µm
const noisyFits = (sample, noise, runs) => Array.from({ length: runs }, (_, s) => (
  extractConductivity({ ...base, sample: addNoise(sample, noise * peak, 100 + s), reference: addNoise(bare, noise * peak, 900 + s) }).fit
));

test('clean data give back G0, τ and the thickness mismatch, with either reference', () => {
  for (const [G0, tau, dL] of [[5e-3, 0.1, 3], [20e-3, 0.03, -4], [50e-3, 0.01, 2], [2e-3, 0.5, 0]]) {
    const sample = film(G0, tau, dL);
    for (const [refType, reference, thickness] of [['substrate', bare, dL], ['air', air, L + dL]]) {
      const { fit } = extractConductivity({ ...base, sample, reference, refType });
      const what = `${G0 * 1e3} mS, ${tau * 1e3} fs, ${dL} µm, ${refType}: `;
      assert.ok(closeTo(fit.G0 / G0, 1, 2e-3), `${what}G0 ${fit.G0 * 1e3} mS`);
      assert.ok(closeTo(fit.tau / tau, 1, 5e-3), `${what}τ ${fit.tau * 1e3} fs`);
      assert.ok(closeTo(mismatch(fit), thickness, 0.02), `${what}ΔL ${mismatch(fit)} µm`);
    }
  }
});

test('with noise the results scatter around the truth by as much as the errors say', () => {
  for (const [G0, tau, dL, noise] of [[20e-3, 0.03, 3, 1e-3], [5e-3, 0.1, -2, 3e-3]]) {
    const fits = noisyFits(film(G0, tau, dL), noise, 60);
    for (const [name, values, errors, truth] of [
      ['G0', fits.map((f) => f.G0), fits.map((f) => f.errors.G0), G0],
      ['τ', fits.map((f) => f.tau), fits.map((f) => f.errors.tau), tau],
      ['δ', fits.map((f) => f.delay), fits.map((f) => f.errors.delay), ((n - 1) * dL) / C_UM_PER_PS],
    ]) {
      assert.ok(Math.abs(mean(values) - truth) < (3.5 * sd(values)) / Math.sqrt(60), `${name}: ${mean(values)} vs ${truth}`);
      assert.ok(closeTo(mean(errors) / sd(values), 1, 0.25), `${name}: reported ${mean(errors)}, scatter ${sd(values)}`);
    }
    assert.ok(fits.every((f) => closeTo(f.misfit / f.noise, 1, 0.45))); // the misfit is noise
  }
});

test('a scattering time too short to see is reported as an upper limit', () => {
  const [G0, tau, dL] = [20e-3, 0.003, 3];
  const fits = noisyFits(film(G0, tau, dL), 1e-3, 60);
  const unresolved = fits.filter((f) => f.tauLimit !== undefined);
  assert.ok(unresolved.length >= 54, `${unresolved.length} of 60`);
  assert.ok(unresolved.filter((f) => f.tauLimit > tau).length >= 0.93 * unresolved.length);
  assert.ok(unresolved.every((f) => f.tauLimit < 0.02 && Number.isNaN(f.errors.tau)));
  const delay = ((n - 1) * dL) / C_UM_PER_PS;
  const covered = unresolved.filter((f) => delay > Math.min(...f.delayRange) - 2 * f.errors.delay && delay < Math.max(...f.delayRange) + 2 * f.errors.delay);
  assert.ok(covered.length >= 0.93 * unresolved.length, `delay covered in ${covered.length} of ${unresolved.length}`);
});

test('the fitted delay leaves the film its own phase', () => {
  const [G0, tau] = [10e-3, 0.08];
  const sample = film(G0, tau, 5);
  const sig2 = (delayMode) => { const r = extractConductivity({ ...base, delayMode, sample, reference: bare }); return r.sig2[nearestIndex(r.freqs, 1)]; };
  const expected = drudeConductance(G0, tau, 1).im;
  assert.ok(closeTo(sig2('fitted') / expected, 1, 0.02), `${sig2('fitted')} vs ${expected}`);
  assert.ok(Math.abs(sig2('measured') / expected) < 0.4); // what the fit is for
});

test('the fit keeps to a given range, and says so when that is too narrow', () => {
  const sample = film(20e-3, 0.05, 0);
  const { fit } = extractConductivity({ ...base, sample, reference: bare, fitLo: 0.5, fitHi: 1.8 });
  assert.ok(fit.from >= 0.5 && fit.to <= 1.8 && closeTo(fit.tau, 0.05, 1e-3));
  assert.match(extractConductivity({ ...base, sample, reference: bare, fitLo: 1, fitHi: 1.2 }).error, /fit range/);
});

test('without a baseline before the pulse the errors come from the misfit alone', () => {
  const cut = (trace) => ({ time: trace.time.slice(197), amplitude: trace.amplitude.slice(197) }); // starts 0.2 ps before the window
  const r = extractConductivity({ ...base, sample: cut(addNoise(film(20e-3, 0.05, 1), 1e-3 * peak, 1)), reference: cut(addNoise(bare, 1e-3 * peak, 2)) });
  assert.ok(Number.isNaN(r.fit.noise));
  assert.ok(closeTo(r.fit.tau, 0.05, 5 * r.fit.errors.tau) && r.fit.errors.tau < 0.005);
});
