// Saturation fit (Power Fit tab).

// Fits amplitude(P) = Amax * P / (P + Psat) via damped Gauss-Newton (Levenberg-Marquardt style).
// Only 2 free parameters, so a hand-rolled solver is simple and fast enough for this data size.
//
// The fit runs on data normalized to order 1 (x / max(x), y / max(y)) and the parameters are
// rescaled afterwards. This makes the solver scale-invariant: its internal thresholds (singular
// determinant, convergence) are absolute numbers, which previously caused the solver to abort on
// its first iteration whenever the data were far from order 1 — e.g. small lock-in amplitudes
// (~1e-4) plotted against power in mW — silently returning the initial guess (Psat = median power)
// instead of a real fit. Whether it failed depended on the axis units, which is why the fit
// appeared to work in fluence mode but not in power mode.
export function fitSaturationCurve(powers, amps) {
  const raw = powers.map((p, i) => ({ p, a: amps[i] })).filter((pt) => Number.isFinite(pt.p) && Number.isFinite(pt.a) && pt.p > 0);
  if (raw.length < 2) return null;

  const xScale = Math.max(...raw.map((pt) => pt.p));
  const yScale = Math.max(...raw.map((pt) => Math.abs(pt.a))) || 1;
  if (!(xScale > 0) || !(yScale > 0)) return null;
  const pts = raw.map((pt) => ({ p: pt.p / xScale, a: pt.a / yScale }));

  let Amax = Math.max(...pts.map((pt) => pt.a)) * 1.3 || 1;
  const sortedP = [...pts.map((pt) => pt.p)].sort((a, b) => a - b);
  let Psat = sortedP[Math.floor(sortedP.length / 2)] || 1;
  if (!(Psat > 0)) Psat = 1;

  let lambda = 1e-3;
  let prevSSE = Infinity;

  for (let iter = 0; iter < 500; iter++) {
    let JTJ00 = 0, JTJ01 = 0, JTJ11 = 0, JTr0 = 0, JTr1 = 0, sse = 0;
    for (const { p, a } of pts) {
      const denom = p + Psat;
      const model = (Amax * p) / denom;
      const r = model - a;
      const dAmax = p / denom;
      const dPsat = -(Amax * p) / (denom * denom);
      JTJ00 += dAmax * dAmax;
      JTJ01 += dAmax * dPsat;
      JTJ11 += dPsat * dPsat;
      JTr0 += dAmax * r;
      JTr1 += dPsat * r;
      sse += r * r;
    }
    const a00 = JTJ00 * (1 + lambda);
    const a11 = JTJ11 * (1 + lambda);
    const det = a00 * a11 - JTJ01 * JTJ01;
    // Relative singularity test (scale-free), not an absolute cutoff.
    if (!(Math.abs(det) > 1e-14 * Math.abs(a00 * a11))) { lambda *= 3; if (lambda > 1e8) break; continue; }
    const deltaAmax = (-JTr0 * a11 + JTr1 * JTJ01) / det;
    const deltaPsat = (-a00 * JTr1 + JTJ01 * JTr0) / det;
    const nextAmax = Amax + deltaAmax;
    const nextPsat = Psat + deltaPsat > 0 ? Psat + deltaPsat : Psat * 0.5;

    let nextSSE = 0;
    for (const { p, a } of pts) {
      const model = (nextAmax * p) / (p + nextPsat);
      nextSSE += (model - a) * (model - a);
    }
    if (Number.isFinite(nextSSE) && nextSSE < sse) {
      Amax = nextAmax;
      Psat = nextPsat;
      lambda = Math.max(lambda * 0.6, 1e-8);
      // Relative convergence: stop once an accepted step improves SSE by < 1e-12 of its value.
      if (Math.abs(prevSSE - nextSSE) <= 1e-12 * Math.max(nextSSE, 1e-30)) { prevSSE = nextSSE; break; }
      prevSSE = nextSSE;
    } else {
      lambda *= 3;
      if (lambda > 1e8) break;
    }
  }

  if (!Number.isFinite(Amax) || !Number.isFinite(Psat) || Psat <= 0) return null;
  return { Amax: Amax * yScale, Psat: Psat * xScale };
}
