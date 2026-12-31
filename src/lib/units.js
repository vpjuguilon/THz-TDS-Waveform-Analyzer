// Unit tables, conversions, and physical constants.

export const Z0_OHM = 376.730313668; // impedance of free space
export const C_UM_PER_PS = 299.792458; // speed of light in µm/ps

export const UNIT_TO_PS = { fs: 0.001, ps: 1, ns: 1000, s: 1e12 };

// Raw amplitudes are kept exactly as loaded; the selected unit is applied only for display
// and export. Scaling assumes the raw data are in volts (typical lock-in output), so
// mV = x1e3 and uV = x1e6. 'none' shows the raw arbitrary-unit values.
export const AMP_UNITS = {
  none: { factor: 1, label: 'a.u.', option: 'No scaling (a.u.)' },
  mV: { factor: 1e3, label: 'mV', option: 'mV (×10³)' },
  uV: { factor: 1e6, label: 'µV', option: 'µV (×10⁶)' },
};

export const ampFactorOf = (unit) => (AMP_UNITS[unit] || AMP_UNITS.none).factor;

// Converts a typed numeric string by a ratio (Power Fit table), leaving blanks and
// in-progress entries untouched and avoiding float noise like 123.39999999999999.
export function scaleNumericString(str, ratio) {
  if (typeof str !== 'string' || str.trim() === '') return str;
  const n = Number(str);
  if (!Number.isFinite(n)) return str;
  return String(Number((n * ratio).toPrecision(12)));
}

// Number typed into a field or table cell. A blank cell is "not filled in" (NaN), not 0.
export function toNumber(value) {
  if (value == null || (typeof value === 'string' && value.trim() === '')) return NaN;
  return Number(value);
}
