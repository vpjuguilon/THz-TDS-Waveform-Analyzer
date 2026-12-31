// Waveform Math: show, flip, add or subtract traces in the time domain.

import { memo, useMemo, useState } from 'react';
import { Check, Send, Sparkles } from 'lucide-react';
import { downsampleXY, paddedRange } from '../lib/axis.js';
import { createCache } from '../lib/cache.js';
import { cardColor } from '../lib/defaults.js';
import { exportCsvGrid, saveCsv } from '../lib/files.js';
import { fmtTipLabel, formatAmp, makeAmpTickFormatter, roundSig } from '../lib/format.js';
import { ARITH_OPS, arithNeedsB, ascendingTrace, buildLinGrid, combineWaveforms, interpolateSeries } from '../lib/traces.js';
import { AddButton, CardHeader, CheckRow, ComparePicker, HEADING, OperationSelect, PANEL, Problem, SmallButton, SourceSelect, fileNameOf } from '../components/controls.jsx';
import { PlotCanvas, PlotToolbar, RangeFields, usePlot, zeroLine } from '../components/plot.jsx';
import { sameProps } from './useCards.js';

const COMPARE_ID = 'arith__compare';
const INPUT_STYLES = [{ color: '#64748b', dash: '4 3' }, { color: '#b45309', dash: '1.5 2.5' }]; // muted, so the result stands out

// ---------- calculations ----------

const cachedResult = createCache();

function computeCard(card, a, b) {
  const needsB = arithNeedsB(card.operation);
  if (!card.sourceAId || (needsB && !card.sourceBId)) return { error: needsB ? 'Select both Dataset A and Dataset B.' : 'Select Dataset A.' };
  if (!a?.time || (needsB && !b?.time)) return { error: 'A source dataset is missing or has an error — reselect.' };
  const out = combineWaveforms(card.operation, a, b);
  if (out.error) return { error: out.error };

  const sorted = ascendingTrace(a.time, a.amplitude);
  const inputs = [{ name: `A: ${a.name}`, xs: sorted.time, ys: sorted.amplitude }];
  if (needsB) inputs.push({ name: `B: ${b.name}`, xs: out.time, ys: out.bOnGrid });
  return {
    time: out.time, amplitude: out.amplitude, notes: out.notes,
    points: downsampleXY(out.time, out.amplitude),
    inputs: inputs.map((input) => ({ ...input, points: downsampleXY(input.xs, input.ys) })),
    sourceAName: a.name, sourceBName: needsB ? b.name : null,
    error: null,
  };
}

// Works out every card in order; a card may use the result of an earlier one.
function computeCards(cards, datasets) {
  const results = [];
  cards.forEach((card, index) => {
    const find = (id) => datasets.find((d) => d.id === id) || results.find((r) => r.id === id);
    const a = find(card.sourceAId);
    const b = arithNeedsB(card.operation) ? find(card.sourceBId) : null;
    results.push(cachedResult(card, [a, b, index], () => ({ ...card, lineColor: cardColor(card, index), ...computeCard(card, a, b) })));
  });
  return results;
}

function formulaOf({ operation, sourceAName, sourceBName }) {
  if (operation === 'none') return sourceAName;
  if (operation === 'flip') return `−(${sourceAName})`;
  return `${sourceAName} ${operation === 'add' ? '+' : '−'} ${sourceBName}`;
}

// ---------- plots ----------

// Axes and hover text shared by the card plots and the compare plot.
const plotProps = ({ timeUnit, ampUnit, ampLabel }) => ({
  xLabel: `Time (${timeUnit})`, yLabel: `E-field (${ampLabel})`,
  formatYTick: (ticks) => makeAmpTickFormatter(ampUnit, ticks),
  formatX: (x) => fmtTipLabel(x, timeUnit), formatY: (v) => formatAmp(v, ampUnit),
  behind: zeroLine(),
});

const MathCard = memo(function MathCard({ card, app, earlierCards, view, onUpdate, onRemove, onSend }) {
  const { datasets, timeUnit, ampFactor, ampLabel, exportImage, setView } = app;
  const [sent, setSent] = useState(false); // brief confirmation on the send button
  const update = (patch) => onUpdate(card.id, patch);
  const needsB = arithNeedsB(card.operation);
  const withInputs = !card.error && card.showInputs && card.operation !== 'none';
  const inputs = withInputs ? card.inputs.map((input, k) => ({ id: `input${k}`, name: input.name, points: input.points, width: 1.1, ...INPUT_STYLES[k] })) : [];
  const curves = card.error ? [] : [...inputs, { id: card.id, name: card.name, color: card.lineColor, points: card.points, width: 1.6 }];
  const legend = [{ name: card.name, color: card.lineColor }, ...inputs];
  const plot = usePlot(card.id, view, setView, {
    autoX: card.error ? [0, 1] : [card.time[0], card.time[card.time.length - 1]],
    autoY: card.error ? [-1, 1] : paddedRange([card.amplitude, ...(withInputs ? card.inputs.map((input) => input.ys) : [])]),
  });
  const fileName = fileNameOf(card.name, 'waveform');

  const exportCsv = () => {
    const columns = [[`${card.name} (${ampLabel})`, card.amplitude]];
    if (card.operation !== 'none') columns.push([`A: ${card.sourceAName} (${ampLabel})`, interpolateSeries(card.inputs[0].xs, card.inputs[0].ys, card.time)]);
    if (needsB) columns.push([`B: ${card.sourceBName} (${ampLabel}, on result time grid)`, card.inputs[1].ys]);
    saveCsv([
      [`Time (${timeUnit})`, ...columns.map(([header]) => header)],
      ...card.time.map((t, i) => [roundSig(t), ...columns.map(([, values]) => (typeof values[i] === 'number' ? roundSig(values[i] * ampFactor) : ''))]),
    ], `${fileName}.csv`);
  };
  const send = () => {
    onSend(card);
    setSent(true);
    setTimeout(() => setSent(false), 1800);
  };

  return (
    <div className={PANEL}>
      <CardHeader
        card={card} color={card.lineColor} onChange={update} onRemove={() => onRemove(card.id)}
        afterName={<OperationSelect value={card.operation} onChange={(operation) => update({ operation })} options={ARITH_OPS.map((o) => [o.value, o.label])} />}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3 text-xs">
        <SourceSelect label="Dataset A" value={card.sourceAId} onChange={(sourceAId) => update({ sourceAId })} datasets={datasets} earlierCards={earlierCards} />
        {needsB && <SourceSelect label={`Dataset B ${card.operation === 'subtract' ? '(subtracted from A)' : ''}`} value={card.sourceBId} onChange={(sourceBId) => update({ sourceBId })} datasets={datasets} earlierCards={earlierCards} />}
      </div>
      {card.operation !== 'none' && (
        <CheckRow checked={card.showInputs} onChange={(showInputs) => update({ showInputs })} className="flex items-center gap-1.5 text-xs text-slate-900 mb-3">
          Show input waveforms (dashed) for comparison
        </CheckRow>
      )}

      {card.error ? <Problem>{card.error}</Problem> : (
        <>
          <RangeFields plot={plot} xUnit={timeUnit} yUnit={ampLabel} yFactor={ampFactor} />
          <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
            <p className="text-xs text-slate-500">Result = {formulaOf(card)}</p>
            <PlotToolbar plot={plot} onImage={(format) => exportImage(plot.wrapRef, fileName, legend, format)} onCsv={exportCsv}>
              <SmallButton icon={sent ? Check : Send} onClick={send} title="Copy this result into TDS &amp; FFT as a new dataset (FFT, metrics, snapshots)">{sent ? 'Sent' : 'Send to TDS & FFT'}</SmallButton>
            </PlotToolbar>
          </div>
          {card.notes?.length > 0 && <p className="text-xs text-slate-600 bg-slate-50 border border-slate-300 rounded px-3 py-1.5 mb-2">{card.notes.join(' ')}</p>}
          <PlotCanvas {...plotProps(app)} plot={plot} curves={curves} />
          {withInputs && (
            <div className="flex flex-wrap gap-x-5 gap-y-1 justify-center pt-2 text-xs text-slate-800">
              {legend.map((item, k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <span className="w-4 inline-block border-t-2" style={{ borderColor: item.color, borderStyle: k === 0 ? 'solid' : 'dashed' }} />
                  {item.name}
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}, sameProps);

function ComparePlot({ app, entries, view }) {
  const { timeUnit, ampFactor, ampLabel, exportImage, setView } = app;
  const from = Math.min(...entries.map((e) => e.time[0]));
  const to = Math.max(...entries.map((e) => e.time[e.time.length - 1]));
  const plot = usePlot(COMPARE_ID, view, setView, { autoX: [from, to], autoY: paddedRange(entries.map((e) => e.amplitude)) });
  const curves = entries.map((e) => ({ id: e.id, name: e.name, color: e.lineColor, points: e.points }));
  const exportCsv = () => exportCsvGrid(
    [`Time (${timeUnit})`, ...entries.map((e) => `${e.name} (${ampLabel})`)],
    buildLinGrid(from, to, Math.min(20000, Math.max(...entries.map((e) => e.time.length)))),
    entries.map((e) => ({ xs: e.time, ys: ampFactor === 1 ? e.amplitude : e.amplitude.map((v) => v * ampFactor) })),
    'thz_waveform_compare.csv',
  );
  return (
    <>
      <RangeFields plot={plot} xUnit={timeUnit} yUnit={ampLabel} yFactor={ampFactor} />
      <div className="flex items-center justify-end mb-2 flex-wrap gap-2">
        <PlotToolbar plot={plot} onImage={(format) => exportImage(plot.wrapRef, 'thz_waveform_compare', curves, format)} onCsv={exportCsv} />
      </div>
      <PlotCanvas {...plotProps(app)} plot={plot} curves={curves} height="h-96" legend />
    </>
  );
}

// `sendToTds(result)` copies a result into TDS & FFT. Later edits to the card don't change that copy.
export default function WaveformMathTab({ app, views, state, sendToTds }) {
  const { cards, compareIds, add, update, remove, toggleCompare } = state;
  const { datasets } = app;
  const results = useMemo(() => computeCards(cards, datasets), [cards, datasets]);
  const usable = results.filter((r) => !r.error);
  const compared = usable.filter((r) => compareIds.includes(r.id));

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <p className={HEADING}>Time-domain waveform math</p>
        <AddButton icon={Sparkles} onClick={add}>Add new plot</AddButton>
      </div>
      {results.length === 0 && (
        <p className="text-xs text-slate-600">No plots yet. Click "Add new plot," then pick waveforms (loaded data from TDS &amp; FFT, or an earlier result from this tab) and an operation: show one as is, flip it (×−1), or add/subtract two waveforms point by point in the time domain.</p>
      )}
      {results.map((card, index) => (
        <MathCard key={card.id} card={card} app={app} earlierCards={results.slice(0, index)} view={views[card.id]} onUpdate={update} onRemove={remove} onSend={sendToTds} />
      ))}

      <div className={PANEL}>
        <p className={`${HEADING} mb-2`}>Compare results</p>
        {usable.length === 0 ? (
          <p className="text-xs text-slate-600">Add and configure at least one plot above to compare results here.</p>
        ) : (
          <>
            <ComparePicker results={usable} selectedIds={compareIds} onToggle={toggleCompare} />
            {compared.length === 0
              ? <p className="text-xs text-slate-600">Select one or more results above to overlay them here.</p>
              : <ComparePlot app={app} entries={compared} view={views[COMPARE_ID]} />}
          </>
        )}
      </div>
    </div>
  );
}
