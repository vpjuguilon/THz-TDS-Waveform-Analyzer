// The plot used in every tab. A tab calls usePlot() and puts the parts where it wants them:
//   <RangeFields plot={plot} … />   min/max fields for both axes
//   <PlotToolbar plot={plot} … />   zoom, pan, reset and export buttons
//   <PlotCanvas plot={plot} curves={[…]} … />   the chart: drag to zoom or pan, double-click to reset, hover
//
// A curve is { id, name, color, points: [{ x, … }], y, width, dash }, where `y` names the value to plot
// (default 'y').

import { useEffect, useRef, useState } from 'react';
import {
  CartesianGrid, Customized, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Camera, Download, Move, RotateCcw, ZoomIn } from 'lucide-react';
import { niceTicks, validDomain } from '../lib/axis.js';
import { FIELD, SmallButton } from './controls.jsx';

export const AXIS = { stroke: '#334155', tick: { fontSize: 11 } };
export const LABEL = { fill: '#334155', fontSize: 11 };
export const GRID = { stroke: '#cbd5e1', strokeDasharray: '3 3' };

// The view of one plot. `view` holds what was chosen by zooming, panning or typing ({ x, y, mode }); App
// keeps it, so it survives switching tabs. Until there is a choice, `autoX` and `autoY` are shown.
export function usePlot(id, view = {}, setView, { autoX, autoY, minX = -Infinity }) {
  const wrapRef = useRef(null);
  return {
    wrapRef,
    minX,
    x: validDomain(view.x) || autoX,
    y: validDomain(view.y) || autoY,
    mode: view.mode || 'zoom',
    set: (patch) => setView(id, patch),
    reset: () => setView(id, { x: null, y: null }),
  };
}

// Number field that keeps its own text while the person types. Tied directly to the number, it would
// wipe unfinished input such as "-" or "5." on every keystroke. It passes on only finished numbers, and
// picks up changes from outside (a zoom, a reset) without disturbing what is being typed.
// `value` comes rounded to 6 significant digits.
function NumberRangeField({ value, onCommit, className }) {
  const textOf = (v) => (Number.isFinite(v) ? String(v) : '');
  const [text, setText] = useState(() => textOf(value));
  useEffect(() => {
    const unchanged = text.trim() !== '' && Number(Number(text).toPrecision(6)) === value;
    if (!unchanged) setText(textOf(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const type = (e) => {
    setText(e.target.value);
    if (e.target.value !== '' && Number.isFinite(Number(e.target.value))) onCommit(Number(e.target.value));
  };
  return <input type="number" step="any" value={text} onChange={type} className={className} />;
}

// `yFactor` converts plotted values to the unit on screen (e.g. volts to µV).
export function RangeFields({ plot, xUnit, yUnit, yFactor = 1, className = 'mb-2', fieldClass = FIELD }) {
  const { x, y, set } = plot;
  const fields = [
    [`X min (${xUnit})`, x[0], (v) => set({ x: [v, x[1]] })],
    [`X max (${xUnit})`, x[1], (v) => set({ x: [x[0], v] })],
    [`Y min (${yUnit})`, y[0] * yFactor, (v) => set({ y: [v / yFactor, y[1]] })],
    [`Y max (${yUnit})`, y[1] * yFactor, (v) => set({ y: [y[0], v / yFactor] })],
  ];
  return (
    <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs ${className}`}>
      {fields.map(([label, value, commit], i) => (
        <label key={i} className="space-y-1">
          <span className="text-slate-900 block">{label}</span>
          <NumberRangeField value={Number.isFinite(value) ? Number(value.toPrecision(6)) : value} onCommit={commit} className={fieldClass} />
        </label>
      ))}
    </div>
  );
}

const MODES = [
  ['zoom', 'Zoom', ZoomIn, 'Drag to zoom into a region'],
  ['pan', 'Pan', Move, 'Drag to shift the view'],
  ['snapshot', 'Snapshot', Camera, 'Click points on the plot to record y-values below'],
];

// `onImage` gets 'png' or 'svg'. Extra buttons go in as children.
export function PlotToolbar({ plot, withSnapshot = false, onImage, onCsv, children }) {
  const { mode, set, reset } = plot;
  return (
    <div className="flex gap-1.5 flex-wrap">
      {MODES.filter(([value]) => withSnapshot || value !== 'snapshot').map(([value, label, Icon, title]) => (
        <button
          key={value} title={title} onClick={() => set({ mode: value })}
          className={`flex items-center gap-1 text-xs border rounded px-2 py-1 transition ${mode === value ? 'bg-slate-200 border-slate-600 text-slate-900' : 'text-slate-800 border-slate-400 hover:border-slate-500 hover:bg-slate-100'}`}
        >
          <Icon size={12} /> {label}
        </button>
      ))}
      <SmallButton icon={RotateCcw} title="Reset to full view" onClick={reset}>Reset</SmallButton>
      <span className="w-px bg-slate-300 mx-0.5" />
      <ImageButtons onImage={onImage} />
      {onCsv && <SmallButton icon={Download} onClick={onCsv}>CSV</SmallButton>}
      {children}
    </div>
  );
}

export const ImageButtons = ({ onImage }) => (
  <>
    <SmallButton icon={Download} onClick={() => onImage('png')}>PNG</SmallButton>
    <SmallButton icon={Download} onClick={() => onImage('svg')}>SVG</SmallButton>
  </>
);

export const ResetLink = ({ plot, className = '' }) => (
  <button onClick={plot.reset} className={`${className} text-xs text-slate-600 hover:text-slate-900 underline underline-offset-2`}>Reset to auto</button>
);

// ---------- hover ----------

// Every curve's own point nearest to x, leaving out curves with no data there. The values that recharts
// hands to a tooltip can't be used: it looks them up by position in the data of all curves joined
// together, which goes wrong as soon as the curves don't share their x values.
export function nearestPoints(curves, x) {
  return curves.flatMap((curve) => {
    const { points, y = 'y' } = curve;
    if (!points.length) return [];
    let nearest = points[0];
    points.forEach((p) => { if (Math.abs(p.x - x) < Math.abs(nearest.x - x)) nearest = p; });
    const step = Math.abs(points[points.length - 1].x - points[0].x) / Math.max(1, points.length - 1);
    return Math.abs(nearest.x - x) <= step ? [{ id: curve.id, name: curve.name, color: curve.color, x: nearest.x, y: nearest[y] }] : [];
  });
}

// `pointsAt` returns the points to list for an x value.
export function HoverValues({ active, label, pointsAt, formatX, formatY }) {
  const x = Number(label);
  const rows = active && Number.isFinite(x) ? pointsAt(x) : [];
  if (!rows.length) return null;
  return (
    <div style={{ background: 'rgba(255, 255, 255, 0.80)', border: '1px solid rgba(148, 163, 184, 0.85)', fontSize: 12, backdropFilter: 'blur(1.5px)', padding: 10, whiteSpace: 'nowrap' }}>
      <p style={{ margin: 0, color: '#1e293b' }}>{formatX(x)}</p>
      {rows.map((r) => (
        <p key={r.id} style={{ margin: 0, padding: '4px 0', color: r.color }}>{r.name} : {formatY(r.y)}</p>
      ))}
    </div>
  );
}

// Dots on the curves at the points that HoverValues lists. (Exports leave out this class.)
export function HoverDots({ pointsAt, isTooltipActive, activeLabel, xAxisMap, yAxisMap, offset }) {
  if (!isTooltipActive || !Number.isFinite(Number(activeLabel))) return null;
  const xScale = Object.values(xAxisMap)[0].scale;
  const yScale = Object.values(yAxisMap)[0].scale;
  const { left, top, width, height } = offset;
  return (
    <g className="recharts-active-dot">
      {pointsAt(Number(activeLabel)).map((p) => {
        const cx = xScale(p.x);
        const cy = yScale(p.y);
        const inside = cx >= left - 1 && cx <= left + width + 1 && cy >= top - 1 && cy <= top + height + 1;
        return inside && <circle key={p.id} cx={cx} cy={cy} r={4} fill={p.color} stroke="#fff" strokeWidth={2} />;
      })}
    </g>
  );
}

// ---------- chart ----------

// Full rectangle around the plot area (recharts draws only the left and bottom lines).
export function ChartBorder({ offset }) {
  if (!offset) return null;
  return <rect x={offset.left} y={offset.top} width={offset.width} height={offset.height} fill="none" stroke="#000000" strokeWidth={0.75} pointerEvents="none" />;
}

// These return chart elements to pass as `behind` or `inFront`. They are functions, not components,
// because recharts only recognises its own elements among the children of a chart.
export const zeroLine = () => <ReferenceLine key="zero" y={0} stroke="#94a3b8" strokeWidth={1} />;
export const shadedSpans = (spans) => spans.map(([x1, x2], i) => (
  <ReferenceArea key={`span${i}`} x1={x1} x2={x2} fill="#94a3b8" fillOpacity={0.18} stroke="none" ifOverflow="hidden" />
));

// Converts a height on screen to a y value, from where the axis line is drawn.
function yReader(wrapper, [yMin, yMax]) {
  let top = 15;
  let bottom = Math.max(60, (wrapper.clientHeight || 384) - 90);
  const line = wrapper.querySelector('.recharts-yAxis line.recharts-cartesian-axis-line');
  const ends = line ? [parseFloat(line.getAttribute('y1')), parseFloat(line.getAttribute('y2'))] : [];
  if (Number.isFinite(ends[0]) && Number.isFinite(ends[1]) && ends[0] !== ends[1]) { top = Math.min(...ends); bottom = Math.max(...ends); }
  return (pixel) => yMax - ((pixel - top) / (bottom - top)) * (yMax - yMin);
}

const sorted = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && a !== b ? [Math.min(a, b), Math.max(a, b)] : null);

export function PlotCanvas({
  plot, curves, xLabel, yLabel, yLabelPosition = { position: 'insideLeft' }, yAxisWidth = 72,
  formatXTick, formatYTick, // formatYTick(ticks) returns the function that writes one tick label
  formatX, formatY, // text of the hover box
  height = 'h-80', margin = { top: 15, right: 15, bottom: 40, left: 20 },
  legend = false, behind, inFront, onPick, // onPick(x): a click in snapshot mode
}) {
  const { wrapRef, x, y, mode, minX, set, reset } = plot;
  const [box, setBox] = useState(null); // zoom rectangle while dragging: { x1, x2, y1, y2 }
  const drag = useRef(null); // { toY } while zooming, { startX, range } while panning
  const pointsAt = (at) => nearestPoints(curves, at);
  const yTicks = niceTicks(y[0], y[1]);

  const press = (e) => {
    if (!e) return;
    if (mode === 'snapshot') { onPick(e.activeLabel); return; }
    if (mode === 'pan') { drag.current = { startX: e.chartX, range: x }; return; }
    const toY = yReader(wrapRef.current, y);
    drag.current = { toY };
    if (Number.isFinite(e.activeLabel)) setBox({ x1: e.activeLabel, x2: e.activeLabel, y1: toY(e.chartY), y2: toY(e.chartY) });
  };
  const move = (e) => {
    if (!drag.current || !Number.isFinite(e?.chartX)) return; // no position while the cursor is over the axis labels
    if (box) {
      setBox({ ...box, x2: e.activeLabel, y2: drag.current.toY(e.chartY) });
    } else if (drag.current.range) {
      const [from, to] = drag.current.range;
      const plotWidth = Math.max(50, wrapRef.current.clientWidth - 85);
      const shift = -((e.chartX - drag.current.startX) / plotWidth) * (to - from);
      set({ x: [Math.max(minX, from + shift), to + shift] });
    }
  };
  const cancel = () => { setBox(null); drag.current = null; };
  const release = () => {
    if (box) {
      const nextX = sorted(box.x1, box.x2);
      const nextY = sorted(box.y1, box.y2);
      if (nextX || nextY) set({ ...(nextX && { x: nextX }), ...(nextY && { y: nextY }) });
    }
    cancel();
  };

  return (
    <div
      ref={wrapRef} className={`${height} select-none`} onMouseDown={(e) => e.preventDefault()}
      style={{ cursor: mode === 'pan' ? 'grab' : 'crosshair', userSelect: 'none', WebkitUserSelect: 'none', MozUserSelect: 'none' }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart margin={margin} onMouseDown={press} onMouseMove={move} onMouseUp={release} onMouseLeave={cancel} onDoubleClick={reset}>
          <CartesianGrid {...GRID} />
          <XAxis
            dataKey="x" type="number" domain={x} ticks={niceTicks(x[0], x[1])} allowDataOverflow tickFormatter={formatXTick} {...AXIS}
            label={{ value: xLabel, position: 'insideBottom', offset: -5, ...LABEL }}
          />
          <YAxis
            domain={y} ticks={yTicks} allowDataOverflow tickFormatter={formatYTick(yTicks)} width={yAxisWidth} {...AXIS}
            label={{ value: yLabel, angle: -90, ...yLabelPosition, ...LABEL }}
          />
          <Tooltip cursor={false} content={<HoverValues pointsAt={pointsAt} formatX={formatX} formatY={formatY} />} />
          {legend && <Legend verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: 11, paddingTop: 20 }} />}
          <Customized component={ChartBorder} />
          {behind}
          {box && box.x2 != null && (
            <ReferenceArea x1={box.x1} x2={box.x2} y1={box.y1} y2={box.y2} strokeOpacity={0.4} stroke="#334155" fill="#334155" fillOpacity={0.15} />
          )}
          {curves.map((c) => (
            <Line
              key={c.id} data={c.points} dataKey={c.y || 'y'} name={c.name} stroke={c.color} strokeWidth={c.width || 1.4} strokeDasharray={c.dash}
              dot={false} activeDot={false} isAnimationActive={false}
            />
          ))}
          {inFront}
          <Customized component={<HoverDots pointsAt={pointsAt} />} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
