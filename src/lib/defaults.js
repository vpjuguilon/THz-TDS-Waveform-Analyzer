// Colours, markers, and the values that new datasets, plots and analyses start with.

export const COLORS = ['#0d9488', '#d97706', '#db2777', '#4f46e5', '#65a30d', '#ea580c', '#0284c7', '#dc2626'];
export const MARKER_TYPES = ['circle', 'square', 'diamond', 'triangle', 'star', 'cross', 'wye']; // recharts Scatter shapes
export const DEFAULT_FREQ_RANGE = [0, 6]; // THz, shown until a range is chosen

export const paletteColor = (index) => COLORS[index % COLORS.length];
export const isHexColor = (color) => /^#[0-9a-fA-F]{6}$/.test(color);
// A card's own colour, or the palette colour while a hex code is still being typed.
export const cardColor = (card, index) => (isHexColor(card.color) ? card.color : paletteColor(index));

export const makeId = (prefix) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2)}`;

export const newDataset = (index, fields) => ({
  id: makeId('data'), color: paletteColor(index), visible: true, width: 1.4, ...fields,
});

export const newConvolutionCard = (index, fields) => ({
  id: makeId('conv'), name: `Result ${index + 1}`, operation: 'deconvolve', sourceAId: '', sourceBId: '',
  shadeThresholdDB: 20, color: paletteColor(index), ...fields,
});

export const newMathCard = (index, fields) => ({
  id: makeId('arith'), name: `Waveform ${index + 1}`, operation: 'subtract', sourceAId: '', sourceBId: '',
  color: paletteColor(index), showInputs: true, ...fields,
});

// Numbers are kept as typed (strings) and parsed when the analysis runs.
export const newConductivityCard = (index, fields) => ({
  id: makeId('cond'), name: `Film ${index + 1}`,
  sampleId: '', refId: '', refType: 'substrate',
  nSub: '3.418', subThicknessUm: '500', deltaLUm: '0', filmThicknessNm: '',
  delayMode: 'measured', fitLo: '', fitHi: '', // fit range in THz, blank = automatic
  winBeforePs: '3.5', winAfterPs: '8', bandLo: '0.3', bandHi: '1.0', shadeThresholdDB: '20',
  outUnit: 'sheet', showTransmission: false, showMagCheck: true,
  idxSubId: '', idxAirId: '',
  color: paletteColor(index), ...fields,
});

export const emptyPowerRows = (count) => Array.from({ length: count }, () => ({ power: '', min: '', max: '' }));

export const newPowerDataset = (index, rowCount, fields) => ({
  id: makeId('pd'), name: `Dataset ${index + 1}`, color: paletteColor(index),
  marker: MARKER_TYPES[index % MARKER_TYPES.length], rows: emptyPowerRows(rowCount), ...fields,
});

export const defaultPower = () => ({
  numPowers: 5, // rows and datasets shown
  numDatasets: 1,
  datasets: [newPowerDataset(0, 5)],
  xUnit: 'mW', // or 'fluence'
  showFit: true,
  repRate: 80, // MHz
  pulseDuration: 100, // fs; kept with the session, not used in the fluence
  spotDiameter: 2, // µm
});

export const DEFAULT_SETTINGS = {
  timeUnit: 'ps',
  ampUnit: 'none', // display unit for amplitudes in every tab: 'none', 'mV' or 'uV'
  windowType: 'none',
  zeroPadFactor: 1,
  noiseRegion: 'end',
  noiseFraction: 0.2,
  bandwidthMode: 'peak', // dB below the peak, or 'noise': dB above the noise floor
  marginDB: 10,
  freqScale: 'db', // or 'linear'
  displayMode: 'absolute', // or 'normalized': to each dataset's own peak
  showWaterVapor: false,
};
