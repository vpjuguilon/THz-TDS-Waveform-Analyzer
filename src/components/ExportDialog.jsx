// Asks for the size of an exported image, then exports it.

import { useState } from 'react';
import { exportChart } from '../lib/exportChart.js';

const SIZES = [['Wide', 1200, 700], ['Square', 1000, 1000], ['Wide', 1600, 900]];
const limit = (typed, fallback) => Math.max(200, Math.min(4000, Math.round(Number(typed)) || fallback));

function SizeField({ label, value, onChange }) {
  return (
    <label className="space-y-1">
      <span className="text-slate-900 block">{label}</span>
      <input type="number" min={200} max={4000} value={value} onChange={(e) => onChange(e.target.value)} className="w-full bg-white border border-slate-500 rounded px-1.5 py-1 text-slate-800" />
    </label>
  );
}

// `request` is { wrapRef, name, legend, format }: the plot to export, a file name, the legend entries
// ({ name, color } or { color, parts }) and 'png' or 'svg'. The size starts at the size on screen.
export default function ExportDialog({ request, onClose, onError }) {
  const { wrapRef, name, legend, format } = request;
  const [width, setWidth] = useState(Math.round(wrapRef.current?.clientWidth) || 1200);
  const [height, setHeight] = useState(Math.round(wrapRef.current?.clientHeight) || 700);
  const confirm = () => {
    exportChart(wrapRef, name, legend, format, onError, { width: limit(width, 1200), height: limit(height, 700) });
    onClose();
  };
  return (
    <div className="fixed inset-0 bg-slate-900/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-lg border border-slate-400 shadow-lg p-5 w-80" onClick={(e) => e.stopPropagation()}>
        <p className="text-sm font-semibold text-slate-900 mb-3">Export {format.toUpperCase()}</p>
        <div className="grid grid-cols-2 gap-2 text-xs mb-3">
          <SizeField label="Width (px)" value={width} onChange={setWidth} />
          <SizeField label="Height (px)" value={height} onChange={setHeight} />
        </div>
        <div className="flex flex-wrap gap-1.5 mb-4">
          {SIZES.map(([shape, w, h]) => (
            <button key={w} onClick={() => { setWidth(w); setHeight(h); }} className="text-xs border border-slate-400 rounded px-2 py-1 text-slate-700 hover:bg-slate-100">{shape} {w}×{h}</button>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="text-xs px-3 py-1.5 rounded border border-slate-400 text-slate-700 hover:bg-slate-100">Cancel</button>
          <button onClick={confirm} className="text-xs px-3 py-1.5 rounded bg-slate-700 text-white hover:bg-slate-700">Export</button>
        </div>
      </div>
    </div>
  );
}
