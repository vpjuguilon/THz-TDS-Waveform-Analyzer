// Axis ranges, tick positions, and thinning of plotted points.

export function validDomain(d) {
  if (!Array.isArray(d) || d.length !== 2) return null;
  if (!Number.isFinite(d[0]) || !Number.isFinite(d[1])) return null;
  return d;
}

export function niceStep(rawStep) {
  const mag = Math.pow(10, Math.floor(Math.log10(Math.abs(rawStep))));
  const norm = rawStep / mag;
  let niceNorm;
  if (norm < 1.5) niceNorm = 1;
  else if (norm < 3) niceNorm = 2;
  else if (norm < 7) niceNorm = 5;
  else niceNorm = 10;
  return niceNorm * mag;
}

// Generates clean, round-number tick positions (multiples of 1/2/5/10-ish) within [min, max],
// instead of dividing the range into evenly-spaced but arbitrary decimals.
export function niceTicks(min, max, count = 7) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [min];
  const rawStep = (max - min) / Math.max(1, count - 1);
  if (!Number.isFinite(rawStep) || rawStep <= 0) return [min, max];
  const step = niceStep(rawStep);
  const start = Math.ceil(min / step) * step;
  const ticks = [];
  for (let t = start; t <= max + step * 1e-9; t += step) {
    ticks.push(Number(t.toFixed(10)));
  }
  return ticks.length >= 2 ? ticks : [min, max];
}

// Robust dB y-domain (ignores the bottom ~3% of values), same fix used for Tab 1's FFT axis
// to avoid the numerical floor-clamp artifact skewing the auto-range.
export function computeDbYDomain(magsDB) {
  if (!magsDB || !magsDB.length) return [-40, 0];
  const vals = magsDB.slice().sort((a, b) => a - b);
  const lo = vals[Math.max(0, Math.floor(0.03 * (vals.length - 1)))];
  const hi = vals[vals.length - 1];
  const pad = (hi - lo) * 0.1 || 1;
  return [lo - pad, hi + pad];
}

export function paddedRange(seriesList) {
  let lo = Infinity, hi = -Infinity;
  seriesList.forEach((ys) => ys.forEach((v) => { if (v < lo) lo = v; if (v > hi) hi = v; }));
  if (!Number.isFinite(lo)) return [-1, 1];
  const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.1 || 1;
  return [lo - pad, hi + pad];
}

export function downsampleXY(xs, ys, maxPoints = 1500) {
  const stride = Math.max(1, Math.floor(xs.length / maxPoints));
  const out = [];
  for (let i = 0; i < xs.length; i += stride) out.push({ x: xs[i], y: ys[i] });
  return out;
}
