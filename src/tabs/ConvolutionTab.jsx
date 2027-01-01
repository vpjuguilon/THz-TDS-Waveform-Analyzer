// Convolution: products (convolution) and ratios (deconvolution) of two complex spectra.

import { memo, useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import { computeDbYDomain } from '../lib/axis.js';
import { createCache } from '../lib/cache.js';
import { cardColor } from '../lib/defaults.js';
import { exportCsvGrid, saveCsv } from '../lib/files.js';
import { fmtTip, fmtTipLabel, roundSig } from '../lib/format.js';
import { buildLinGrid } from '../lib/traces.js';
import { combineSpectra } from '../lib/transfer.js';
import { AddButton, CardHeader, ComparePicker, HEADING, OperationSelect, PANEL, Problem, SourceSelect, fileNameOf } from '../components/controls.jsx';
import { PlotCanvas, PlotToolbar, RangeFields, ResetLink, shadedSpans, usePlot } from '../components/plot.jsx';
import { sameProps } from './useCards.js';

const COMPARE_ID = 'conv__compare';
const twoDecimals = (v) => v.toFixed(2);
const PLOT = {
  xLabel: 'Frequency (THz)', yLabel: 'Magnitude (dB)', yLabelPosition: { position: 'center', dx: -32 }, yAxisWidth: 60,
  margin: { top: 15, right: 15, bottom: 40, left: 10 },
  formatXTick: twoDecimals, formatYTick: () => twoDecimals,
  formatX: (x) => fmtTipLabel(x, 'THz'), formatY: (v) => fmtTip(v, 'db'),
};

const cachedResult = createCache();

// Works out every card in order. A card may use the result of an earlier one, so it is recomputed when
// its own settings, its two sources or the processing settings change, and not otherwise.
function computeCards(cards, datasets, opts) {
  const results = [];
  cards.forEach((card, index) => {
    const find = (id) => datasets.find((d) => d.id === id) || results.find((r) => r.id === id);
    results.push(cachedResult(card, [find(card.sourceAId), find(card.sourceBId), opts, index], () => ({
      ...card, lineColor: cardColor(card, index), ...combineSpectra(card, index, { cards, datasets, opts }),
    })));
  });
  return results;
}

const ConvolutionCard = memo(function ConvolutionCard({ card, app, earlierCards, view, onUpdate, onRemove }) {
  const { datasets, exportImage, setView } = app;
  const update = (patch) => onUpdate(card.id, patch);
  const deconvolve = card.operation === 'deconvolve';
  const plot = usePlot(card.id, view, setView, {
    autoX: [0, card.freqs ? card.freqs[card.freqs.length - 1] : 6],
    autoY: card.scaleMagsDB ? computeDbYDomain(card.scaleMagsDB) : [-40, 0],
  });
  const fileName = fileNameOf(card.name, 'result');
  const exportCsv = () => saveCsv([
    ['Frequency (THz)', 'Magnitude (dB)', 'Phase (rad)'],
    ...card.freqs.map((f, i) => [roundSig(f), roundSig(card.magsDB[i]), roundSig(card.phase[i])]),
  ], `${fileName}.csv`);

  return (
    <div className={PANEL}>
      <CardHeader
        card={card} color={card.lineColor} onChange={update} onRemove={() => onRemove(card.id)}
        afterName={<OperationSelect value={card.operation} onChange={(operation) => update({ operation })} options={[['convolve', 'Convolution (multiply)'], ['deconvolve', 'Deconvolution (divide)']]} />}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3 text-xs">
        <SourceSelect label={`Dataset A ${deconvolve ? '(numerator)' : ''}`} value={card.sourceAId} onChange={(sourceAId) => update({ sourceAId })} datasets={datasets} earlierCards={earlierCards} />
        <SourceSelect label={`Dataset B ${deconvolve ? '(denominator / reference)' : ''}`} value={card.sourceBId} onChange={(sourceBId) => update({ sourceBId })} datasets={datasets} earlierCards={earlierCards} />
      </div>
      {deconvolve && (
        <label className="flex items-center gap-2 text-xs mb-3">
          <span className="text-slate-900">Shade threshold (dB below Dataset B's peak)</span>
          <input
            type="number" value={card.shadeThresholdDB} onChange={(e) => update({ shadeThresholdDB: e.target.value })}
            className="w-16 bg-white border border-slate-400 rounded px-1.5 py-1 text-slate-800"
          />
          <span className="text-slate-500">— shaded region marks where B is too weak for reliable division</span>
        </label>
      )}

      {card.error ? <Problem>{card.error}</Problem> : (
        <>
          <RangeFields plot={plot} xUnit="THz" yUnit="dB" />
          <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
            <p className="text-xs text-slate-500">{card.sourceAName} {deconvolve ? '÷' : '×'} {card.sourceBName}</p>
            <PlotToolbar plot={plot} onImage={(format) => exportImage(plot.wrapRef, fileName, [{ name: card.name, color: card.lineColor }], format)} onCsv={exportCsv} />
          </div>
          <PlotCanvas
            {...PLOT} plot={plot} curves={[{ id: card.id, name: card.name, color: card.lineColor, points: card.chartData }]}
            behind={shadedSpans(card.unreliableSpans)}
          />
        </>
      )}
    </div>
  );
}, sameProps);

function ComparePlot({ app, entries, view }) {
  const { exportImage, setView } = app;
  const highest = Math.max(...entries.map((e) => e.freqs[e.freqs.length - 1]));
  const plot = usePlot(COMPARE_ID, view, setView, { autoX: [0, highest], autoY: computeDbYDomain(entries.flatMap((e) => e.scaleMagsDB)) });
  const curves = entries.map((e) => ({ id: e.id, name: e.name, color: e.lineColor, points: e.chartData }));
  const exportCsv = () => exportCsvGrid(
    ['Frequency (THz)', ...entries.map((e) => `${e.name} (dB)`)], buildLinGrid(0, highest, 2000),
    entries.map((e) => ({ xs: e.freqs, ys: e.magsDB })), 'thz_conv_compare.csv',
  );
  return (
    <>
      <RangeFields plot={plot} xUnit="THz" yUnit="dB" />
      <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
        <ResetLink plot={plot} />
        <PlotToolbar plot={plot} onImage={(format) => exportImage(plot.wrapRef, 'thz_conv_compare', curves, format)} onCsv={exportCsv} />
      </div>
      <PlotCanvas {...PLOT} plot={plot} curves={curves} height="h-96" legend />
    </>
  );
}

export default function ConvolutionTab({ app, views, state }) {
  const { cards, compareIds, add, update, remove, toggleCompare } = state;
  const { datasets, processing } = app;
  const results = useMemo(() => computeCards(cards, datasets, processing), [cards, datasets, processing]);
  const usable = results.filter((r) => !r.error);
  const compared = usable.filter((r) => compareIds.includes(r.id));

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <p className={HEADING}>FFT convolution / deconvolution</p>
        <AddButton icon={Sparkles} onClick={add}>Add new plot</AddButton>
      </div>
      {results.length === 0 && (
        <p className="text-xs text-slate-600">No plots yet. Click "Add new plot," then pick two datasets (loaded data, or an earlier result from this tab) and an operation — convolution multiplies their complex FFT spectra bin-by-bin, deconvolution divides them.</p>
      )}
      {results.map((card, index) => (
        <ConvolutionCard key={card.id} card={card} app={app} earlierCards={results.slice(0, index)} view={views[card.id]} onUpdate={update} onRemove={remove} />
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
