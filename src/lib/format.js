// Turning numbers into text: tables, tooltips, tick labels, CSV cells.

import { ampFactorOf } from './units.js';

// Spreadsheet-style letter labels for snapshot points: a, b, ..., z, aa, ab, ...
export function indexToLetters(i) {
  let s = '';
  let n = i;
  do {
    s = String.fromCharCode(97 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

// Returns `d` only if it is a usable [min, max] pair. Guards against a domain that got
// set to NaN (e.g. from a click where the chart reported no cursor position), which would
// otherwise blank out the axis ticks and the range input fields until a manual reset.
// Note: an inverted range (min > max) is deliberately allowed through — that is a valid
// intermediate state while someone is typing into the min/max fields, and rejecting it
// here would snap their partially-entered value back.
// Formats tooltip values so they match their axis rather than dumping raw float precision
// (e.g. -0.00399021127298511). `mode` mirrors the corresponding axis tickFormatter.
export function fmtTip(v, mode) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return v;
  if (mode === 'db') return `${v.toFixed(2)} dB`;
  if (mode === 'sci') return v === 0 ? '0.000e+0' : v.toExponential(3);
  return Math.abs(v) >= 0.01 || v === 0 ? v.toFixed(4) : v.toExponential(3);
}

export function fmtTipLabel(l, unit, digits = 3) {
  const n = Number(l);
  return Number.isFinite(n) ? `${n.toFixed(digits)} ${unit}` : l;
}

export function roundSig(v, sig = 6) {
  if (v === 0 || !isFinite(v)) return v;
  const mag = Math.ceil(Math.log10(Math.abs(v)));
  const factor = Math.pow(10, sig - mag);
  return Math.round(v * factor) / factor;
}

// 6 significant figures; plain notation for ordinary magnitudes, scientific otherwise.
export function formatSig6(x) {
  if (typeof x !== 'number' || !Number.isFinite(x)) return '—';
  if (x === 0) return '0';
  const a = Math.abs(x);
  return a >= 1e-3 && a < 1e6 ? String(Number(x.toPrecision(6))) : x.toExponential(5);
}

// Formats a raw amplitude in the selected display unit.
export const formatAmp = (raw, unit) => formatSig6(typeof raw === 'number' ? raw * ampFactorOf(unit) : raw);

// Axis tick labels: raw data keep the original scientific format; scaled units get
// just enough decimals to distinguish adjacent ticks.
export function makeAmpTickFormatter(unit, ticks) {
  const factor = ampFactorOf(unit);
  if (factor === 1) return (v) => (v === 0 ? '0.00e+0' : v.toExponential(2));
  const step = Array.isArray(ticks) && ticks.length >= 2 ? Math.abs(ticks[1] - ticks[0]) * factor : 0;
  const decimals = step > 0 ? Math.min(6, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9))) : 2;
  return (v) => (v * factor).toFixed(decimals);
}

// Tick labels with just enough decimals for the tick spacing; scientific for extreme ranges.
export function makeStepTickFormatter(ticks) {
  const step = Array.isArray(ticks) && ticks.length >= 2 ? Math.abs(ticks[1] - ticks[0]) : 0;
  if (!(step > 0) || step < 1e-4 || step >= 1e5) return (v) => (v === 0 ? '0' : v.toExponential(2));
  const decimals = Math.min(6, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));
  return (v) => v.toFixed(decimals);
}
