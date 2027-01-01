import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSession, readSession } from '../src/lib/session.js';
import { DEFAULT_SETTINGS, defaultPower, newConductivityCard, newConvolutionCard, newDataset, newMathCard } from '../src/lib/defaults.js';

const trace = (name) => newDataset(0, { name, time: [0, 0.05, 0.1], amplitude: [1e-6, 3e-6, 2e-6] });

function example() {
  const datasets = [trace('reference'), trace('sample')];
  const ratio = newConvolutionCard(0, { sourceAId: datasets[1].id, sourceBId: datasets[0].id, shadeThresholdDB: '35' });
  const chained = newConvolutionCard(1, { operation: 'convolve', sourceAId: ratio.id, sourceBId: datasets[0].id });
  return {
    name: 'run 12', datasets,
    settings: { ...DEFAULT_SETTINGS, zeroPadFactor: 4, ampUnit: 'uV', freqScale: 'linear', marginDB: 12 },
    views: { time: { x: [1, 2], y: null, mode: 'pan' }, freq: { x: [0.2, 3], y: [0, 5] }, [ratio.id]: { x: [0, 1] } },
    snapshots: [{ id: 's', time: 0.05, entries: [{ id: datasets[0].id, name: 'reference', color: '#000000', value: 3e-6 }] }],
    power: { ...defaultPower(), xUnit: 'fluence', showFit: false, repRate: '1', spotDiameter: '150' },
    convolutionCards: [ratio, chained],
    mathCards: [newMathCard(0, { operation: 'flip', sourceAId: datasets[1].id, showInputs: false })],
    conductivityCards: [newConductivityCard(0, { sampleId: datasets[1].id, refId: datasets[0].id, nSub: '3.13', delayMode: 'fitted', fitHi: '2.2', outUnit: 'bulk', filmThicknessNm: '20' })],
    signConvention: 'numpy',
  };
}

const reload = (state) => readSession(JSON.parse(JSON.stringify(buildSession(state))));
const withoutIds = ({ id, sourceAId, sourceBId, sampleId, refId, idxSubId, idxAirId, ...rest }) => rest;

test('a saved session comes back complete, with cards pointing at the same sources', () => {
  const saved = example();
  const loaded = reload(saved);
  assert.equal(loaded.name, 'run 12');
  assert.deepEqual(loaded.datasets.map(withoutIds), saved.datasets.map(withoutIds));
  assert.deepEqual(loaded.settings, saved.settings);
  assert.deepEqual(loaded.views, { time: { x: [1, 2], y: null }, freq: { x: [0.2, 3], y: [0, 5] } });
  assert.deepEqual(loaded.snapshots, saved.snapshots);
  assert.deepEqual({ ...loaded.power, datasets: loaded.power.datasets.map(withoutIds) }, { ...saved.power, datasets: saved.power.datasets.map(withoutIds) });
  for (const kind of ['convolutionCards', 'mathCards', 'conductivityCards']) assert.deepEqual(loaded[kind].map(withoutIds), saved[kind].map(withoutIds));
  assert.equal(loaded.signConvention, 'numpy');

  const [reference, sample] = loaded.datasets.map((d) => d.id);
  const [ratio, chained] = loaded.convolutionCards;
  assert.deepEqual([ratio.sourceAId, ratio.sourceBId, chained.sourceAId, chained.sourceBId], [sample, reference, ratio.id, reference]);
  assert.equal(loaded.mathCards[0].sourceAId, sample);
  assert.deepEqual([loaded.conductivityCards[0].sampleId, loaded.conductivityCards[0].refId], [sample, reference]);
});

test('numbers that were edited, and so saved as text, are restored', () => {
  const loaded = reload(example());
  assert.deepEqual([loaded.power.repRate, loaded.power.spotDiameter], ['1', '150']); // used to come back as 80 MHz and 2 µm
  assert.equal(loaded.convolutionCards[0].shadeThresholdDB, '35'); // used to come back as 20
});

test('a card whose source was deleted loads with an empty choice', () => {
  const state = example();
  state.convolutionCards[0].sourceAId = 'gone';
  assert.equal(reload(state).convolutionCards[0].sourceAId, '');
});

test('older files: missing sections are left alone, and dB ranges from before version 3 are dropped', () => {
  const old = (settings) => readSession({ version: 2, datasets: [{ name: 'a', time: [0.1, 0.05, 0], amplitude: [3, 2, 1] }], settings: { freqYDomain: [-90, -20], ...settings } });
  const loaded = old({ displayMode: 'absolute' });
  assert.equal(loaded.settings.freqScale, 'db');
  assert.equal(loaded.views.freq.y, null);
  assert.deepEqual(old({ displayMode: 'normalized' }).views.freq.y, [-90, -20]); // relative to the peak, so still right
  assert.deepEqual([loaded.snapshots, loaded.power, loaded.convolutionCards], [null, null, null]);
  assert.deepEqual([loaded.mathCards, loaded.conductivityCards], [[], []]);
  assert.deepEqual(loaded.datasets[0].time, [0, 0.05, 0.1]); // saved from the far end of the stage backwards
});

test('other JSON files are refused', () => {
  assert.throws(() => readSession({ some: 'thing' }));
  assert.throws(() => readSession(null));
});
