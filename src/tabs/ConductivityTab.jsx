// Conductivity: thin-film conductance from a transmission measurement.

import { memo, useMemo, useState } from 'react';
import { ReferenceArea, ReferenceLine } from 'recharts';
import { Sparkles } from 'lucide-react';
import { paddedRange } from '../lib/axis.js';
import { createCache } from '../lib/cache.js';
import { SUBSTRATE_PRESETS, estimateIndexFromDelay, extractConductivity } from '../lib/conductivity.js';
import { cardColor } from '../lib/defaults.js';
import { drudeConductance } from '../lib/drude.js';
import { exportCsvGrid, saveCsv } from '../lib/files.js';
import { fmtTipLabel, formatSig6, formatWithError, makeStepTickFormatter, roundSig } from '../lib/format.js';
import { WATER_VAPOR_LINES } from '../lib/spectrum.js';
import { buildLinGrid } from '../lib/traces.js';
import { findTrueSpans } from '../lib/transfer.js';
import { C_UM_PER_PS, toNumber } from '../lib/units.js';
import { AddButton, CardHeader, CheckRow, ComparePicker, FIELD, HEADING, LabelledInput, LabelledSelect, PANEL, Problem, SmallButton, fileNameOf } from '../components/controls.jsx';
import { PlotCanvas, PlotToolbar, RangeFields, shadedSpans, usePlot, zeroLine } from '../components/plot.jsx';

const COMPARE_ID = 'cond__compare';
const SIGMA2_COLOR = '#64748b';
const MAGNITUDE_COLOR = '#b45309';
const FIT_COLOR = '#0f172a';
const UNITS = {
  sheet: { label: 'mS', title: 'Sheet conductance' },
  bulk: { label: 'S/cm', title: 'Conductivity' },
};
const UNIT_OPTIONS = [['sheet', 'Sheet conductance (mS)'], ['bulk', 'Conductivity (S/cm)']];

// ---------- calculations ----------

const cachedResult = createCache();

// Factor from sheet conductance (S) to the unit shown, or null if the film thickness is missing.
function scaleTo(unit, filmThicknessNm) {
  if (unit === 'sheet') return 1e3;
  const d = toNumber(filmThicknessNm);
  return d > 0 ? 1 / (d * 1e-7) : null; // nm → cm
}

const thin = (res, pointOf) => {
  const points = [];
  for (let i = 0; i < res.freqs.length; i += Math.max(1, Math.floor(res.freqs.length / 1500))) points.push(pointOf(i));
  return points;
};

function computeCard(card, datasets, { zeroPadFactor, timeUnit }, signConvention) {
  if (!card.sampleId || !card.refId) return { error: 'Select both the sample and the reference.' };
  const sample = datasets.find((d) => d.id === card.sampleId);
  const reference = datasets.find((d) => d.id === card.refId);
  if (!sample || !reference) return { error: 'A selected dataset was removed — reselect.' };

  const res = extractConductivity({
    sample, reference, zeroPadFactor, timeUnit,
    refType: card.refType,
    nSub: toNumber(card.nSub),
    subThicknessUm: toNumber(card.subThicknessUm),
    deltaLUm: toNumber(card.deltaLUm) || 0,
    delayMode: card.delayMode, fitLo: toNumber(card.fitLo), fitHi: toNumber(card.fitHi),
    winBeforePs: toNumber(card.winBeforePs), winAfterPs: toNumber(card.winAfterPs),
    bandLo: toNumber(card.bandLo), bandHi: toNumber(card.bandHi),
    shadeThresholdDB: toNumber(card.shadeThresholdDB),
  });
  if (res.error) return { error: res.error };
  const sign = signConvention === 'numpy' ? -1 : 1; // of σ2
  if (sign < 0) {
    const flip = (values) => values.map((v) => -v);
    Object.assign(res, { sig2: flip(res.sig2), Tim: flip(res.Tim), Tphase: flip(res.Tphase) });
    if (res.bandStats.sig2) res.bandStats.sig2 = { ...res.bandStats.sig2, mean: -res.bandStats.sig2.mean };
  }
  const factor = scaleTo(card.outUnit, card.filmThicknessNm);
  if (!factor) return { error: 'Enter the film thickness to show bulk conductivity (S/cm), or switch to sheet conductance.' };

  // Default view: the frequencies where the reference is strong enough.
  const reliable = res.freqs.map((_, i) => i).filter((i) => !res.unreliable[i]);
  const autoX = reliable.length > 1 ? [res.freqs[reliable[0]], res.freqs[reliable[reliable.length - 1]]] : [0, res.freqs[res.freqs.length - 1]];
  const n = toNumber(card.nSub);
  const thickness = toNumber(card.subThicknessUm);
  return {
    ...res, factor, autoX,
    autoY: paddedRange([res.sig1, res.sig2].map((values) => reliable.map((i) => values[i] * factor))),
    autoTY: paddedRange([reliable.map((i) => res.Tmag[i])]),
    points: thin(res, (i) => ({ x: res.freqs[i], s1: res.sig1[i] * factor, s2: res.sig2[i] * factor, sm: res.sigMag[i] * factor })),
    fitPoints: res.fit ? buildLinGrid(res.fit.from, res.fit.to, 200).map((f) => {
      const { re, im } = drudeConductance(res.fit.G0, res.fit.tau, f);
      return { x: f, s1: re * factor, s2: sign * im * factor };
    }) : [],
    transmissionPoints: thin(res, (i) => ({ x: res.freqs[i], y: res.Tmag[i] })),
    unreliableSpans: findTrueSpans(res.freqs, res.unreliable),
    echoPs: res.echo ? res.echo.spacingPs : (n >= 1 && thickness > 0 ? (2 * n * thickness) / C_UM_PER_PS : null),
    sampleName: sample.name, refName: reference.name, error: null,
  };
}

const computeCards = (cards, datasets, processing, signConvention) => cards.map((card, index) => {
  const sources = [card.sampleId, card.refId].map((id) => datasets.find((d) => d.id === id));
  return cachedResult(card, [...sources, processing, signConvention, index], () => ({
    ...card, lineColor: cardColor(card, index), ...computeCard(card, datasets, processing, signConvention),
  }));
});

function csvRows(r, signConvention) {
  const bulk = scaleTo('bulk', r.filmThicknessNm);
  const convention = signConvention === 'numpy' ? 'numpy e^{+iwt}' : 'physics e^{-iwt}';
  const sign = signConvention === 'numpy' ? -1 : 1;
  const { fit } = r;
  const model = fit ? r.freqs.map((f) => drudeConductance(fit.G0, fit.tau, f)) : [];
  const plusMinus = (value, error, k = 1) => `${roundSig(value * k)} +- ${roundSig(error * k, 2)}`;
  return [
    [`# delay correction: ${r.delayMode}; measured delay ${roundSig(r.delayPs)} ps; delay used ${roundSig(r.tauUsedPs)} ps; window -${roundSig(r.window.before)}/+${roundSig(r.window.after)} ps (Tukey 0.3); n = ${r.nSub}`],
    ...(fit ? [[`# Drude fit ${roundSig(fit.from, 4)}-${roundSig(fit.to, 4)} THz: G0 = ${plusMinus(fit.G0, fit.errors.G0)} S; tau ${fit.tauLimit ? `< ${roundSig(fit.tauLimit * 1000, 3)} fs (95%)` : `= ${plusMinus(fit.tau, fit.errors.tau, 1000)} fs`}; delay = ${fit.tauLimit ? roundSig(fit.delay) : plusMinus(fit.delay, fit.errors.delay)} ps; errors cover noise only`]] : []),
    [
      'Frequency (THz)', 'Re T', 'Im T', '|T|', 'Phase T (rad)', 'sigma1 sheet (S)', `sigma2 sheet (S) [${convention}]`, 'G magnitude-only (S)',
      ...(bulk ? ['sigma1 (S/cm)', 'sigma2 (S/cm)'] : []), ...(fit ? ['Drude sigma1 sheet (S)', 'Drude sigma2 sheet (S)'] : []), 'Reliable (1=yes)',
    ],
    ...r.freqs.map((f, i) => [
      ...[f, r.Tre[i], r.Tim[i], r.Tmag[i], r.Tphase[i], r.sig1[i], r.sig2[i], r.sigMag[i], ...(bulk ? [r.sig1[i] * bulk, r.sig2[i] * bulk] : []), ...(fit ? [model[i].re, sign * model[i].im] : [])].map((v) => roundSig(v)),
      r.unreliable[i] ? 0 : 1,
    ]),
  ];
}

// ---------- parts of a card ----------

const DatasetSelect = ({ label, value, onChange, datasets }) => (
  <LabelledSelect label={label} value={value} onChange={onChange} options={[['', '— select —'], ...datasets.map((d) => [d.id, d.name])]} />
);

function SubstrateSettings({ card, field, update, app }) {
  const { datasets, timeUnit } = app;
  const [estimate, setEstimate] = useState('');
  const isAir = card.refType === 'air';
  const nominal = card.delayMode === 'nominal';
  const estimateIndex = () => {
    const substrate = datasets.find((d) => d.id === card.idxSubId);
    const air = datasets.find((d) => d.id === card.idxAirId);
    if (!substrate || !air) { setEstimate('Select a bare-substrate trace and an air trace.'); return; }
    const found = estimateIndexFromDelay(substrate, air, toNumber(card.subThicknessUm), timeUnit);
    if (found.error) { setEstimate(found.error); return; }
    update({ nSub: found.n.toFixed(4) });
    setEstimate(`n = ${found.n.toFixed(4)} from a ${found.delayPs.toFixed(3)} ps delay (group index; assumes little dispersion).`);
  };
  return (
    <div className="rounded border border-slate-300 bg-slate-50 p-3 mb-3 text-xs space-y-2">
      <p className="text-slate-700 font-medium">Substrate</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <LabelledSelect
          label="Preset" value="" onChange={(n) => { if (n) update({ nSub: n }); }} className={FIELD}
          options={[['', 'Choose…'], ...SUBSTRATE_PRESETS.map((p) => [String(p.n), p.label])]}
        />
        {field('Refractive index n', 'nSub', 'e.g. 3.418', 'THz refractive index of the substrate (real; absorption neglected)')}
        {field('Nominal thickness L (µm)', 'subThicknessUm', 'e.g. 500', isAir && nominal ? 'Required for the nominal delay correction' : 'Used for the delay cross-check and the n estimate; not needed for the measured delay correction')}
        {!isAir && nominal && field('ΔL, sample − ref (µm)', 'deltaLUm', '0', 'Substrate thickness difference between the sample and reference pieces. A few µm matters at THz frequencies.')}
      </div>
      <details className="text-slate-700">
        <summary className="cursor-pointer select-none">Estimate n from a bare-substrate and an air trace</summary>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2 items-end">
          <DatasetSelect label="Bare substrate trace" value={card.idxSubId} onChange={(idxSubId) => update({ idxSubId })} datasets={datasets} />
          <DatasetSelect label="Air trace" value={card.idxAirId} onChange={(idxAirId) => update({ idxAirId })} datasets={datasets} />
          <SmallButton onClick={estimateIndex} className="justify-center py-1.5">Estimate n (uses thickness L)</SmallButton>
        </div>
        {estimate && <p className="mt-1 text-slate-600">{estimate}</p>}
      </details>
    </div>
  );
}

const Mono = ({ children }) => <span className="font-mono">{children}</span>;

// What the pulses say about the substrate: delay, implied n or thickness mismatch, and the echo.
function DelaySummary({ card, update }) {
  const { echo, window, delayPs, tauUsedPs } = card;
  return (
    <div className="text-xs text-slate-700 bg-slate-50 border border-slate-300 rounded px-3 py-2 mb-3 space-y-1">
      <p>
        Measured delay Δt = <Mono>{delayPs.toFixed(3)} ps</Mono> (correlation {card.delayCorr.toFixed(3)})
        {!card.fit && card.impliedN != null && <> → n = 1 + cΔt/L = <Mono>{card.impliedN.toFixed(3)}</Mono> for L = {card.subThicknessUm} µm</>}
        {!card.fit && card.impliedDeltaLUm != null && <> → implied thickness mismatch ΔL = <Mono>{card.impliedDeltaLUm.toFixed(2)} µm</Mono></>}
        {card.delayMode === 'nominal' && (
          <> · delay used: <Mono>{tauUsedPs.toFixed(3)} ps</Mono>
            {Math.abs(tauUsedPs - delayPs) > 0.01 && <span className="text-amber-700"> (differs from measured by {(1000 * (tauUsedPs - delayPs)).toFixed(0)} fs)</span>}
          </>
        )}
      </p>
      {echo && (
        <p>
          Substrate echo: <Mono>{echo.spacingPs.toFixed(2)} ps</Mono> after the main pulse ({echo.sign < 0 ? 'inverted, ' : ''}correlation {echo.corr.toFixed(2)})
          {' '}→ n = <Mono>{echo.n.toFixed(3)}</Mono>, d = <Mono>{echo.dUm.toFixed(0)} µm</Mono>
          {echo.corr >= 0.7
            ? <button onClick={() => update({ nSub: echo.n.toFixed(4), subThicknessUm: echo.dUm.toFixed(1) })} className="ml-2 underline underline-offset-2 hover:text-slate-900">use these</button>
            : <span className="text-slate-500"> (weak echo — less reliable)</span>}
        </p>
      )}
      {card.echoPs != null && window.after >= card.echoPs - 0.5 && (
        <p className="text-amber-700">The window after the peak ({window.after.toFixed(1)} ps) reaches the substrate echo (≈ {card.echoPs.toFixed(1)} ps) — shorten it to avoid etalon oscillations.</p>
      )}
    </div>
  );
}

// Result of the Drude fit: values with their errors, how well the model fits, and what to watch out for.
function FitSummary({ card }) {
  const { fit, factor, outUnit } = card;
  const { errors, tauLimit, delayRange } = fit;
  const isAir = card.refType === 'air';
  const toMicrons = C_UM_PER_PS / (toNumber(card.nSub) - 1); // delay (ps) → substrate thickness (µm)
  const thickness = isAir ? 'L' : 'ΔL';
  const between = delayRange?.map((d) => d * toMicrons).sort((a, b) => a - b).map((v) => v.toFixed(2));
  const percent = (v) => `${(100 * v).toPrecision(2)}%`;
  const poor = fit.misfit > 0.03 && !(fit.misfit < 2 * fit.noise); // repeated scans rarely agree to better than 1%
  return (
    <div className="text-xs text-slate-700 bg-slate-50 border border-slate-300 rounded px-3 py-2 mb-3 space-y-1">
      <p>
        Drude fit, {fit.from.toFixed(2)}–{fit.to.toFixed(2)} THz: {outUnit === 'bulk' ? 'σ₀' : 'G₀'} = <Mono>{formatWithError(fit.G0 * factor, errors.G0 * factor)} {UNITS[outUnit].label}</Mono>
        {tauLimit
          ? <> · τ below <Mono>{(tauLimit * 1000).toPrecision(2)} fs</Mono> (95%) · {thickness} between <Mono>{between[0]}</Mono> and <Mono>{between[1]} µm</Mono></>
          : <> · τ = <Mono>{formatWithError(fit.tau * 1000, errors.tau * 1000)} fs</Mono> · {thickness} = <Mono>{formatWithError(fit.delay * toMicrons, errors.delay * toMicrons)} µm</Mono></>}
      </p>
      {tauLimit && !poor && <p className="text-slate-500">τ cannot be distinguished from zero at this noise level. A short τ has nearly the same effect as a slightly different substrate thickness.</p>}
      <p className={poor ? 'text-amber-700' : 'text-slate-500'}>
        The RMS deviation between fit and data is {percent(fit.misfit)} of |T|{Number.isFinite(fit.noise) && <>; noise alone accounts for {percent(fit.noise)}</>}.
        {poor && ' These values are not reliable. Check for a substrate echo inside the window, or for non-Drude behavior of the film (for example, σ₁ rising with frequency).'}
      </p>
      <p className="text-slate-500">
        {isAir
          ? 'With an air reference, absorption in the substrate is attributed to the film. A bare-substrate reference is preferable for τ.'
          : 'The ± covers random noise only. An amplitude drift between the two scans shifts G₀; a difference in high-frequency loss between the two substrates shifts τ.'}
      </p>
    </div>
  );
}

function BandTable({ card }) {
  const { band, sig1, sig2, sigMag } = card.bandStats;
  const unit = UNITS[card.outUnit].label;
  const cell = (stats) => (stats ? `${formatSig6(stats.mean * card.factor)} ± ${formatSig6(stats.sd * card.factor)}` : '—');
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="text-xs">
        <thead>
          <tr className="text-slate-600 border-b border-slate-400">
            <th className="text-left font-normal py-1 pr-4">Band {band[0]}–{band[1]} THz, water lines masked{sig1 ? ` (${sig1.count} points)` : ''}</th>
            {['σ₁', 'σ₂', 'Magnitude-only'].map((name) => <th key={name} className="text-right font-normal py-1 pr-4">{name} ({unit})</th>)}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="pr-4 py-1 text-slate-600">mean ± sd</td>
            {[sig1, sig2, sigMag].map((stats, i) => <td key={i} className="text-right pr-4 font-mono">{cell(stats)}</td>)}
          </tr>
        </tbody>
      </table>
      <p className="text-xs text-slate-500 mt-1">
        {{
          measured: 'Quality checks for metallic films: a flat σ₁, and a measured delay that makes sense for your substrate. σ₂ is no check here: this mode removes the film’s own phase shift along with the delay, so σ₂ comes out near zero for any film.',
          nominal: 'Quality checks for metallic films: a flat σ₁ that agrees with the magnitude-only value. A σ₂ that grows linearly with frequency means a leftover delay error.',
          fitted: 'Quality checks: the fitted curves should follow σ₁ and σ₂ over the whole fit range, and the fitted thickness should be plausible for the substrates used.',
        }[card.delayMode]}
      </p>
    </div>
  );
}

const Key = ({ children, style, className = 'w-4 border-t-2' }) => (
  <span className="inline-flex items-center gap-1.5"><span className={`${className} inline-block`} style={style} />{children}</span>
);

const PLOT = {
  xLabel: 'Frequency (THz)', formatXTick: (v) => v.toFixed(2), formatYTick: makeStepTickFormatter, formatX: (x) => fmtTipLabel(x, 'THz'),
};

function ConductivityPlot({ card, app, view, signConvention }) {
  const { exportImage, setView } = app;
  const { label, title } = UNITS[card.outUnit];
  const plot = usePlot(card.id, view, setView, { autoX: card.autoX, autoY: card.autoY });
  const { band } = card.bandStats;
  const fileName = fileNameOf(card.name, 'conductivity');
  const legend = [
    { name: `${card.name} σ₁`, color: card.lineColor }, { name: `${card.name} σ₂`, color: SIGMA2_COLOR },
    ...(card.showMagCheck ? [{ name: 'magnitude-only', color: MAGNITUDE_COLOR }] : []),
    ...(card.fit ? [{ name: 'Drude fit', color: FIT_COLOR }] : []),
  ];
  const curve = (id, y, name, color, width, dash) => ({ id, y, name, color, width, dash, points: card.points });
  return (
    <>
      <RangeFields plot={plot} xUnit="THz" yUnit={label} />
      <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
        <p className="text-xs text-slate-500">{card.sampleName} ÷ {card.refName} · {title} ({label})</p>
        <PlotToolbar
          plot={plot} onImage={(format) => exportImage(plot.wrapRef, fileName, legend, format)}
          onCsv={() => saveCsv(csvRows(card, signConvention), `${fileName}.csv`)}
        />
      </div>
      <PlotCanvas
        {...PLOT} plot={plot} yLabel={`${title} (${label})`} formatY={(v) => `${formatSig6(v)} ${label}`}
        curves={[
          ...(card.showMagCheck ? [curve('magnitude', 'sm', '|G| magnitude-only', MAGNITUDE_COLOR, 1.4, '1.5 2.5')] : []),
          curve('sigma1', 's1', 'σ₁', card.lineColor, 1.6),
          curve('sigma2', 's2', 'σ₂', SIGMA2_COLOR, 1.4, '5 3'),
          ...(card.fit ? [['s1', 'σ₁'], ['s2', 'σ₂']].map(([y, name]) => ({ id: `fit-${y}`, y, name: `Drude fit ${name}`, color: FIT_COLOR, width: 1, points: card.fitPoints })) : []),
        ]}
        behind={[
          ...shadedSpans(card.unreliableSpans),
          zeroLine(),
          <ReferenceArea key="band" x1={band[0]} x2={band[1]} fill="#334155" fillOpacity={0.04} stroke="none" ifOverflow="hidden" />,
          ...WATER_VAPOR_LINES.filter((f) => f >= plot.x[0] && f <= plot.x[1]).map((f) => (
            <ReferenceLine key={f} x={f} stroke="#4682b4" strokeOpacity={0.5} strokeDasharray="1 3" strokeWidth={1} />
          )),
        ]}
      />
      <div className="flex flex-wrap gap-x-5 gap-y-1 justify-center pt-2 text-xs text-slate-800">
        <Key style={{ borderColor: card.lineColor }}>σ₁ (real)</Key>
        <Key className="w-4 border-t-2 border-dashed" style={{ borderColor: SIGMA2_COLOR }}>σ₂ (imaginary)</Key>
        {card.showMagCheck && <Key className="w-4 border-t-2 border-dotted" style={{ borderColor: MAGNITUDE_COLOR }}>magnitude-only (cross-check)</Key>}
        {card.fit && <Key className="w-4 border-t" style={{ borderColor: FIT_COLOR }}>Drude fit</Key>}
        <Key className="w-4 h-2.5" style={{ background: 'rgba(148,163,184,0.35)' }}>reference too weak (unreliable)</Key>
        <Key className="w-0 h-3 border-l border-dotted" style={{ borderColor: '#4682b4' }}>water-vapor lines</Key>
      </div>
    </>
  );
}

function TransmissionPlot({ card, app, view, id }) {
  const plot = usePlot(id, view, app.setView, { autoX: card.autoX, autoY: card.autoTY });
  const legend = [{ name: `${card.name} |T|`, color: card.lineColor }];
  return (
    <div className="mt-2">
      <RangeFields plot={plot} xUnit="THz" yUnit="|T|" />
      <div className="flex justify-end mb-2">
        <PlotToolbar plot={plot} onImage={(format) => app.exportImage(plot.wrapRef, `${fileNameOf(card.name, 'conductivity')}_transmission`, legend, format)} />
      </div>
      <PlotCanvas
        {...PLOT} plot={plot} yLabel="|T|" formatY={formatSig6} height="h-56" behind={shadedSpans(card.unreliableSpans)}
        curves={[{ id: 'transmission', name: '|T|', color: card.lineColor, points: card.transmissionPoints }]}
      />
    </div>
  );
}

const transmissionId = (cardId) => `${cardId}__T`;

const ConductivityCard = memo(function ConductivityCard({ card, app, view, transmissionView, signConvention, onUpdate, onRemove, onCopy }) {
  const { datasets } = app;
  const update = (patch) => onUpdate(card.id, patch);
  const isAir = card.refType === 'air';
  const field = (label, key, placeholder, title) => (
    <LabelledInput label={label} title={title} value={card[key]} placeholder={placeholder} onChange={(value) => update({ [key]: value })} />
  );
  return (
    <div className={PANEL}>
      <CardHeader card={card} color={card.lineColor} onChange={update} onRemove={() => onRemove(card.id)}>
        <SmallButton onClick={() => onCopy(card.id, { name: `${card.name} (copy)`, sampleId: '' })} title="New analysis with the same reference and substrate settings">Duplicate settings</SmallButton>
      </CardHeader>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3 text-xs">
        <DatasetSelect label="Sample (film on substrate)" value={card.sampleId} onChange={(sampleId) => update({ sampleId })} datasets={datasets} />
        <DatasetSelect label="Reference" value={card.refId} onChange={(refId) => update({ refId })} datasets={datasets} />
        <LabelledSelect label="Reference type" value={card.refType} onChange={(refType) => update({ refType })} options={[['substrate', 'Bare substrate'], ['air', 'Air (empty beam path)']]} />
      </div>

      <p className="text-xs text-slate-500 mb-3 font-mono">
        {isAir
          ? 'G = [4n·e^{iωΔt} / ((n+1)·T) − (1+n)] / Z₀   (Δt = substrate delay; removes the substrate’s interfaces and delay)'
          : 'G = (1+n)/Z₀ · [e^{iωΔt} / T − 1]   (Δt = residual delay from any substrate thickness mismatch)'}
      </p>

      <SubstrateSettings card={card} field={field} update={update} app={app} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2 text-xs">
        <LabelledSelect
          label="Delay correction" title="How the substrate delay Δt in e^{iωΔt} is obtained" className={FIELD}
          value={card.delayMode} onChange={(delayMode) => update({ delayMode })}
          options={[['measured', 'Measured (cross-correlation)'], ['nominal', isAir ? 'Nominal: (n−1)L/c' : 'Nominal: (n−1)ΔL/c'], ['fitted', 'Fitted with a Drude model']]}
        />
        {card.delayMode === 'fitted' && field('Fit from (THz)', 'fitLo', 'auto', 'Lowest frequency of the Drude fit. Blank: as far as the reference is strong enough')}
        {card.delayMode === 'fitted' && field('Fit to (THz)', 'fitHi', 'auto', 'Highest frequency of the Drude fit. Blank: as far as the reference is strong enough')}
        {field('Window before peak (ps)', 'winBeforePs', '3.5', 'Tukey window (α = 0.3) around each pulse; same length for sample and reference')}
        {field('Window after peak (ps)', 'winAfterPs', '8', 'Must end before the substrate echo')}
        {field('Shade below (dB)', 'shadeThresholdDB', '20', 'Frequencies where the reference is this far below its peak are shaded and excluded from auto-range and averages')}
        {field('Film thickness d (nm)', 'filmThicknessNm', 'optional', 'Needed only for bulk conductivity (S/cm)')}
        <LabelledSelect label="Show as" value={card.outUnit} onChange={(outUnit) => update({ outUnit })} options={UNIT_OPTIONS} className={FIELD} />
        {field('Band from (THz)', 'bandLo', '0.3', 'Band for the averages below (water-vapor lines masked)')}
        {field('Band to (THz)', 'bandHi', '1.0', 'Band for the averages below (water-vapor lines masked)')}
      </div>
      <p className="text-xs text-slate-500 mb-3">
        {{
          measured: 'Measured delay: robust to errors in n and L. Assumes the film adds no delay of its own — right for metallic films (G nearly real). For films with large σ₂ (e.g. Drude semiconductors) use Fitted, or Nominal with accurate n and L.',
          nominal: 'Nominal delay: exact only if n and L (or ΔL) are accurate — a 1% thickness error gives a spurious Im G that grows linearly with frequency.',
          fitted: 'Fitted delay: determines G₀, the scattering time τ and the substrate delay together, so the substrate thickness need not be known. For films that follow the Drude model, G = G₀ / (1 − iωτ).',
        }[card.delayMode]}
      </p>

      {card.error ? <Problem>{card.error}</Problem> : (
        <>
          <DelaySummary card={card} update={update} />
          {card.fit && <FitSummary card={card} />}
          <ConductivityPlot card={card} app={app} view={view} signConvention={signConvention} />
          <BandTable card={card} />
          <CheckRow checked={card.showMagCheck} onChange={(showMagCheck) => update({ showMagCheck })} className="flex items-center gap-1.5 text-xs text-slate-900 mt-3">
            Show magnitude-only cross-check
          </CheckRow>
          <CheckRow checked={card.showTransmission} onChange={(showTransmission) => update({ showTransmission })} className="flex items-center gap-1.5 text-xs text-slate-900 mt-1">
            Show transmission magnitude |T|
          </CheckRow>
          {card.showTransmission && <TransmissionPlot card={card} app={app} view={transmissionView} id={transmissionId(card.id)} />}
        </>
      )}
    </div>
  );
});

// ---------- compare plot ----------

function ComparePlot({ app, entries, view, unit }) {
  const { addError, exportImage, setView } = app;
  const { label, title } = UNITS[unit];
  const curves = entries.flatMap((e) => {
    const factor = scaleTo(unit, e.filmThicknessNm);
    const points = thin(e, (i) => (e.unreliable[i] ? null : { x: e.freqs[i], s1: e.sig1[i] * factor, s2: e.sig2[i] * factor })).filter(Boolean);
    return [
      { id: `${e.id}_1`, name: `${e.name} σ₁`, y: 's1', color: e.lineColor, points, width: 1.5 },
      { id: `${e.id}_2`, name: `${e.name} σ₂`, y: 's2', color: e.lineColor, points, width: 1.3, dash: '5 3' },
    ];
  });
  const plot = usePlot(COMPARE_ID, view, setView, {
    autoX: [Math.min(...entries.map((e) => e.autoX[0])), Math.max(...entries.map((e) => e.autoX[1]))],
    autoY: paddedRange(curves.map((c) => c.points.map((p) => p[c.y]))),
  });
  const exportCsv = () => {
    const from = Math.max(...entries.map((e) => e.autoX[0]));
    const to = Math.min(...entries.map((e) => e.autoX[1]));
    if (!(to > from)) { addError('The selected results have no common reliable frequency range.'); return; }
    exportCsvGrid(
      ['Frequency (THz)', ...entries.flatMap((e) => [`${e.name} sigma1 (${label})`, `${e.name} sigma2 (${label})`])],
      buildLinGrid(from, to, 1000),
      entries.flatMap((e) => [e.sig1, e.sig2].map((values) => ({ xs: e.freqs, ys: values.map((v) => v * scaleTo(unit, e.filmThicknessNm)) }))),
      'thz_conductivity_compare.csv',
    );
  };
  return (
    <>
      <RangeFields plot={plot} xUnit="THz" yUnit={label} />
      <div className="flex justify-end mb-2">
        <PlotToolbar plot={plot} onImage={(format) => exportImage(plot.wrapRef, 'thz_conductivity_compare', curves, format)} onCsv={exportCsv} />
      </div>
      <PlotCanvas {...PLOT} plot={plot} curves={curves} yLabel={`${title} (${label})`} formatY={(v) => `${formatSig6(v)} ${label}`} height="h-96" legend behind={zeroLine()} />
    </>
  );
}

export default function ConductivityTab({ app, views, state, signConvention, setSignConvention, compareUnit, setCompareUnit }) {
  const { cards, compareIds, add, copy, update, remove, toggleCompare } = state;
  const { datasets, processing } = app;
  const results = useMemo(() => computeCards(cards, datasets, processing, signConvention), [cards, datasets, processing, signConvention]);
  const usable = results.filter((r) => !r.error);
  const compared = usable.filter((r) => compareIds.includes(r.id));
  const shown = compared.filter((r) => scaleTo(compareUnit, r.filmThicknessNm));
  const withoutThickness = compared.filter((r) => !scaleTo(compareUnit, r.filmThicknessNm));

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <p className={HEADING}>Thin-film conductivity from THz transmission</p>
        <div className="flex items-center gap-3 flex-wrap">
          <label className="flex items-center gap-2 text-xs" title="Only the sign of σ₂ (and of the transmission phase) differs between conventions">
            <span className="text-slate-900">Sign convention</span>
            <select value={signConvention} onChange={(e) => setSignConvention(e.target.value)} className="bg-white border border-slate-400 rounded px-1.5 py-1 text-slate-800">
              <option value="physics">Physics, e^(−iωt) (Drude σ₂ &gt; 0)</option>
              <option value="numpy">numpy FFT, e^(+iωt)</option>
            </select>
          </label>
          <AddButton icon={Sparkles} onClick={add}>Add new analysis</AddButton>
        </div>
      </div>

      {results.length === 0 && (
        <div className="text-xs text-slate-600 space-y-1">
          <p>No analyses yet. Click "Add new analysis," then pick a sample trace (film on substrate) and a reference trace from TDS &amp; FFT.</p>
          <p>The film's complex conductivity σ = σ<sub>1</sub> + iσ<sub>2</sub> is extracted with the thin-film (Tinkham) formula, using the main THz pulse. Uses the e<sup>−iωt</sup> convention, so a Drude metal shows σ<sub>2</sub> &gt; 0. Valid when the film is much thinner than the THz wavelength and its skin depth.</p>
        </div>
      )}
      {results.map((card) => (
        <ConductivityCard
          key={card.id} card={card} app={app} view={views[card.id]} transmissionView={views[transmissionId(card.id)]} signConvention={signConvention}
          onUpdate={update} onRemove={remove} onCopy={copy}
        />
      ))}

      <div className={PANEL}>
        <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
          <p className={HEADING}>Compare results</p>
          <label className="flex items-center gap-2 text-xs">
            <span className="text-slate-900">Show as</span>
            <select value={compareUnit} onChange={(e) => setCompareUnit(e.target.value)} className="bg-white border border-slate-400 rounded px-1.5 py-1 text-slate-800">
              {UNIT_OPTIONS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
        </div>
        {usable.length === 0 ? (
          <p className="text-xs text-slate-600">Add and configure at least one analysis above to compare results here.</p>
        ) : (
          <>
            <ComparePicker results={usable} selectedIds={compareIds} onToggle={toggleCompare} />
            {withoutThickness.length > 0 && (
              <p className="text-xs text-amber-800 mb-2">Not shown (no film thickness entered): {withoutThickness.map((r) => r.name).join(', ')}.</p>
            )}
            {shown.length === 0
              ? <p className="text-xs text-slate-600">Select one or more results above to overlay them here. Solid = σ₁, dashed = σ₂; unreliable frequencies are omitted.</p>
              : <ComparePlot app={app} entries={shown} view={views[COMPARE_ID]} unit={compareUnit} />}
          </>
        )}
      </div>
    </div>
  );
}
