// Values recorded in Snapshot mode, one column per dataset. Shown under the time-domain plot, and again
// (compact, without delete buttons) in Power Fit for copying.

import { X } from 'lucide-react';
import { formatAmp, indexToLetters } from '../lib/format.js';
import { AMP_UNITS } from '../lib/units.js';

export default function SnapshotTable({ snapshots, timeUnit, ampUnit, onRemove, compact = false }) {
  const columns = [];
  snapshots.forEach((s) => s.entries.forEach((e) => { if (!columns.some((c) => c.id === e.id)) columns.push(e); }));
  const head = `font-normal ${compact ? 'py-1 pr-2' : 'py-2 pr-4'}`;
  const pad = compact ? 'pr-2' : 'pr-4';
  return (
    <table className={`w-full ${compact ? 'text-xs' : 'text-sm'}`}>
      <thead>
        <tr className="text-slate-600 border-b border-slate-400">
          <th className={`text-left ${head}`}>Label</th>
          <th className={`text-right ${head}`}>Time ({timeUnit})</th>
          {columns.map((c) => (
            <th key={c.id} className={`text-right ${head}`}>
              <span className={`inline-flex items-center ${compact ? 'gap-1' : 'gap-1.5'}`}>
                <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: c.color }} />
                {c.name} <span className="text-slate-400">({AMP_UNITS[ampUnit].label})</span>
              </span>
            </th>
          ))}
          {onRemove && <th className="w-6" />}
        </tr>
      </thead>
      <tbody>
        {snapshots.map((s, i) => (
          <tr key={s.id} className="border-b border-slate-300">
            <td className={`text-left ${pad} font-mono font-semibold text-slate-900`}>{indexToLetters(i)}</td>
            <td className={`text-right ${pad} font-mono`}>{Number.isFinite(s.time) ? s.time.toFixed(4) : '—'}</td>
            {columns.map((c) => {
              const entry = s.entries.find((e) => e.id === c.id);
              return <td key={c.id} className={`text-right ${pad} font-mono`}>{entry && entry.value != null ? formatAmp(entry.value, ampUnit) : '—'}</td>;
            })}
            {onRemove && (
              <td className="text-right">
                <button onClick={() => onRemove(s.id)} className="text-slate-400 hover:text-red-600"><X size={12} /></button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
