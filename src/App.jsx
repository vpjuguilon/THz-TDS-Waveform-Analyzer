// The shell around the tabs: header, tab bar, messages, and the state that has to survive switching tabs
// or that several tabs share. Each tab lives in src/tabs, the calculations in src/lib.

import { useCallback, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import logoUrl from './assets/logo.png';
import { DEFAULT_SETTINGS, defaultPower, makeId, newConductivityCard, newConvolutionCard, newDataset, newMathCard } from './lib/defaults.js';
import { saveFile } from './lib/files.js';
import { parseFileText } from './lib/parse.js';
import { buildSession, readSession } from './lib/session.js';
import { AMP_UNITS, ampFactorOf, scaleNumericString } from './lib/units.js';
import ExportDialog from './components/ExportDialog.jsx';
import ConductivityTab from './tabs/ConductivityTab.jsx';
import ConvolutionTab from './tabs/ConvolutionTab.jsx';
import PowerFitTab from './tabs/PowerFitTab.jsx';
import TdsFftTab from './tabs/TdsFftTab.jsx';
import WaveformMathTab from './tabs/WaveformMathTab.jsx';
import { useCards } from './tabs/useCards.js';

const TABS = [
  ['tds-fft', 'TDS & FFT'],
  ['power-dep', 'Power Fit'],
  ['convolution', 'Convolution'],
  ['arithmetic', 'Waveform Math'],
  ['conductivity', 'Conductivity'],
];

export default function App() {
  const [activeTab, setActiveTab] = useState('tds-fft');
  const [errors, setErrors] = useState([]);
  const [exportRequest, setExportRequest] = useState(null); // plot waiting in the image size dialog

  // Shared by the tabs
  const [datasets, setDatasets] = useState([]); // { id, name, color, visible, width, time, amplitude }
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [snapshots, setSnapshots] = useState([]); // { id, time, entries: [{ id, name, color, value }] }
  const [views, setViews] = useState({}); // plot id → { x, y, mode }: chosen axis ranges and mouse mode

  // Kept here for one tab each, so that nothing is lost on switching
  const [sort, setSort] = useState({ key: null, dir: 'desc' }); // metrics table
  const [power, setPower] = useState(defaultPower);
  const convolution = useCards(newConvolutionCard);
  const math = useCards(newMathCard);
  const conductivity = useCards(newConductivityCard);
  const [signConvention, setSignConvention] = useState('physics'); // e^{-iωt}; 'numpy' is e^{+iωt}
  const [compareUnit, setCompareUnit] = useState('sheet');
  const [session, setSession] = useState({ name: '', status: null }); // status: 'saved' | 'loaded'

  const addError = useCallback((message) => setErrors((prev) => [...prev, message]), []);
  const exportImage = useCallback((wrapRef, name, legend, format) => setExportRequest({ wrapRef, name, legend, format }), []);
  const setView = useCallback((id, patch) => setViews((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } })), []);
  const changeSettings = (patch) => setSettings((prev) => ({ ...prev, ...patch }));

  // What every tab works with. This object changes only when the data or the units do, so cards that an
  // edit doesn't concern aren't redrawn.
  const { windowType, zeroPadFactor, timeUnit, ampUnit } = settings;
  const processing = useMemo(() => ({ windowType, zeroPadFactor, timeUnit }), [windowType, zeroPadFactor, timeUnit]);
  const app = useMemo(() => ({
    datasets, processing, timeUnit, ampUnit, ampFactor: ampFactorOf(ampUnit), ampLabel: AMP_UNITS[ampUnit].label,
    addError, exportImage, setView,
  }), [datasets, processing, timeUnit, ampUnit, addError, exportImage, setView]);

  // Power Fit amplitudes are typed (or copied from snapshots) in the unit on screen, so changing the
  // unit converts them.
  const changeAmpUnit = (next) => {
    const ratio = ampFactorOf(next) / ampFactorOf(ampUnit);
    const convert = (row) => ({ ...row, min: scaleNumericString(row.min, ratio), max: scaleNumericString(row.max, ratio) });
    setPower((prev) => ({ ...prev, datasets: prev.datasets.map((d) => ({ ...d, rows: d.rows.map(convert) })) }));
    changeSettings({ ampUnit: next });
  };

  // One after the other, so datasets appear in the order the files were selected.
  const addFiles = async (files) => {
    for (const file of Array.from(files)) {
      if (/\.json$/i.test(file.name)) {
        addError(`"${file.name}" looks like a session file — use the "Load" button under Session instead of Upload.`);
        continue;
      }
      try {
        const { time, amplitude } = parseFileText(await file.text());
        if (time.length < 8) addError(`Could not read a two-column time/amplitude trace from "${file.name}".`);
        else setDatasets((prev) => [...prev, newDataset(prev.length, { name: file.name.replace(/\.(csv|txt|dat)$/i, ''), time, amplitude })]);
      } catch {
        addError(`Failed to read "${file.name}".`);
      }
    }
  };

  // Copies a Waveform Math result into TDS & FFT, under a name that isn't taken yet.
  const sendToTds = useCallback((result) => setDatasets((prev) => {
    const base = result.name || 'Waveform';
    let name = base;
    for (let n = 2; prev.some((d) => d.name === name); n++) name = `${base} (${n})`;
    return [...prev, newDataset(prev.length, { id: makeId('arithds'), name, color: result.lineColor, time: result.time.slice(), amplitude: result.amplitude.slice() })];
  }), []);

  const saveSession = () => {
    if (!datasets.length) { addError('No datasets loaded to save.'); return; }
    const name = session.name.trim() || 'thz_session';
    const contents = buildSession({
      name, datasets, settings, views, snapshots, power, signConvention,
      convolutionCards: convolution.cards, mathCards: math.cards, conductivityCards: conductivity.cards,
    });
    saveFile(new Blob([JSON.stringify(contents)], { type: 'application/json' }), `${name}.json`, 'JSON session file', 'application/json', ['.json']);
    setSession({ name, status: 'saved' });
  };

  const loadSession = async (file) => {
    let text;
    try { text = await file.text(); } catch { addError(`Failed to read "${file.name}".`); return; }
    let loaded;
    try { loaded = readSession(JSON.parse(text)); } catch { addError(`Couldn't load "${file.name}" — not a valid session file.`); return; }
    setDatasets(loaded.datasets);
    changeSettings(loaded.settings);
    setViews((prev) => ({
      time: { mode: prev.time?.mode, ...loaded.views.time },
      freq: { mode: prev.freq?.mode, ...loaded.views.freq },
    }));
    if (loaded.snapshots) setSnapshots(loaded.snapshots);
    if (loaded.power) setPower((prev) => ({ ...prev, ...loaded.power }));
    if (loaded.convolutionCards) convolution.load(loaded.convolutionCards);
    math.load(loaded.mathCards);
    conductivity.load(loaded.conductivityCards);
    setSignConvention(loaded.signConvention);
    setSession({ name: loaded.name || file.name.replace(/\.json$/i, ''), status: 'loaded' });
  };

  return (
    <div className="min-h-full w-full bg-[#f7f6f3] text-slate-800" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div className="border-b border-slate-400 px-6 py-4">
        <div className="flex items-center gap-4">
          <img src={logoUrl} alt="NIP - THz Team" className="w-20 h-20 flex-shrink-0 rounded-full object-cover" />
          <div>
            <p className="text-2xl font-bold tracking-tight text-slate-700 mb-1">NIP - THz Team</p>
            <div className="flex items-baseline gap-3 flex-wrap">
              <h1 className="text-lg font-semibold tracking-tight text-slate-900">THz Waveform &amp; Spectrum Analyzer</h1>
              <span className="text-xs text-slate-600 font-mono">time-domain · FFT · bandwidth · SNR</span>
            </div>
          </div>
        </div>
      </div>

      <div className="flex gap-1 px-6 pt-3 border-b border-slate-400 bg-[#efede8]">
        {TABS.map(([id, label]) => (
          <button
            key={id} onClick={() => setActiveTab(id)}
            className={`text-sm px-4 py-2 rounded-t border border-b-0 -mb-px transition ${activeTab === id ? 'bg-white border-slate-400 text-slate-900 font-medium' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {errors.length > 0 && (
        <div className="px-6 pt-4 space-y-2">
          {errors.map((message, i) => (
            <div key={i} className="flex items-center justify-between rounded border border-red-400 bg-red-50 px-3 py-2 text-sm text-red-700">
              <span>{message}</span>
              <button onClick={() => setErrors((prev) => prev.filter((_, k) => k !== i))} className="text-red-700 hover:text-red-900"><X size={14} /></button>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'tds-fft' && (
        <TdsFftTab
          app={app} settings={settings} changeSettings={changeSettings} changeAmpUnit={changeAmpUnit} views={views}
          setDatasets={setDatasets} addFiles={addFiles} snapshots={snapshots} setSnapshots={setSnapshots} sort={sort} setSort={setSort}
          session={{ ...session, rename: (name) => setSession({ name, status: null }), save: saveSession, load: loadSession }}
        />
      )}
      {activeTab === 'power-dep' && <PowerFitTab app={app} power={power} setPower={setPower} snapshots={snapshots} />}
      {activeTab === 'convolution' && <ConvolutionTab app={app} views={views} state={convolution} />}
      {activeTab === 'arithmetic' && <WaveformMathTab app={app} views={views} state={math} sendToTds={sendToTds} />}
      {activeTab === 'conductivity' && (
        <ConductivityTab
          app={app} views={views} state={conductivity} signConvention={signConvention} setSignConvention={setSignConvention}
          compareUnit={compareUnit} setCompareUnit={setCompareUnit}
        />
      )}

      <div className="border-t border-slate-400 px-6 py-3">
        <p className="text-[11px] text-slate-500 font-mono">
          Developed by{' '}
          <a href="https://vpjuguilon.github.io" target="_blank" rel="noopener noreferrer" className="text-slate-700 hover:text-slate-900 underline underline-offset-2">vpjuguilon</a>
          {' '}· 2026
        </p>
      </div>

      {exportRequest && <ExportDialog request={exportRequest} onClose={() => setExportRequest(null)} onError={addError} />}
    </div>
  );
}
