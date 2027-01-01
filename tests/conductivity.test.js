import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateIndexFromDelay, extractConductivity, tukeyWeight } from '../src/lib/conductivity.js';
import { C_UM_PER_PS, Z0_OHM } from '../src/lib/units.js';
import { addNoise, closeTo, drude, nearestIndex, substrateTransmission, timeGrid, transmittedTrace } from './signals.js';

const n = 3.13; // MgO
const L = 500; // µm
const time = timeGrid(0, 0.05, 1000);
const air = transmittedTrace(time, 10, () => [1, 0]);
const bare = transmittedTrace(time, 10, substrateTransmission({ G: null, n, L }));
const film = (G, dL = 0, t = time) => transmittedTrace(t, 10, substrateTransmission({ G, n, L: L + dL }));
const base = { nSub: n, subThicknessUm: L, deltaLUm: 0, zeroPadFactor: 4, timeUnit: 'ps' };
const at = (result, key, f) => result[key][nearestIndex(result.freqs, f)];

test('nominal delay recovers both parts of a Drude film, with either reference', () => {
  const G = drude(5e-3, 0.1); // 5 mS, 100 fs
  const sample = film(G);
  for (const [refType, reference] of [['substrate', bare], ['air', air]]) {
    const r = extractConductivity({ ...base, sample, reference, refType, delayMode: 'nominal' });
    for (const f of [0.3, 0.5, 1, 1.5, 2]) {
      const [g1, g2] = G(r.freqs[nearestIndex(r.freqs, f)]);
      assert.ok(closeTo(at(r, 'sig1', f), g1, 5e-5), `${refType} σ1 at ${f} THz: ${at(r, 'sig1', f)} vs ${g1}`);
      assert.ok(closeTo(at(r, 'sig2', f), g2, 5e-5), `${refType} σ2 at ${f} THz: ${at(r, 'sig2', f)} vs ${g2}`);
    }
  }
});

test('measured delay gives σ1 of metal films within 1%, even with an unknown thickness mismatch', () => {
  for (const G0 of [10e-3, 20e-3, 50e-3]) for (const dL of [-4, 0, 3]) {
    const r = extractConductivity({ ...base, sample: addNoise(film(drude(G0, 0.01), dL), 3e-4, 7), reference: addNoise(bare, 3e-4, 8), refType: 'substrate', delayMode: 'measured' });
    assert.ok(closeTo(r.bandStats.sig1.mean / G0, 1, 0.01), `${G0 * 1e3} mS, ΔL ${dL} µm: ${r.bandStats.sig1.mean * 1e3}`);
    // This mode counts the film's own phase shift as thickness: 0.7 µm (10 mS) to 1.2 µm (50 mS) here.
    assert.ok(closeTo(r.impliedDeltaLUm, dL, 1.5), `ΔL ${r.impliedDeltaLUm}`);
  }
});

test('substrate index from the pulse delay, with and without a baseline offset', () => {
  for (const offset of [0, 0.03]) {
    const shift = (t) => ({ time: t.time, amplitude: t.amplitude.map((v) => v + offset) });
    const r = estimateIndexFromDelay(shift(bare), shift(air), L, 'ps');
    assert.ok(closeTo(r.n, n, 0.002) && closeTo(r.delayPs, ((n - 1) * L) / C_UM_PER_PS, 0.004), `n = ${r.n}`);
  }
});

test('the substrate echo is never mistaken for the pulse', () => {
  // Below G = (n-1)/Z0 (5.7 mS on MgO) the echo is an upright copy of the pulse, the case that used to fail.
  assert.ok(closeTo((n - 1) / Z0_OHM, 5.65e-3, 1e-4));
  for (const G0 of [2e-4, 1e-3, 3e-3, 5e-3]) for (const dL of [-7, -3, 1.5, 5, 9]) for (const noise of [0, 6e-4]) {
    const r = extractConductivity({ ...base, zeroPadFactor: 1, sample: addNoise(film(drude(G0, 0.005), dL), noise, 3), reference: addNoise(bare, noise, 4), refType: 'substrate', delayMode: 'measured' });
    assert.ok(closeTo(r.delayPs, ((n - 1) * dL) / C_UM_PER_PS, 0.02), `${G0 * 1e3} mS, ΔL ${dL}: delay ${r.delayPs} ps`);
    assert.ok(closeTo(r.bandStats.sig1.mean, G0, 1.5e-4), `${G0 * 1e3} mS, ΔL ${dL}: ${r.bandStats.sig1.mean * 1e3} mS`);
  }
});

test('scans on different time grids give the same conductance', () => {
  const G = drude(5e-3, 0.05);
  for (const [name, t] of [['half a step off', timeGrid(0.025, 0.05, 1000)], ['starts 3 ps later', timeGrid(3, 0.05, 1000)], ['twice the step', timeGrid(0, 0.1, 500)], ['another step', timeGrid(1, 0.0333, 1200)]]) {
    const r = extractConductivity({ ...base, sample: film(G, 0, t), reference: bare, refType: 'substrate', delayMode: 'nominal' });
    for (const f of [0.5, 1, 2]) {
      const [g1, g2] = G(r.freqs[nearestIndex(r.freqs, f)]);
      assert.ok(closeTo(at(r, 'sig1', f), g1, 5e-5) && closeTo(at(r, 'sig2', f), g2, 5e-5), `${name}, ${f} THz: ${at(r, 'sig1', f)}, ${at(r, 'sig2', f)}`);
    }
  }
});

test('the phase of T is the substrate delay, without stray multiples of 2π', () => {
  const r = extractConductivity({ ...base, sample: addNoise(film(drude(20e-3, 0.005)), 1e-3, 5), reference: addNoise(air, 1e-3, 6), refType: 'air', delayMode: 'measured' });
  const delay = ((n - 1) * L) / C_UM_PER_PS;
  for (const f of [0.5, 1, 1.5]) assert.ok(closeTo(at(r, 'Tphase', f), 2 * Math.PI * r.freqs[nearestIndex(r.freqs, f)] * delay, 0.1));
});

test('the echo behind a metal film gives the substrate index and thickness', () => {
  const r = extractConductivity({ ...base, sample: addNoise(film(drude(30e-3, 0.005)), 3e-4, 1), reference: addNoise(air, 3e-4, 2), refType: 'air', delayMode: 'measured' });
  assert.equal(r.echo.sign, -1);
  assert.ok(closeTo(r.echo.n, n, 0.02) && closeTo(r.echo.dUm, L, 5), `n ${r.echo.n}, d ${r.echo.dUm}`);
});

test('Tukey window has the same values as scipy.signal.windows.tukey(11, 0.3)', () => {
  [0, 0.75, 1, 1, 1, 1, 1, 1, 1, 0.75, 0].forEach((v, i) => assert.ok(closeTo(tukeyWeight(i / 10, 0.3), v, 1e-12)));
});
