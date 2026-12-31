// Power Fit: amplitude against pump power or fluence, with a saturation fit per dataset.

import { useMemo, useRef } from 'react';
import { CartesianGrid, ComposedChart, Customized, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, Trash2 } from 'lucide-react';
import { niceTicks } from '../lib/axis.js';
import { MARKER_TYPES, emptyPowerRows, isHexColor, newPowerDataset } from '../lib/defaults.js';
import { saveCsv } from '../lib/files.js';
import { fmtTipLabel, formatSig6 } from '../lib/format.js';
import { fitSaturationCurve, fluence, peakToPeak, powerCsvRows, powerPoints } from '../lib/saturation.js';
import { toNumber } from '../lib/units.js';
import { CheckRow, ColorSwatch, HEADING, HexField, PANEL, SidePanel, SmallButton } from '../components/controls.jsx';
import { AXIS, ChartBorder, GRID, HoverDots, HoverValues, ImageButtons, LABEL } from '../components/plot.jsx';
import SnapshotTable from '../components/SnapshotTable.jsx';

const COLUMNS = ['power', 'min', 'max'];
const FIT_STEPS = 60;

// Points and fit of every dataset, in the plotted unit.
function fitDatasets(power) {
  const toX = (mw) => (power.xUnit === 'fluence' ? fluence(mw, power) : mw);
  const highest = Math.max(0, ...power.datasets.flatMap((d) => d.rows.map((r) => toX(toNumber(r.power)))).filter(Number.isFinite));
  const axisTop = highest > 0 ? highest * 1.15 : power.xUnit === 'fluence' ? 10 : 80;
  const curves = power.datasets.map((d) => {
    const points = powerPoints(d.rows, toX);
    const fit = fitSaturationCurve(points.map((p) => p.x), points.map((p) => p.y));
    const fitAt = (x) => (fit.Amax * x) / (x + fit.Psat);
    const fitLine = fit ? Array.from({ length: FIT_STEPS + 1 }, (_, i) => (axisTop * i) / FIT_STEPS).map((x) => ({ x, y: fitAt(x) })) : [];
    return { id: d.id, name: d.name, color: d.color, marker: d.marker, points, fit, fitAt, fitLine };
  });
  return { axisTop, curves };
}

function NumberRow({ label, value, onChange }) {
  return (
    <label className="flex items-center justify-between gap-2">
      <span className="text-slate-900">{label}</span>
      <input type="number" min={0} step="any" value={value} onChange={(e) => onChange(e.target.value)} className="w-20 bg-white border border-slate-500 rounded px-1.5 py-1 text-slate-800" />
    </label>
  );
}

function CountField({ label, value, max, onChange }) {
  return (
    <label className="space-y-1">
      <span className="text-slate-900 block">{label}</span>
      <input type="number" min={1} max={max} value={value} onChange={(e) => onChange(e.target.value)} className="w-full bg-white border border-slate-500 rounded px-1.5 py-1 text-slate-800" />
    </label>
  );
}

function DataTable({ dataset, ampLabel, onChange }) {
  const setCell = (index, column, value) => onChange({ rows: dataset.rows.map((r, i) => (i === index ? { ...r, [column]: value } : r)) });
  // A block copied from a spreadsheet fills the table outward from the cell it is pasted into.
  const paste = (e, index, column) => {
    const text = e.clipboardData ? e.clipboardData.getData('text') : '';
    if (!text.includes('\n') && !text.includes('\t')) return; // one value: a normal paste
    e.preventDefault();
    const lines = text.replace(/\r/g, '').split('\n');
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    const rows = dataset.rows.map((r) => ({ ...r }));
    lines.forEach((line, down) => line.split('\t').forEach((cell, across) => {
      const key = COLUMNS[COLUMNS.indexOf(column) + across];
      if (key && rows[index + down]) rows[index + down][key] = cell.trim();
    }));
    onChange({ rows });
  };
  const cell = (row, index, column, placeholder) => (
    <td className="text-right pr-4 py-1">
      <input
        value={row[column]} placeholder={placeholder}
        onChange={(e) => setCell(index, column, e.target.value)} onPaste={(e) => paste(e, index, column)}
        className="w-full text-right bg-white border border-slate-300 rounded px-1.5 py-0.5 font-mono text-xs"
      />
    </td>
  );
  return (
    <div className={`${PANEL} overflow-x-auto`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-full inline-block flex-shrink-0" style={{ backgroundColor: dataset.color }} />
          <p className={HEADING}>{dataset.name}</p>
          <span className="text-[10px] text-slate-500 capitalize">({dataset.marker} marker)</span>
        </div>
        <button
          onClick={() => onChange({ rows: emptyPowerRows(dataset.rows.length) })}
          className="flex items-center gap-1 text-xs text-slate-600 hover:text-red-700 border border-slate-400 rounded px-2 py-1 hover:border-red-400 hover:bg-red-50 transition"
        >
          <Trash2 size={12} /> Clear
        </button>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-slate-600 border-b border-slate-400">
            <th className="text-right font-normal py-1.5 pr-4">Power (mW)</th>
            <th className="text-right font-normal py-1.5 pr-4">Min amplitude ({ampLabel})</th>
            <th className="text-right font-normal py-1.5 pr-4">Max amplitude ({ampLabel})</th>
            <th className="text-right font-normal py-1.5">Peak-to-peak ({ampLabel})</th>
          </tr>
        </thead>
        <tbody>
          {dataset.rows.map((row, i) => (
            <tr key={i} className="border-b border-slate-200">
              {cell(row, i, 'power', '0.0')}
              {cell(row, i, 'min', 'insert value')}
              {cell(row, i, 'max', 'insert value')}
              <td className="text-right font-mono text-xs text-slate-700">{formatSig6(peakToPeak(row))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PowerPlot({ power, ampLabel, exportImage }) {
  const wrapRef = useRef(null);
  const { axisTop, curves } = useMemo(() => fitDatasets(power), [power]);
  const ticks = niceTicks(0, axisTop);
  const right = ticks[ticks.length - 1];
  const inFluence = power.xUnit === 'fluence';
  const symbol = inFluence ? 'F' : 'P';
  const unit = inFluence ? 'mJ/cm²' : 'mW';
  const rounded = (v) => (Number.isFinite(v) ? Number(v.toPrecision(6)) : v);

  // Measured points close to the cursor (within 1.5% of the axis), then every fit at the cursor.
  const pointsAt = (x) => [
    ...curves.flatMap((c) => c.points.filter((p) => Math.abs(p.x - x) <= 0.015 * right)
      .map((p, i) => ({ id: `${c.id}-${i}`, name: `${c.name}, ${rounded(p.x)} ${unit}`, color: c.color, ...p }))),
    ...(power.showFit ? curves.filter((c) => c.fit).map((c) => ({ id: `${c.id}-fit`, name: `${c.name} fit`, color: c.color, x, y: c.fitAt(x) })) : []),
  ];

  const legend = curves.map((c) => {
    let parts = [{ text: c.name }];
    if (power.showFit && !c.fit) parts = [{ text: `${c.name} (fit unavailable)` }];
    if (power.showFit && c.fit) {
      parts = [
        { text: `${c.name} (${symbol}` }, { text: 'sat', dy: 3, fontSize: 8 },
        { text: ` = ${rounded(c.fit.Psat)} ${inFluence ? 'mJ/cm2' : 'mW'})`, dy: -3 },
      ];
    }
    return { color: c.color, parts };
  });

  return (
    <div className={PANEL}>
      <div className="flex items-center justify-between mb-2">
        <p className={HEADING}>Power dependence plot</p>
        <div className="flex gap-1.5"><ImageButtons onImage={(format) => exportImage(wrapRef, 'thz_power_dependence', legend, format)} /></div>
      </div>
      <div className="h-96" ref={wrapRef}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart margin={{ top: 15, right: 25, bottom: 40, left: 20 }}>
            <CartesianGrid {...GRID} />
            <XAxis
              dataKey="x" type="number" domain={[0, right]} ticks={ticks} tickFormatter={(v) => (inFluence ? v.toFixed(2) : Math.round(v))} {...AXIS}
              label={{ value: inFluence ? 'Fluence (mJ/cm²)' : 'Power (mW)', position: 'insideBottom', offset: -5, ...LABEL }}
            />
            <YAxis dataKey="y" type="number" {...AXIS} label={{ value: `Peak-to-peak amplitude (${ampLabel})`, angle: -90, position: 'center', dx: -35, ...LABEL }} />
            <Tooltip cursor={false} content={<HoverValues pointsAt={pointsAt} formatX={(x) => fmtTipLabel(x, unit, 2)} formatY={formatSig6} />} />
            <Customized component={ChartBorder} />
            {curves.map((c) => (
              <Scatter key={`${c.id}-pts`} data={c.points} fill={c.color} shape={c.marker} name={c.name} line={false} isAnimationActive={false} />
            ))}
            {power.showFit && curves.filter((c) => c.fit).map((c) => (
              <Line
                key={`${c.id}-fit`} data={c.fitLine} dataKey="y" stroke={c.color} strokeDasharray="5 4" strokeWidth={1.5}
                dot={false} activeDot={false} isAnimationActive={false} legendType="none"
              />
            ))}
            <Customized component={<HoverDots pointsAt={(x) => pointsAt(x).filter((p) => p.id.endsWith('-fit'))} />} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 justify-center pt-3 text-xs text-slate-800">
        {curves.map((c) => (
          <span key={c.id} className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: c.color }} />
            {c.name}
            {power.showFit && (
              <span className="text-slate-500">
                {c.fit ? <>({symbol}<sub>sat</sub> = {rounded(c.fit.Psat)} {unit})</> : '(fit unavailable)'}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function PowerFitTab({ app, power, setPower, snapshots }) {
  const { timeUnit, ampUnit, ampLabel, addError, exportImage } = app;
  const change = (patch) => setPower((prev) => ({ ...prev, ...patch }));
  const changeDataset = (id, patch) => setPower((prev) => ({ ...prev, datasets: prev.datasets.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));

  const changeNumPowers = (typed) => {
    const count = Math.max(1, Math.min(200, Math.round(Number(typed)) || 1));
    setPower((prev) => ({
      ...prev,
      numPowers: count,
      datasets: prev.datasets.map((d) => ({ ...d, rows: [...d.rows, ...emptyPowerRows(count)].slice(0, count) })),
    }));
  };
  const changeNumDatasets = (typed) => {
    const count = Math.max(1, Math.min(12, Math.round(Number(typed)) || 1));
    setPower((prev) => ({
      ...prev,
      datasets: Array.from({ length: count }, (_, i) => prev.datasets[i] || newPowerDataset(i, prev.numPowers)),
    }));
  };

  const exportCsv = () => {
    if (!power.datasets.length) { addError('No datasets to export.'); return; }
    saveCsv(powerCsvRows(power.datasets, power, ampLabel), 'thz_power_dependence.csv');
  };

  const xUnitChoice = (value, label) => (
    <label className="flex items-center gap-1.5 text-slate-900">
      <input type="radio" name="powerXUnit" checked={power.xUnit === value} onChange={() => change({ xUnit: value })} className="accent-slate-700" />
      {label}
    </label>
  );

  return (
    <div className="flex flex-row gap-4 p-6 items-start">
      <div className="w-80 flex-shrink-0 space-y-4">
        <SidePanel title="X-axis units">
          <div className="flex gap-4 text-xs">
            {xUnitChoice('mW', 'Power (mW)')}
            {xUnitChoice('fluence', 'Fluence (mJ/cm²)')}
          </div>
          <CheckRow checked={power.showFit} onChange={(showFit) => change({ showFit })} className="flex items-center gap-1.5 text-xs text-slate-900 pt-1 border-t border-slate-300">
            Show saturation fit (A = A<sub>max</sub>·P / (P + P<sub>sat</sub>))
          </CheckRow>
          <p className="text-xs text-slate-600">Laser specs (used for the fluence conversion):</p>
          <div className="grid grid-cols-1 gap-2 text-xs">
            <NumberRow label="Repetition rate (MHz)" value={power.repRate} onChange={(repRate) => change({ repRate })} />
            <NumberRow label="Pulse duration (fs)" value={power.pulseDuration} onChange={(pulseDuration) => change({ pulseDuration })} />
            <NumberRow label="Spot diameter (µm)" value={power.spotDiameter} onChange={(spotDiameter) => change({ spotDiameter })} />
          </div>
        </SidePanel>

        <SidePanel title="Dataset settings">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <CountField label="Number of powers" value={power.numPowers} max={200} onChange={changeNumPowers} />
            <CountField label="Number of datasets" value={power.datasets.length} max={12} onChange={changeNumDatasets} />
          </div>
          <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
            {power.datasets.map((d) => (
              <div key={d.id} className="rounded bg-white border border-slate-400 px-2 py-1.5 space-y-1">
                <div className="flex items-center gap-2">
                  <ColorSwatch color={d.color} onChange={(color) => changeDataset(d.id, { color })} title="Pick color" />
                  <input
                    value={d.name} onChange={(e) => changeDataset(d.id, { name: e.target.value })}
                    className="flex-1 min-w-0 bg-white border border-slate-300 rounded px-1.5 py-0.5 text-xs text-slate-800"
                  />
                </div>
                <div className="flex items-center gap-2 pl-7 text-xs text-slate-600">
                  <span>Hex</span>
                  <HexField color={d.color} fallback={isHexColor(d.color) ? d.color : '#0d9488'} onChange={(color) => changeDataset(d.id, { color })} />
                  <span>Marker</span>
                  <select
                    value={d.marker} onChange={(e) => changeDataset(d.id, { marker: e.target.value })}
                    className="flex-1 bg-white border border-slate-400 rounded px-1 py-0.5 text-slate-800 capitalize"
                  >
                    {MARKER_TYPES.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>
            ))}
          </div>
        </SidePanel>
      </div>

      <div className="flex-1 min-w-0 space-y-4">
        <div className={PANEL}>
          <p className={`${HEADING} mb-2`}>Snapshot reference</p>
          {snapshots.length === 0 ? (
            <p className="text-xs text-slate-600">No snapshots yet. Use Snapshot mode on the TDS &amp; FFT tab's time-domain plot to capture values here for copying.</p>
          ) : (
            <div className="overflow-x-auto max-h-64 overflow-y-auto">
              <SnapshotTable snapshots={snapshots} timeUnit={timeUnit} ampUnit={ampUnit} compact />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between">
          <p className={HEADING}>
            Data tables <span className="normal-case tracking-normal text-slate-500">· amplitudes in {ampLabel} (set in TDS &amp; FFT; changing the unit converts these values)</span>
          </p>
          <SmallButton icon={Download} onClick={exportCsv} className="bg-white">Export CSV</SmallButton>
        </div>

        {power.datasets.map((d) => <DataTable key={d.id} dataset={d} ampLabel={ampLabel} onChange={(patch) => changeDataset(d.id, patch)} />)}

        <PowerPlot power={power} ampLabel={ampLabel} exportImage={exportImage} />
      </div>
    </div>
  );
}
