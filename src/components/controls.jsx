// Small pieces of interface shared by the tabs.

import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { isHexColor } from '../lib/defaults.js';

export const PANEL = 'rounded-lg border border-slate-400 bg-white p-4 shadow-sm';
export const HEADING = 'text-xs uppercase tracking-wide text-slate-600 font-mono';
export const FIELD = 'w-full bg-white border border-slate-400 rounded px-1.5 py-1 text-slate-800';
const SELECT = 'w-full bg-white border border-slate-400 rounded px-2 py-1.5 text-slate-800';

export function SmallButton({ icon: Icon, className = '', children, ...props }) {
  return (
    <button
      className={`flex items-center gap-1 text-xs text-slate-800 hover:text-slate-900 border border-slate-400 rounded px-2 py-1 hover:border-slate-500 hover:bg-slate-100 transition ${className}`}
      {...props}
    >
      {Icon && <Icon size={12} />} {children}
    </button>
  );
}

// Button that adds a card, at the top right of a tab.
export function AddButton({ icon: Icon, onClick, children }) {
  return (
    <button onClick={onClick} className="flex items-center gap-1.5 text-xs bg-slate-200 border border-slate-600 text-slate-900 rounded px-3 py-1.5 hover:bg-slate-300 transition">
      <Icon size={12} /> {children}
    </button>
  );
}

// Grey panel in the left column.
export function SidePanel({ title, className = 'space-y-3', children }) {
  return (
    <div className={`rounded-lg border border-slate-400 bg-[#efede8] p-3 ${className}`}>
      {title && <p className={HEADING}>{title}</p>}
      {children}
    </div>
  );
}

// Label on the left, menu on the right. `options` is a list of [value, text].
export function MenuRow({ label, title, value, onChange, options }) {
  return (
    <label className="flex items-center justify-between gap-2" title={title}>
      <span className="text-slate-900">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="bg-white border border-slate-500 rounded px-1.5 py-1 text-slate-800">
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

export function CheckRow({ checked, onChange, className = 'flex items-center gap-1.5 text-xs text-slate-900', children }) {
  return (
    <label className={className}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-slate-700" />
      {children}
    </label>
  );
}

// Label above a menu or text field, as used in the cards. `options` is a list of [value, text].
export function LabelledSelect({ label, title, value, onChange, options, className = SELECT }) {
  return (
    <label className="space-y-1" title={title}>
      <span className="text-slate-900 block">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={className}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

export function LabelledInput({ label, title, value, onChange, placeholder }) {
  return (
    <label className="space-y-1" title={title}>
      <span className="text-slate-900 block">{label}</span>
      <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={FIELD} />
    </label>
  );
}

// Number field that keeps its own text while the person types. Tied directly to the number, it would
// wipe unfinished input such as "-" or "5." on every keystroke. It passes on only finished numbers, and
// picks up changes from outside (a zoom, a reset) without disturbing what is being typed. If what was
// typed is not in use once the person leaves the field, it shows the value that is. Numbers from outside
// are shown with `digits` significant digits, small ones as 1.30635e-5.
export function NumberField({ value, digits = 6, onCommit, className }) {
  const round = (v) => Number(v.toPrecision(digits));
  const textOf = (v) => (!Number.isFinite(v) ? '' : v !== 0 && Math.abs(v) < 1e-3 ? v.toExponential() : String(v));
  const shown = Number.isFinite(value) ? round(value) : NaN;
  const [text, setText] = useState(() => textOf(shown));
  const showValue = () => {
    const same = text.trim() !== '' && round(Number(text)) === shown;
    if (!same) setText(textOf(shown));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(showValue, [shown]);
  const type = (e) => {
    setText(e.target.value);
    if (e.target.value !== '' && Number.isFinite(Number(e.target.value))) onCommit(Number(e.target.value));
  };
  return <input type="number" step="any" value={text} onChange={type} onBlur={showValue} className={className} />;
}

// Choice of a dataset or an earlier result, grouped as such.
export function SourceSelect({ label, value, onChange, datasets, earlierCards }) {
  const groups = [['Loaded data', datasets], ['Previous results', earlierCards]].filter(([, items]) => items.length);
  return (
    <label className="space-y-1">
      <span className="text-slate-900 block">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={SELECT}>
        <option value="">— select —</option>
        {groups.map(([name, items]) => (
          <optgroup key={name} label={name}>
            {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

export function ColorSwatch({ color, onChange, size = 'w-5 h-5', title = 'Pick line color' }) {
  return (
    <input
      type="color" value={isHexColor(color) ? color : '#000000'} onChange={(e) => onChange(e.target.value)} title={title}
      className={`${size} rounded border border-slate-400 p-0 bg-transparent cursor-pointer flex-shrink-0`}
    />
  );
}

// Hex code of a colour. Going away with an unfinished code puts `fallback` back.
export function HexField({ color, fallback, onChange, className = 'px-1 py-0.5' }) {
  return (
    <input
      value={color} spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      onBlur={(e) => { if (!isHexColor(e.target.value.trim())) onChange(fallback); }}
      className={`w-20 bg-white border border-slate-400 rounded ${className} text-slate-800 font-mono uppercase`}
    />
  );
}

// First row of a card: name, colour, and whatever the tab adds, with a delete button on the right.
export function CardHeader({ card, color, onChange, onRemove, afterName, children }) {
  return (
    <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
      <div className="flex items-center gap-2 flex-wrap">
        <input
          value={card.name} onChange={(e) => onChange({ name: e.target.value })}
          className="bg-white border border-slate-300 rounded px-2 py-1 text-sm font-semibold text-slate-900 w-48"
        />
        {afterName}
        <ColorSwatch color={color} onChange={(c) => onChange({ color: c })} size="w-7 h-7" />
        <HexField color={card.color || color} fallback={color} onChange={(c) => onChange({ color: c })} className="px-1.5 py-1 text-xs" />
        {children}
      </div>
      <button onClick={onRemove} className="text-slate-400 hover:text-red-600"><Trash2 size={14} /></button>
    </div>
  );
}

export function OperationSelect({ value, onChange, options }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="bg-white border border-slate-400 rounded px-2 py-1 text-xs text-slate-800">
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );
}

// Tick boxes that choose which results go into the compare plot.
export function ComparePicker({ results, selectedIds, onToggle }) {
  return (
    <div className="flex flex-wrap gap-3 mb-3 text-xs">
      {results.map((r) => (
        <label key={r.id} className="flex items-center gap-1.5">
          <input type="checkbox" checked={selectedIds.includes(r.id)} onChange={() => onToggle(r.id)} className="accent-slate-700" />
          <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: r.lineColor }} />
          {r.name}
        </label>
      ))}
    </div>
  );
}

export const Problem = ({ children }) => (
  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-300 rounded px-3 py-2">{children}</p>
);

// File name made from a card's name.
export const fileNameOf = (name, fallback) => (name || fallback).replace(/[^a-z0-9_-]+/gi, '_');
