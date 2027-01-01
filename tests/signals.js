// Signals with known answers, used by the tests in this folder.

import { C_UM_PER_PS, Z0_OHM } from '../src/lib/units.js';

// Single-cycle THz pulse and its exact Fourier transform magnitude. Spectral peak at 1/(2π·TAU).
export const TAU = 0.16; // ps
export const PEAK_THZ = 1 / (2 * Math.PI * TAU);
export const pulse = (t, t0 = 0) => -((t - t0) / TAU) * Math.exp(-((t - t0) ** 2) / (2 * TAU * TAU));
export const PULSE_PEAK = Math.exp(-0.5); // largest value of |pulse|
export const pulseSpectrum = (f) => {
  const w = 2 * Math.PI * f;
  return w * TAU * TAU * Math.sqrt(2 * Math.PI) * Math.exp(-(w * w * TAU * TAU) / 2);
};

export const timeGrid = (start, dt, count) => Array.from({ length: count }, (_, i) => start + i * dt);
export const makeTrace = (time, fn) => ({ time, amplitude: time.map(fn) });

// Repeatable Gaussian noise, so a failing test fails the same way every time.
export function gaussian(seed) {
  let s = Math.imul(seed + 1, 0x9E3779B1) >>> 0; // spread out, so that neighbouring seeds give unrelated noise
  const uniform = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}

export const nearestIndex = (arr, x) => arr.reduce((best, v, i) => (Math.abs(v - x) < Math.abs(arr[best] - x) ? i : best), 0);
export const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
export const sd = (arr) => { const m = mean(arr); return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / arr.length); };
export const closeTo = (value, expected, tolerance) => Math.abs(value - expected) <= tolerance;

// ---------- film on a substrate: traces built from the physics, not from the app's formulas ----------
// Complex numbers are [re, im] pairs. Fields follow the physics convention e^{-iωt}.
const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const div = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
const phase = (x) => [Math.cos(x), Math.sin(x)];

// Drude sheet conductance (S): G0 / (1 - iωτ)
export const drude = (G0, tauPs) => (f) => div([G0, 0], [1, -2 * Math.PI * f * tauPs]);

// Main pulse plus first substrate echo behind film + substrate (thickness L, µm). G = null means no film.
export function substrateTransmission({ G, n, L, echo = true }) {
  return (f) => {
    const w = 2 * Math.PI * f;
    const zg = G ? G(f).map((v) => v * Z0_OHM) : [0, 0];
    const into = div([2, 0], [1 + n + zg[0], zg[1]]); // air → film → substrate
    const outOf = (2 * n) / (n + 1);
    let t = mul(into, phase((w * (n - 1) * L) / C_UM_PER_PS)).map((v) => v * outOf);
    if (echo) {
      const back = (n - 1) / (n + 1);
      const front = div([n - 1 - zg[0], -zg[1]], [n + 1 + zg[0], zg[1]]); // seen from inside the substrate
      const e = mul(front, phase((w * 2 * n * L) / C_UM_PER_PS)).map((v) => v * back);
      t = mul(t, [1 + e[0], e[1]]);
    }
    return t;
  };
}

// Time trace of the pulse (centred at t0) after a transmission T(f): inverse Fourier sum.
export function transmittedTrace(time, t0, T) {
  const df = 0.004;
  const amplitude = new Array(time.length).fill(0);
  for (let f = df; f < 7; f += df) {
    const w = 2 * Math.PI * f;
    const [tr, ti] = T(f);
    const s = 2 * df * pulseSpectrum(f);
    for (let i = 0; i < time.length; i++) {
      const a = w * (time[i] - t0) + Math.PI / 2; // spectrum of `pulse` is i·|X|·e^{-iωt0}
      amplitude[i] += s * (tr * Math.cos(a) + ti * Math.sin(a)); // conj(T): FFT sign convention
    }
  }
  return { time, amplitude };
}

export const addNoise = (trace, sigma, seed) => { const g = gaussian(seed); return { time: trace.time, amplitude: trace.amplitude.map((v) => v + sigma * g()) }; };

// ---------- humid air ----------
// Transmission through air with the main water-vapor lines, as causal Lorentzians. [centre (THz), depth]
const WATER = [[0.557, 1.2], [0.752, 2], [0.988, 1.5], [1.097, 3], [1.113, 4], [1.163, 3.5], [1.208, 1.5], [1.229, 1.5], [1.411, 2.5],
  [1.602, 2], [1.661, 3], [1.67, 5], [1.717, 4], [1.763, 1.5], [1.797, 2], [1.868, 1.5]];
export const humidAir = (humidity, halfWidth = 0.004) => (f) => {
  let absorption = 0;
  let shift = 0;
  for (const [centre, depth] of WATER) {
    const d = halfWidth ** 2 + (f - centre) ** 2;
    absorption += (humidity * depth * halfWidth ** 2) / d;
    shift -= (humidity * depth * halfWidth * (f - centre)) / d;
  }
  return phase(shift).map((v) => v * Math.exp(-absorption));
};
