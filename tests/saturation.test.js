import test from 'node:test';
import assert from 'node:assert/strict';
import { fitSaturationCurve, fluence, powerCsvRows, powerPoints, resizePower, shownDatasets } from '../src/lib/saturation.js';
import { defaultPower } from '../src/lib/defaults.js';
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

const row = (power, amplitude) => ({ power: String(power), min: String(-amplitude / 2), max: String(amplitude / 2) });
const fitRows = (rows) => { const pts = powerPoints(rows); return fitSaturationCurve(pts.map((p) => p.x), pts.map((p) => p.y)); };

test('rows that are not filled in are left out of the plot and the fit', () => {
  const rows = [10, 20, 30, 40].map((p) => row(p, (5 * p) / (p + 30)));
  const unfinished = [{ power: '50', min: '', max: '' }, { power: '60', min: '', max: '1.5' }, { power: '', min: '', max: '' }, { power: 'n/a', min: '0', max: '1' }];
  assert.equal(powerPoints([...rows, ...unfinished]).length, 4);
  assert.ok(relative(fitRows([...rows, ...unfinished]).Psat, 30, 1e-5)); // blanks used to count as 0 and gave 1.4
  assert.deepEqual(powerPoints([{ power: '0', min: '0', max: '0' }]), [{ x: 0, y: 0 }]); // a typed zero still counts
});

test('the exported table pairs each dataset with its own powers', () => {
  const datasets = [{ name: 'A', rows: [row(10, 1), row(20, 2)] }, { name: 'B', rows: [row(5, 3), { power: '15', min: '', max: '' }] }];
  const [header, first, second] = powerCsvRows(datasets, { repRate: 1, spotDiameter: 150 }, 'µV');
  assert.deepEqual(header.slice(3), ['B: Power (mW)', 'B: Fluence (mJ/cm2)', 'B: Peak-to-peak (µV)']);
  assert.equal(first[3], 5);
  assert.equal(first[5], 3);
  assert.deepEqual([second[3], second[5]], [15, '']);
});

test('fluence: 100 mW at 80 MHz in a 100 µm spot is 0.0159 mJ/cm²', () => {
  const byHand = (0.1 / 80e6) * 1e3 / (Math.PI * 0.005 ** 2); // pulse energy (mJ) over spot area (cm²)
  assert.ok(relative(fluence(100, { repRate: 80, spotDiameter: 100 }), byHand, 1e-9));
  assert.ok(relative(fluence(100, { repRate: '80', spotDiameter: '100' }), byHand, 1e-9)); // as typed
  assert.ok(Number.isNaN(fluence(100, { repRate: '', spotDiameter: 100 })));
});

test('typing a new number of rows or datasets keeps what was filled in', () => {
  const power = defaultPower();
  power.datasets[0].rows = [10, 20, 30, 40, 50].map((p) => row(p, p));
  const typed = [1, 12].reduce((state, numPowers) => resizePower(state, { numPowers }), power); // "1", then "12"
  assert.deepEqual(shownDatasets(typed)[0].rows.map((r) => r.power), ['10', '20', '30', '40', '50', '', '', '', '', '', '', '']);
  assert.equal(shownDatasets(resizePower(typed, { numPowers: 2 }))[0].rows.length, 2);

  let several = resizePower(typed, { numDatasets: 3 });
  several.datasets[2].rows[0] = row(77, 1);
  several = [1, 10].reduce((state, numDatasets) => resizePower(state, { numDatasets }), several);
  assert.equal(shownDatasets(several).length, 10);
  assert.equal(shownDatasets(several)[2].rows[0].power, '77');
  assert.ok(shownDatasets(several).every((d) => d.rows.length === 12));
});
