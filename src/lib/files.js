// Saving files from the browser.

import Papa from 'papaparse';
import { roundSig } from './format.js';
import { interpolateSeries } from './traces.js';

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Lets the person pick a folder and file name via the browser's native Save As dialog
// (Chrome/Edge). Falls back to a plain auto-download (browser's default downloads folder,
// fixed name) on browsers that don't support the File System Access API, e.g. Firefox/Safari.
export async function saveFile(blob, suggestedName, description, mimeType, extensions) {
  if (typeof window !== 'undefined' && window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName,
        types: [{ description, accept: { [mimeType]: extensions } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') return false; // user cancelled the dialog — not an error
      // Fall through to plain download if the picker itself failed for some other reason.
    }
  }
  downloadBlob(blob, suggestedName);
  return true;
}

export function saveCsv(rows, filename) {
  return saveFile(new Blob([Papa.unparse(rows)], { type: 'text/csv;charset=utf-8' }), filename, 'CSV file', 'text/csv', ['.csv']);
}

// Several curves on one x grid, interpolated where they have data and blank where they don't.
export function exportCsvGrid(header, xGrid, seriesList, filename) {
  const columns = seriesList.map((s) => interpolateSeries(s.xs, s.ys, xGrid));
  const rows = [header];
  for (let i = 0; i < xGrid.length; i++) {
    const row = [roundSig(xGrid[i])];
    columns.forEach((col) => row.push(typeof col[i] === 'number' ? roundSig(col[i]) : ''));
    rows.push(row);
  }
  saveCsv(rows, filename);
}
