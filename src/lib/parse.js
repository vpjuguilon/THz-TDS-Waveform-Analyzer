// Reading two-column time/amplitude files.

import Papa from 'papaparse';

export function parseFileText(text) {
  let rows = Papa.parse(text.trim(), { skipEmptyLines: true, dynamicTyping: true }).data;
  if (rows.length && (!Array.isArray(rows[0]) || rows[0].length < 2)) {
    rows = text.trim().split('\n').map((line) => line.trim().split(/[\s,;]+/).map(Number));
  }
  let startIdx = 0;
  if (rows.length) {
    const r0 = rows[0];
    const looksLikeHeader = r0.some((v) => typeof v !== 'number' || Number.isNaN(v));
    if (looksLikeHeader) startIdx = 1;
  }
  const time = [];
  const amplitude = [];
  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 2) continue;
    const t = Number(r[0]);
    const a = Number(r[1]);
    if (Number.isNaN(t) || Number.isNaN(a)) continue;
    time.push(t);
    amplitude.push(a);
  }
  return { time, amplitude };
}
