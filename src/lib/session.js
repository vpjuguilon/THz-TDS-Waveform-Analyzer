// Session files (.json): the data and settings of all tabs.
// Datasets and cards get new ids when a session is loaded, so cards refer to their sources by position.

import { ARITH_OPS } from './traces.js';
import { AMP_UNITS, toNumber } from './units.js';
import { sortByTime } from './parse.js';
import { shownDatasets } from './saturation.js';
import {
  MARKER_TYPES, isHexColor, newConductivityCard, newConvolutionCard, newDataset, newMathCard, newPowerDataset, paletteColor,
} from './defaults.js';

const VERSION = 3;

export function buildSession({ name, datasets, settings, views, snapshots, power, convolutionCards, mathCards, conductivityCards, signConvention }) {
  const datasetIndex = (id) => {
    const index = datasets.findIndex((d) => d.id === id);
    return index === -1 ? null : index;
  };
  const source = (id, cards) => {
    if (datasetIndex(id) !== null) return { kind: 'dataset', index: datasetIndex(id) };
    const index = cards.findIndex((c) => c.id === id);
    return index === -1 ? null : { kind: 'card', index };
  };
  return {
    version: VERSION,
    name,
    datasets: datasets.map((d) => ({ name: d.name, color: d.color, visible: d.visible, width: d.width, time: d.time, amplitude: d.amplitude })),
    settings: {
      ...settings,
      timeDomain: views.time?.x ?? null, timeYDomain: views.time?.y ?? null,
      freqDomain: views.freq?.x ?? null, freqYDomain: views.freq?.y ?? null,
    },
    snapshots,
    powerDependence: {
      numPowers: power.numPowers, numPowerDatasets: power.numDatasets,
      datasets: shownDatasets(power).map(({ name: label, color, marker, rows }) => ({ name: label, color, marker, rows })),
      powerXUnit: power.xUnit, showPowerFit: power.showFit,
      laserRepRate: power.repRate, laserPulseDuration: power.pulseDuration, laserSpotDiameter: power.spotDiameter,
    },
    convolution: convolutionCards.map((c) => ({
      name: c.name, operation: c.operation, shadeThresholdDB: c.shadeThresholdDB, color: c.color,
      sourceA: source(c.sourceAId, convolutionCards), sourceB: source(c.sourceBId, convolutionCards),
    })),
    arithmetic: mathCards.map((c) => ({
      name: c.name, operation: c.operation, color: c.color, showInputs: c.showInputs !== false,
      sourceA: source(c.sourceAId, mathCards), sourceB: source(c.sourceBId, mathCards),
    })),
    conductivitySignConvention: signConvention,
    conductivity: conductivityCards.map(({ id, sampleId, refId, idxSubId, idxAirId, ...rest }) => ({
      ...rest,
      sample: datasetIndex(sampleId), reference: datasetIndex(refId), idxSub: datasetIndex(idxSubId), idxAir: datasetIndex(idxAirId),
    })),
  };
}

const arrayOrNull = (value) => (Array.isArray(value) ? value : null);

// Settings found in the file. Ones that an older file lacks are left out, so the current choice stays.
function readSettings(saved) {
  const settings = {
    ampUnit: AMP_UNITS[saved.ampUnit] ? saved.ampUnit : 'none',
    freqScale: saved.freqScale === 'linear' ? 'linear' : 'db', // files without it have their y-range in dB
  };
  ['windowType', 'zeroPadFactor', 'timeUnit', 'noiseRegion', 'bandwidthMode', 'displayMode'].forEach((key) => { if (saved[key]) settings[key] = saved[key]; });
  ['noiseFraction', 'marginDB'].forEach((key) => { if (typeof saved[key] === 'number') settings[key] = saved[key]; });
  if (typeof saved.showWaterVapor === 'boolean') settings.showWaterVapor = saved.showWaterVapor;
  return settings;
}

function readPower(saved) {
  if (!saved || !Array.isArray(saved.datasets) || !saved.datasets.length) return null;
  const numPowers = saved.numPowers || saved.datasets[0].rows?.length || 5;
  const power = {
    numPowers,
    numDatasets: saved.datasets.length,
    datasets: saved.datasets.map((d, i) => newPowerDataset(i, numPowers, {
      ...(d.name && { name: d.name }), ...(d.color && { color: d.color }),
      ...(MARKER_TYPES.includes(d.marker) && { marker: d.marker }), ...(Array.isArray(d.rows) && { rows: d.rows }),
    })),
    showFit: saved.showPowerFit !== false,
  };
  if (saved.powerXUnit === 'fluence' || saved.powerXUnit === 'mW') power.xUnit = saved.powerXUnit;
  // Kept as typed, so often strings ("150").
  if (saved.laserRepRate != null) power.repRate = saved.laserRepRate;
  if (saved.laserPulseDuration != null) power.pulseDuration = saved.laserPulseDuration;
  if (saved.laserSpotDiameter != null) power.spotDiameter = saved.laserSpotDiameter;
  return power;
}

// Cards whose sources may be datasets or earlier cards of the same tab.
function readLinkedCards(saved, datasets, create, fieldsOf) {
  const cards = saved.map((c, i) => create(i, { ...(c.name && { name: c.name }), color: isHexColor(c.color) ? c.color : paletteColor(i), ...fieldsOf(c) }));
  const idOf = (ref) => (ref?.kind === 'dataset' ? datasets[ref.index]?.id : ref?.kind === 'card' ? cards[ref.index]?.id : '') || '';
  return cards.map((card, i) => ({ ...card, sourceAId: idOf(saved[i].sourceA), sourceBId: idOf(saved[i].sourceB) }));
}

function readConductivityCard(saved, index, datasets) {
  const text = (value, fallback) => (typeof value === 'string' ? value : Number.isFinite(value) ? String(value) : fallback);
  const datasetId = (position) => (Number.isInteger(position) && datasets[position]?.id) || '';
  const card = newConductivityCard(index);
  ['nSub', 'subThicknessUm', 'deltaLUm', 'filmThicknessNm', 'winBeforePs', 'winAfterPs', 'bandLo', 'bandHi', 'fitLo', 'fitHi', 'shadeThresholdDB']
    .forEach((key) => { card[key] = text(saved[key], card[key]); });
  return {
    ...card,
    name: saved.name || card.name,
    color: isHexColor(saved.color) ? saved.color : card.color,
    refType: saved.refType === 'air' ? 'air' : 'substrate',
    delayMode: ['nominal', 'fitted'].includes(saved.delayMode) ? saved.delayMode : 'measured',
    outUnit: saved.outUnit === 'bulk' ? 'bulk' : 'sheet',
    showTransmission: !!saved.showTransmission,
    showMagCheck: saved.showMagCheck !== false,
    sampleId: datasetId(saved.sample), refId: datasetId(saved.reference), idxSubId: datasetId(saved.idxSub), idxAirId: datasetId(saved.idxAir),
  };
}

// Turns the contents of a session file back into state. Throws if it isn't one. `snapshots`, `power` and
// `convolutionCards` are null when an older file has no such section.
export function readSession(session) {
  if (!session || !Array.isArray(session.datasets)) throw new Error('Not a session file.');
  const datasets = session.datasets.map((d, i) => newDataset(i, {
    name: d.name || `Dataset ${i + 1}`,
    ...(d.color && { color: d.color }), visible: d.visible !== false, width: d.width || 1.4,
    ...sortByTime(Array.isArray(d.time) ? d.time : [], Array.isArray(d.amplitude) ? d.amplitude : []),
  }));
  const saved = session.settings || {};
  // Before version 3 the spectrum wasn't multiplied by the time step, so a saved range in absolute dB
  // would sit some 26 dB away from the curves. Fall back to the automatic range there.
  const oldAbsoluteRange = !(session.version >= 3) && saved.displayMode !== 'normalized';
  return {
    name: typeof session.name === 'string' ? session.name.trim() : '',
    datasets,
    settings: readSettings(saved),
    views: {
      time: { x: arrayOrNull(saved.timeDomain), y: arrayOrNull(saved.timeYDomain) },
      freq: { x: arrayOrNull(saved.freqDomain), y: oldAbsoluteRange ? null : arrayOrNull(saved.freqYDomain) },
    },
    snapshots: arrayOrNull(session.snapshots),
    power: readPower(session.powerDependence),
    convolutionCards: Array.isArray(session.convolution)
      ? readLinkedCards(session.convolution, datasets, newConvolutionCard, (c) => ({
        operation: c.operation === 'convolve' ? 'convolve' : 'deconvolve',
        ...(Number.isFinite(toNumber(c.shadeThresholdDB)) && { shadeThresholdDB: c.shadeThresholdDB }),
      }))
      : null,
    mathCards: readLinkedCards(arrayOrNull(session.arithmetic) || [], datasets, newMathCard, (c) => ({
      operation: ARITH_OPS.some((o) => o.value === c.operation) ? c.operation : 'none',
      showInputs: c.showInputs !== false,
    })),
    signConvention: session.conductivitySignConvention === 'numpy' ? 'numpy' : 'physics',
    conductivityCards: (arrayOrNull(session.conductivity) || []).map((c, i) => readConductivityCard(c, i, datasets)),
  };
}
