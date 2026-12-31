// Reading two-column time/amplitude files.

import Papa from 'papaparse';

const isNumeric = (cell) => (typeof cell === 'number' ? Number.isFinite(cell) : typeof cell === 'string' && cell.trim() !== '' && Number.isFinite(Number(cell)));

// Puts a trace in order of increasing time. Scans saved from the far end of the stage backwards would
// otherwise get a negative time step, and with it negative frequencies.
export function sortByTime(time, amplitude) {
  if (time.every((t, i) => i === 0 || t >= time[i - 1])) return { time, amplitude };
  const order = time.map((_, i) => i).sort((a, b) => time[a] - time[b]);
  return { time: order.map((i) => time[i]), amplitude: order.map((i) => amplitude[i]) };
}

// Takes the first two columns of a comma-, semicolon-, tab- or space-separated file. Rows where either
// is missing or not a number (headers, comments, gaps) are skipped; a missing amplitude is not a zero.
export function parseFileText(text) {
  let rows = Papa.parse(text.trim(), { skipEmptyLines: true, dynamicTyping: true }).data;
  if (rows.length && (!Array.isArray(rows[0]) || rows[0].length < 2)) {
    rows = text.trim().split('\n').map((line) => line.trim().split(/[\s,;]+/));
  }
  const usable = rows.filter((r) => r && isNumeric(r[0]) && isNumeric(r[1]));
  return sortByTime(usable.map((r) => Number(r[0])), usable.map((r) => Number(r[1])));
}
