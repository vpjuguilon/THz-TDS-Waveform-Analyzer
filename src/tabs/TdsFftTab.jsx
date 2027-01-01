// TDS & FFT: loaded traces, their spectra, snapshots, and the metrics table.

import { useMemo, useRef, useState } from 'react';
import { ReferenceLine } from 'recharts';
import { Download, Eye, EyeOff, GripVertical, Pencil, Trash2, Upload } from 'lucide-react';
import { computeDbYDomain, paddedRange, validDomain } from '../lib/axis.js';
import { createCache } from '../lib/cache.js';
import { DEFAULT_FREQ_RANGE, isHexColor, makeId } from '../lib/defaults.js';
import { exportCsvGrid } from '../lib/files.js';
import { fmtTip, fmtTipLabel, formatAmp, formatSig3, formatSig6, indexToLetters, makeAmpTickFormatter, makeStepTickFormatter } from '../lib/format.js';
import { WATER_VAPOR_LINES, analyzeTrace, computeFFT, fromDB, linearLimit, marginOfLimit, toDB } from '../lib/spectrum.js';
import { buildLinGrid, interpolateSeries } from '../lib/traces.js';
import { AMP_UNITS } from '../lib/units.js';
import { CheckRow, ColorSwatch, FIELD, HEADING, HexField, MenuRow, NumberField, PANEL, SidePanel } from '../components/controls.jsx';
import { PlotCanvas, PlotToolbar, RangeFields, ResetLink, usePlot } from '../components/plot.jsx';
import SnapshotTable from '../components/SnapshotTable.jsx';

const fixed = (v, digits = 2) => (Number.isFinite(v) ? v.toFixed(digits) : '—');
const RANGE_FIELD = FIELD.replace('border-slate-400', 'border-slate-500');
const PLOT_MARGIN = { top: 24, right: 15, bottom: 40, left: 0 };

// ---------- calculations ----------

const cachedAnalysis = createCache();
const cachedPoints = createCache();

// Spectrum and metrics of one dataset, plus at most about 1500 points per curve for plotting. Spectrum
// points carry both scales (y: dB, lin: magnitude), so switching between log and linear only redraws.
function analyzeDataset(dataset, processing, settings, highestFreq) {
  const { time, amplitude } = dataset;
  const { noiseRegion, noiseFraction, bandwidthMode, marginDB, displayMode } = settings;
  const analysis = cachedAnalysis(
    amplitude, [time, processing, noiseRegion, noiseFraction, bandwidthMode, marginDB],
    () => analyzeTrace(time, amplitude, processing, settings),
  );
  const points = cachedPoints(amplitude, [analysis, displayMode, highestFreq], () => {
    const { freqs, mags, magsDB, peakIndex, peakDB } = analysis;
    const timePoints = [];
    for (let i = 0; i < time.length; i += Math.max(1, Math.floor(time.length / 1500))) timePoints.push({ x: time[i], y: amplitude[i] });

    const beyond = freqs.findIndex((f) => f > highestFreq);
    const count = beyond === -1 ? freqs.length : beyond;
    const normalized = displayMode === 'normalized';
    const peak = mags[peakIndex] || 1;
    const freqPoints = [];
    for (let i = 0; i < count; i += Math.max(1, Math.floor(count / 1500))) {
      freqPoints.push({ x: freqs[i], y: normalized ? magsDB[i] - peakDB : magsDB[i], lin: normalized ? mags[i] / peak : mags[i] });
    }
    return { timePoints, freqPoints };
  });
  return { ...dataset, ...analysis, ...points };
}

function lowHigh(values) {
  let lo = Infinity;
  let hi = -Infinity;
  values.forEach((v) => { if (v < lo) lo = v; if (v > hi) hi = v; });
  return [lo, hi];
}

function autoTimeRange(visible) {
  const ends = visible.map((d) => lowHigh(d.time));
  const lo = Math.min(...ends.map((e) => e[0]));
  return Number.isFinite(lo) ? [lo, Math.max(...ends.map((e) => e[1]))] : [0, 1];
}

function autoSpectrumRange(visible, linear) {
  if (!linear) return computeDbYDomain(visible.flatMap((d) => d.freqPoints.map((p) => p.y)));
  // Linear magnitudes are never negative, so the axis starts at zero.
  const top = Math.max(0, lowHigh(visible.flatMap((d) => d.freqPoints.map((p) => p.lin)))[1]);
  return [0, top > 0 ? top * 1.08 : 1];
}

// ---------- left column ----------

function DatasetList({ datasets, setDatasets, addFiles }) {
  const fileInput = useRef(null);
  const [dragged, setDragged] = useState(null); // row being dragged
  const [target, setTarget] = useState(null); // row it is over
  const update = (id, patch) => setDatasets((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const stopDragging = () => { setDragged(null); setTarget(null); };
  const startDragging = (e, index) => {
    setDragged(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };
  const dragOver = (e, index) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setTarget(index);
  };
  const drop = (e, index) => {
    e.preventDefault();
    if (dragged !== null && dragged !== index) {
      setDatasets((prev) => {
        const next = [...prev];
        next.splice(index, 0, ...next.splice(dragged, 1));
        return next;
      });
    }
    stopDragging();
  };

  return (
    <SidePanel className="">
      <div className="flex gap-2">
        <button
          onClick={() => fileInput.current.click()}
          className="flex-1 flex items-center justify-center gap-2 rounded bg-slate-100 border border-slate-500 text-slate-700 text-sm py-2 hover:bg-slate-200 transition"
        >
          <Upload size={14} /> Upload
        </button>
      </div>
      <input
        ref={fileInput} type="file" multiple accept=".csv,.txt,.dat" className="hidden"
        onChange={(e) => { addFiles(e.target.files); e.target.value = null; }}
      />

      <div className="mt-3 space-y-1.5 max-h-96 overflow-y-auto pr-1">
        {datasets.length === 0 && (
          <p className="text-xs text-slate-600 py-2">No datasets loaded. Upload a two-column time/amplitude .csv, .txt or .dat file to get started.</p>
        )}
        {datasets.map((d, index) => (
          <div
            key={d.id}
            onDragOver={(e) => dragOver(e, index)}
            onDrop={(e) => drop(e, index)}
            className={`rounded bg-white border px-2 py-1.5 space-y-1 transition ${target === index && dragged !== null && dragged !== index ? 'border-slate-600 border-2' : 'border-slate-400'} ${dragged === index ? 'opacity-40' : ''}`}
          >
            <div className="flex items-center gap-2">
              <span
                draggable onDragStart={(e) => startDragging(e, index)} onDragEnd={stopDragging} title="Drag to reorder"
                className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-700 flex-shrink-0"
              >
                <GripVertical size={13} />
              </span>
              <ColorSwatch color={d.color} onChange={(color) => update(d.id, { color })} />
              <div className="relative flex-1 min-w-0">
                <input
                  value={d.name} onChange={(e) => update(d.id, { name: e.target.value })} title="Click to rename"
                  className="w-full bg-white border border-slate-300 hover:border-slate-500 focus:border-slate-600 focus:outline-none focus:ring-1 focus:ring-slate-500/40 rounded pl-1.5 pr-5 py-0.5 text-xs text-slate-800"
                />
                <Pencil size={10} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400" />
              </div>
              <button onClick={() => update(d.id, { visible: !d.visible })} className="text-slate-600 hover:text-slate-900">
                {d.visible ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
              <button onClick={() => setDatasets((prev) => prev.filter((other) => other.id !== d.id))} className="text-slate-600 hover:text-red-700">
                <Trash2 size={13} />
              </button>
            </div>
            <div className="flex items-center gap-2 pl-9 text-xs text-slate-600">
              <span>Hex</span>
              <HexField color={d.color} fallback={isHexColor(d.color) ? d.color : '#0d9488'} onChange={(color) => update(d.id, { color })} />
              <span>Width</span>
              <input
                type="number" min={0.5} max={6} step={0.5} value={d.width ?? 1.4}
                onChange={(e) => update(d.id, { width: Math.max(0.5, Number(e.target.value) || 1.4) })}
                className="w-14 bg-white border border-slate-400 rounded px-1 py-0.5 text-slate-800"
              />
            </div>
          </div>
        ))}
      </div>
      {datasets.length > 0 && (
        <button onClick={() => setDatasets([])} className="mt-2 text-xs text-slate-600 hover:text-slate-900 underline underline-offset-2">Clear all</button>
      )}
    </SidePanel>
  );
}

const LIMIT_LABELS = {
  peak: { db: 'dB below peak', linear: '% of peak' },
  noise: { db: 'dB above floor', linear: '× noise floor' },
};

// Where the band ends, in the terms of the scale in use. Switching the scale doesn't move the limit.
function BandwidthLimit({ mode, marginDB, scale, onChange }) {
  const linear = scale === 'linear';
  const commit = (typed) => {
    const margin = linear ? marginOfLimit(mode, typed) : typed;
    if (margin !== null) onChange(margin);
  };
  return (
    <label className="flex items-center justify-between gap-2">
      <span className="text-slate-900">{LIMIT_LABELS[mode][scale]}</span>
      <NumberField
        value={linear ? linearLimit(mode, marginDB) : marginDB} digits={3} onCommit={commit}
        className="w-16 bg-white border border-slate-500 rounded px-1.5 py-1 text-slate-800 text-right"
      />
    </label>
  );
}

function SettingsPanels({ settings, change, changeAmpUnit, changeSpectrum }) {
  const { bandwidthMode, noiseFraction } = settings;
  return (
    <>
      <SidePanel title="Processing">
        <div className="space-y-2 text-xs">
          <MenuRow label="Time unit" value={settings.timeUnit} onChange={(timeUnit) => change({ timeUnit })} options={['fs', 'ps', 'ns', 's'].map((u) => [u, u])} />
          <MenuRow
            label="Amplitude unit" title="Display unit for THz amplitudes in every tab. Assumes the loaded data are in volts."
            value={settings.ampUnit} onChange={changeAmpUnit} options={Object.entries(AMP_UNITS).map(([key, unit]) => [key, unit.option])}
          />
          <MenuRow
            label="Window" value={settings.windowType} onChange={(windowType) => change({ windowType })}
            options={[['none', 'None'], ['hann', 'Hann'], ['hamming', 'Hamming'], ['blackman', 'Blackman']]}
          />
          <MenuRow label="Zero-pad" value={settings.zeroPadFactor} onChange={(v) => change({ zeroPadFactor: Number(v) })} options={[1, 2, 4, 8].map((k) => [k, `${k}×`])} />
        </div>
      </SidePanel>

      <SidePanel title="Noise floor">
        <div className="space-y-2 text-xs">
          <MenuRow label="Region" value={settings.noiseRegion} onChange={(noiseRegion) => change({ noiseRegion })} options={[['start', 'Start of trace'], ['end', 'End of trace']]} />
          <label className="flex items-center justify-between gap-2">
            <span className="text-slate-900">Window size</span>
            <span className="text-slate-900 font-mono">{Math.round(noiseFraction * 100)}%</span>
          </label>
          <input type="range" min={5} max={45} value={noiseFraction * 100} onChange={(e) => change({ noiseFraction: Number(e.target.value) / 100 })} className="w-full accent-slate-700" />
        </div>
      </SidePanel>

      <SidePanel title="Bandwidth">
        <div className="space-y-2 text-xs">
          <MenuRow
            label="Definition" value={bandwidthMode} onChange={(mode) => change({ bandwidthMode: mode, marginDB: mode === 'peak' ? 10 : 6 })}
            options={[['peak', 'Relative to peak'], ['noise', 'Above noise floor']]}
          />
          <BandwidthLimit mode={bandwidthMode} marginDB={settings.marginDB} scale={settings.freqScale} onChange={(marginDB) => change({ marginDB })} />
        </div>
      </SidePanel>

      <SidePanel title="Spectrum display">
        <div className="space-y-2 text-xs">
          <MenuRow label="Scale" value={settings.freqScale} onChange={(freqScale) => changeSpectrum({ freqScale })} options={[['linear', 'Linear'], ['db', 'Log (dB)']]} />
          <MenuRow label="Normalization" value={settings.displayMode} onChange={(displayMode) => changeSpectrum({ displayMode })} options={[['absolute', 'None (absolute)'], ['normalized', 'To own peak']]} />
          <CheckRow checked={settings.showWaterVapor} onChange={(showWaterVapor) => change({ showWaterVapor })} className="flex items-center gap-2 pt-1">
            <span className="text-slate-900">Show water-vapor absorption lines</span>
          </CheckRow>
        </div>
      </SidePanel>
    </>
  );
}

const WIDE_BUTTON = 'flex items-center justify-center gap-2 rounded bg-white border border-slate-400 text-slate-800 text-xs py-1.5 hover:border-slate-500 hover:bg-slate-100 transition';

function SessionPanel({ session }) {
  const fileInput = useRef(null);
  return (
    <SidePanel title="Session" className="space-y-2">
      <label className="block space-y-1">
        <span className="text-xs text-slate-900">Session name</span>
        <input
          value={session.name} onChange={(e) => session.rename(e.target.value)} placeholder="thz_session"
          className="w-full bg-white border border-slate-500 rounded px-1.5 py-1 text-xs text-slate-800"
        />
      </label>
      <div className="flex gap-2">
        <button onClick={session.save} className={`flex-1 ${WIDE_BUTTON}`}><Download size={12} /> Save</button>
        <button onClick={() => fileInput.current.click()} className={`flex-1 ${WIDE_BUTTON}`}><Upload size={12} /> Load</button>
      </div>
      {session.status && session.name && (
        <p className="text-xs text-slate-900">
          {session.status === 'saved' ? 'Saved as ' : 'Loaded '}<span className="font-semibold">{session.name}</span>
        </p>
      )}
      <input
        ref={fileInput} type="file" accept=".json" className="hidden"
        onChange={(e) => { if (e.target.files[0]) session.load(e.target.files[0]); e.target.value = null; }}
      />
    </SidePanel>
  );
}

// ---------- metrics ----------

// Columns as [key, title, value, text]. Noise floor and dynamic range follow the scale of the spectrum: a
// magnitude in the unit of its axis and a plain ratio, or both in dB.
function metricsColumns({ ampUnit, ampFactor, linear, magnitudeUnit }) {
  return [
    ['peakToPeak', `Peak-to-peak (${AMP_UNITS[ampUnit].label})`, (d) => d.peakToPeak, (v) => formatAmp(v, ampUnit)],
    ['peakFreq', 'Peak (THz)', (d) => d.peakFreq, (v) => fixed(v)],
    ['bwWidth', 'Bandwidth', (d) => d.bw.width, (v, d) => `${fixed(d.bw.lo)}–${fixed(d.bw.hi)} (${fixed(v)})`],
    ...(linear ? [
      ['noiseFloorDB', `Noise floor (${magnitudeUnit})`, (d) => fromDB(d.noiseFloorDB) * ampFactor || NaN, formatSig3], // 0 means there is no noise: a dash, as in dB
      ['snrDB', 'SNR / DR (ratio)', (d) => fromDB(d.snrDB), formatSig3],
    ] : [
      ['noiseFloorDB', 'Noise floor (dB)', (d) => d.noiseFloorDB, (v) => fixed(v, 1)],
      ['snrDB', 'SNR / DR (dB)', (d) => d.snrDB, (v) => fixed(v, 1)],
    ]),
  ];
}

function MetricsTable({ results, columns, sort, setSort }) {
  const rows = [...results];
  const valueOf = columns.find(([key]) => key === sort.key)?.[2];
  if (valueOf) {
    rows.sort((a, b) => {
      const [va, vb] = [valueOf(a), valueOf(b)];
      if (!Number.isFinite(va) || !Number.isFinite(vb)) return Number.isFinite(vb) - Number.isFinite(va); // unknown values go last
      return sort.dir === 'asc' ? va - vb : vb - va;
    });
  }
  const toggle = (key) => setSort({ key, dir: sort.key === key && sort.dir === 'desc' ? 'asc' : 'desc' });
  const arrow = (key) => (sort.key === key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '');
  const pad = (i) => (i < columns.length - 1 ? 'pr-4' : '');
  return (
    <div className={`${PANEL} overflow-x-auto`}>
      <p className={`${HEADING} mb-3`}>Metrics</p>
      {results.length === 0 ? (
        <p className="text-xs text-slate-600">Load datasets to see peak frequency, bandwidth, noise floor and SNR here.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-slate-600 border-b border-slate-400">
              <th className="text-left font-normal py-2 pr-4">Dataset</th>
              {columns.map(([key, title], i) => (
                <th key={key} onClick={() => toggle(key)} className={`text-right font-normal py-2 ${pad(i)} cursor-pointer select-none hover:text-slate-900`}>
                  {title}{arrow(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.id} className={`border-b border-slate-300 ${d.visible ? '' : 'opacity-40'}`}>
                <td className="py-2.5 pr-4 flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: d.color }} />
                  {d.name}
                </td>
                {columns.map(([key, , value, text], i) => <td key={key} className={`text-right ${pad(i)} font-mono`}>{text(value(d), d)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------- the tab ----------

export default function TdsFftTab({ app, settings, changeSettings, changeAmpUnit, views, setDatasets, addFiles, snapshots, setSnapshots, sort, setSort, session }) {
  const { datasets, processing, timeUnit, ampUnit, ampFactor, ampLabel, addError, exportImage, setView } = app;
  const linear = settings.freqScale === 'linear';
  const normalized = settings.displayMode === 'normalized';

  const highestFreq = (validDomain(views.freq?.x) || DEFAULT_FREQ_RANGE)[1];
  const results = useMemo(
    () => datasets.map((d) => analyzeDataset(d, processing, settings, highestFreq)),
    [datasets, processing, settings, highestFreq],
  );
  const visible = useMemo(() => results.filter((d) => d.visible), [results]);
  const autoRanges = useMemo(() => ({ time: autoTimeRange(visible), amplitude: paddedRange(visible.map((d) => d.timePoints.map((p) => p.y))) }), [visible]);
  const autoSpectrum = useMemo(() => autoSpectrumRange(visible, linear), [visible, linear]);

  const timePlot = usePlot('time', views.time, setView, { autoX: autoRanges.time, autoY: autoRanges.amplitude });
  const freqPlot = usePlot('freq', views.freq, setView, { autoX: DEFAULT_FREQ_RANGE, autoY: autoSpectrum, minX: 0 });
  const curvesOf = (points, y) => visible.map((d) => ({ id: d.id, name: d.name, color: d.color, width: d.width, points: d[points], y }));
  const legend = visible.map((d) => ({ name: d.name, color: d.color }));

  // Scale and normalization change the values on the y-axis, so a y-range chosen before would leave the
  // curves out of view. The frequency range is kept.
  const changeSpectrum = (patch) => { changeSettings(patch); setView('freq', { y: null }); };

  // Absolute linear magnitudes follow the amplitude unit, like the time-domain axis.
  const magnitudeUnit = ampUnit === 'none' ? 'a.u.' : `${ampLabel}/THz`;
  const freqFactor = linear && !normalized ? ampFactor : 1;
  const freqUnit = linear ? (normalized ? 'rel. peak' : magnitudeUnit) : 'dB';
  const freqLabel = linear ? `Magnitude (${freqUnit})` : `dB (${normalized ? 'rel. peak' : 'a.u.'})`;
  const formatFreqTick = (ticks) => {
    if (!linear) return (v) => v.toFixed(2);
    return normalized ? makeStepTickFormatter(ticks) : makeAmpTickFormatter(ampUnit, ticks);
  };

  const takeSnapshot = (time) => {
    if (!Number.isFinite(time) || !visible.length) return;
    const entries = visible.map((d) => {
      const value = interpolateSeries(d.time, d.amplitude, [time])[0];
      return { id: d.id, name: d.name, color: d.color, value: typeof value === 'number' ? value : null };
    });
    setSnapshots((prev) => [...prev, { id: makeId('snap'), time, entries }]);
  };

  const exportTdsCsv = () => {
    if (!datasets.length) { addError('No datasets loaded to export.'); return; }
    const [lo, hi] = lowHigh(datasets.flatMap((d) => d.time));
    let step = Infinity;
    datasets.forEach((d) => {
      for (let i = 1; i < d.time.length; i++) {
        const dt = Math.abs(d.time[i] - d.time[i - 1]);
        if (dt > 0 && dt < step) step = dt;
      }
    });
    if (!Number.isFinite(lo) || !Number.isFinite(step)) { addError('No valid time-domain data to export.'); return; }
    const count = Math.min(Math.max(Math.round((hi - lo) / step) + 1, 2), 20000);
    exportCsvGrid(
      [`Time (${timeUnit})`, ...datasets.map((d) => `${d.name} (${ampLabel})`)],
      buildLinGrid(lo, hi, count),
      datasets.map((d) => ({ xs: d.time, ys: ampFactor === 1 ? d.amplitude : d.amplitude.map((v) => v * ampFactor) })),
      'thz_tds_data.csv',
    );
  };

  // The spectra as computed, on the scale chosen for the plot. Normalization is a display option only.
  const exportFftCsv = () => {
    if (!datasets.length) { addError('No datasets loaded to export.'); return; }
    exportCsvGrid(
      ['Frequency (THz)', ...datasets.map((d) => `${d.name} (${linear ? magnitudeUnit : 'dB'})`)],
      buildLinGrid(freqPlot.x[0], freqPlot.x[1], 2000),
      datasets.map((d) => {
        const { freqs, mags } = computeFFT(d.time, d.amplitude, processing);
        return { xs: freqs, ys: linear ? mags.map((m) => m * ampFactor) : toDB(mags) };
      }),
      linear ? 'thz_fft_data_linear.csv' : 'thz_fft_data.csv',
    );
  };

  return (
    <div className="flex flex-row gap-4 p-6 items-start">
      <div className="w-80 flex-shrink-0 space-y-4">
        <DatasetList datasets={datasets} setDatasets={setDatasets} addFiles={addFiles} />
        <SettingsPanels settings={settings} change={changeSettings} changeAmpUnit={changeAmpUnit} changeSpectrum={changeSpectrum} />
        <SidePanel title="Export data" className="space-y-2">
          <button onClick={exportTdsCsv} className={`w-full ${WIDE_BUTTON}`}><Download size={12} /> TDS data (.csv)</button>
          <button onClick={exportFftCsv} className={`w-full ${WIDE_BUTTON}`}><Download size={12} /> FFT data (.csv)</button>
        </SidePanel>
        <SessionPanel session={session} />
      </div>

      <div className="flex-1 min-w-0 space-y-4">
        <div className={PANEL}>
          <div className="flex items-center justify-between mb-2">
            <p className={HEADING}>Time domain (TDS)</p>
            <PlotToolbar plot={timePlot} withSnapshot onImage={(format) => exportImage(timePlot.wrapRef, 'thz_time_domain', legend, format)} />
          </div>
          <PlotCanvas
            plot={timePlot} curves={curvesOf('timePoints')} legend height="h-96" margin={PLOT_MARGIN}
            xLabel={`Time (${timeUnit})`} yLabel={`E-field (${ampLabel})`} formatYTick={(ticks) => makeAmpTickFormatter(ampUnit, ticks)}
            formatX={(x) => fmtTipLabel(x, timeUnit)} formatY={(v) => formatAmp(v, ampUnit)}
            onPick={takeSnapshot}
            inFront={snapshots.map((s, i) => (
              <ReferenceLine
                key={s.id} x={s.time} stroke="#334155" strokeDasharray="2 2" strokeWidth={1} ifOverflow="extendDomain"
                label={{ value: indexToLetters(i), position: 'top', fill: '#334155', fontSize: 12, fontWeight: 700 }}
              />
            ))}
          />
          <RangeFields plot={timePlot} xUnit={timeUnit} yUnit={ampLabel} yFactor={ampFactor} className="mt-3" fieldClass={RANGE_FIELD} />
          <ResetLink plot={timePlot} className="mt-2" />
        </div>

        {timePlot.mode === 'snapshot' && (
          <div className={`${PANEL} overflow-x-auto`}>
            <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
              <p className={HEADING}>Snapshot points ({snapshots.length})</p>
              <div className="flex gap-1.5">
                <button
                  onClick={() => setSnapshots([])} disabled={!snapshots.length}
                  className="flex items-center gap-1 text-xs text-slate-800 hover:text-red-700 border border-slate-400 rounded px-2 py-1 hover:border-red-400 hover:bg-red-50 transition disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Trash2 size={12} /> Clear
                </button>
              </div>
            </div>
            {snapshots.length === 0 ? (
              <p className="text-xs text-slate-600">Click anywhere on the time-domain plot above to record the y-value of every visible dataset at that x-position.</p>
            ) : (
              <SnapshotTable snapshots={snapshots} timeUnit={timeUnit} ampUnit={ampUnit} onRemove={(id) => setSnapshots((prev) => prev.filter((s) => s.id !== id))} />
            )}
          </div>
        )}

        <div className={PANEL}>
          <div className="flex items-center justify-between mb-2">
            <p className={HEADING}>Frequency domain (FFT)</p>
            <PlotToolbar plot={freqPlot} onImage={(format) => exportImage(freqPlot.wrapRef, 'thz_frequency_domain', legend, format)} />
          </div>
          <PlotCanvas
            plot={freqPlot} curves={curvesOf('freqPoints', linear ? 'lin' : 'y')} legend height="h-96" margin={PLOT_MARGIN}
            xLabel="Frequency (THz)" yLabel={freqLabel} yAxisWidth={linear ? 72 : 56} formatYTick={formatFreqTick}
            formatX={(x) => fmtTipLabel(x, 'THz')} formatY={(v) => (linear ? formatSig6(v * freqFactor) : fmtTip(v, 'db'))}
            inFront={settings.showWaterVapor && WATER_VAPOR_LINES.filter((f) => f >= freqPlot.x[0] && f <= freqPlot.x[1]).map((f) => (
              <ReferenceLine key={f} x={f} stroke="#94a3b8" strokeDasharray="2 3" strokeWidth={1} ifOverflow="extendDomain" />
            ))}
          />
          <RangeFields plot={freqPlot} xUnit="THz" yUnit={freqUnit} yFactor={freqFactor} className="mt-3" fieldClass={RANGE_FIELD} />
          <ResetLink plot={freqPlot} className="mt-2" />
        </div>

        <MetricsTable results={results} columns={metricsColumns({ ampUnit, ampFactor, linear, magnitudeUnit })} sort={sort} setSort={setSort} />
      </div>
    </div>
  );
}
