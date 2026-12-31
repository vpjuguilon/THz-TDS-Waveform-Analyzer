// Exporting a chart as PNG or SVG.

import { saveFile } from './files.js';

export function sanitizeSvgAttrs(el) {
  if (el.attributes) {
    for (let i = 0; i < el.attributes.length; i++) {
      const attr = el.attributes[i];
      if (typeof attr.value === 'string' && /NaN|Infinity/.test(attr.value)) {
        el.setAttribute(attr.name, attr.name === 'opacity' || attr.name === 'fill-opacity' || attr.name === 'stroke-opacity' ? '1' : '0');
      }
    }
  }
  for (let i = 0; i < el.childNodes.length; i++) {
    if (el.childNodes[i].nodeType === 1) sanitizeSvgAttrs(el.childNodes[i]);
  }
}

export function buildExportSvg(originalSvg, legendItems, fallbackWidth, fallbackHeight) {
  const ns = 'http://www.w3.org/2000/svg';
  let width = Number(originalSvg.getAttribute('width'));
  let heightAttr = Number(originalSvg.getAttribute('height'));
  if (!Number.isFinite(width) || width <= 0) width = fallbackWidth || 600;
  if (!Number.isFinite(heightAttr) || heightAttr <= 0) heightAttr = fallbackHeight || 300;

  // The live chart reserves extra vertical space for its on-screen HTML legend, which isn't
  // part of the cloned SVG — use the actual x-axis position instead of the raw container height
  // so we don't leave a big blank gap before our own drawn legend.
  let plotBottom = heightAttr;
  const axisLine = originalSvg.querySelector('.recharts-yAxis line.recharts-cartesian-axis-line');
  if (axisLine) {
    const y1 = parseFloat(axisLine.getAttribute('y1'));
    const y2 = parseFloat(axisLine.getAttribute('y2'));
    if (Number.isFinite(y1) && Number.isFinite(y2)) plotBottom = Math.max(y1, y2);
  }
  const contentBottom = Math.min(heightAttr, plotBottom + 42); // room for x-axis tick labels + axis title

  const legendRowH = 22;
  const legendH = legendItems.length ? legendRowH + 14 : 0;
  const PAD = 18; // breathing room between the plot border and the image edge
  const innerW = width;
  const innerH = contentBottom + legendH;
  const totalW = innerW + PAD * 2;
  const totalH = innerH + PAD * 2;

  const newSvg = document.createElementNS(ns, 'svg');
  newSvg.setAttribute('xmlns', ns);
  newSvg.setAttribute('width', totalW);
  newSvg.setAttribute('height', totalH);
  newSvg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
  newSvg.setAttribute('font-family', 'Inter, Arial, Helvetica, sans-serif');
  newSvg.style.fontFamily = 'Inter, Arial, Helvetica, sans-serif';

  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('x', 0);
  bg.setAttribute('y', 0);
  bg.setAttribute('width', totalW);
  bg.setAttribute('height', totalH);
  bg.setAttribute('fill', '#ffffff');
  newSvg.appendChild(bg);

  const cloned = originalSvg.cloneNode(true);
  // Strip leftover hover/tooltip artifacts (e.g. the cursor guide line, active-point highlight)
  // that shouldn't appear in a static export if the mouse happened to be over the chart.
  cloned.querySelectorAll('.recharts-tooltip-cursor, .recharts-active-dot').forEach((el) => el.remove());
  const g = document.createElementNS(ns, 'g');
  g.setAttribute('transform', `translate(${PAD}, ${PAD})`);
  while (cloned.firstChild) g.appendChild(cloned.firstChild);
  newSvg.appendChild(g);

  if (legendItems.length) {
    let x = 10 + PAD;
    const y = contentBottom + 22 + PAD;
    legendItems.forEach((item) => {
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', x);
      rect.setAttribute('y', y - 9);
      rect.setAttribute('width', 10);
      rect.setAttribute('height', 10);
      rect.setAttribute('fill', item.color);
      newSvg.appendChild(rect);

      const parts = item.parts || [{ text: item.name }];
      const text = document.createElementNS(ns, 'text');
      text.setAttribute('x', x + 14);
      text.setAttribute('y', y);
      text.setAttribute('font-size', '11');
      text.setAttribute('font-family', 'Inter, sans-serif');
      text.setAttribute('fill', '#334155');
      parts.forEach((part) => {
        const tspan = document.createElementNS(ns, 'tspan');
        if (part.dy != null) tspan.setAttribute('dy', part.dy);
        if (part.fontSize != null) tspan.setAttribute('font-size', part.fontSize);
        tspan.textContent = part.text;
        text.appendChild(tspan);
      });
      newSvg.appendChild(text);

      const totalLen = parts.reduce((sum, p) => sum + p.text.length, 0);
      x += 24 + totalLen * 6;
    });
  }

  sanitizeSvgAttrs(newSvg);

  return { svgEl: newSvg, width: totalW, height: totalH };
}

export async function exportChart(wrapRef, name, legendItems, format, onError, dims) {
  const el = wrapRef.current;
  if (!el) {
    onError(`Couldn't find a chart to export for "${name}".`);
    return;
  }

  const resizing = dims && dims.width > 0 && dims.height > 0;
  let restoreWidth = null;
  let restoreHeight = null;
  if (resizing) {
    restoreWidth = el.style.width;
    restoreHeight = el.style.height;
    el.style.width = `${dims.width}px`;
    el.style.height = `${dims.height}px`;
    // Give ResponsiveContainer's resize observer (and recharts' own re-render) time to catch up
    // to the new size before we read the SVG — otherwise we'd capture the old layout.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await new Promise((resolve) => setTimeout(resolve, 60));
  }

  try {
    const originalSvg = el.querySelector('svg');
    if (!originalSvg) {
      onError(`Couldn't find a chart to export for "${name}".`);
      return;
    }
    const fallbackWidth = resizing ? dims.width : (el.clientWidth || 600);
    const fallbackHeight = resizing ? dims.height : (el.clientHeight || 300);
    const { svgEl, width, height } = buildExportSvg(originalSvg, legendItems, fallbackWidth, fallbackHeight);
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgEl);

    if (format === 'svg') {
      const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      saveFile(svgBlob, `${name}.svg`, 'SVG image', 'image/svg+xml', ['.svg']);
      return;
    }

    let dataUrl;
    try {
      const base64 = btoa(unescape(encodeURIComponent(svgStr)));
      dataUrl = `data:image/svg+xml;base64,${base64}`;
    } catch (err) {
      onError(`Couldn't render "${name}" as PNG. Try SVG export instead.`);
      return;
    }

    await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const scale = 2;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => {
          if (blob) {
            saveFile(blob, `${name}.png`, 'PNG image', 'image/png', ['.png']);
            resolve();
            return;
          }
          try {
            const pngDataUrl = canvas.toDataURL('image/png');
            const byteStr = atob(pngDataUrl.split(',')[1]);
            const arr = new Uint8Array(byteStr.length);
            for (let i = 0; i < byteStr.length; i++) arr[i] = byteStr.charCodeAt(i);
            saveFile(new Blob([arr], { type: 'image/png' }), `${name}.png`, 'PNG image', 'image/png', ['.png']);
          } catch (err) {
            onError(`Couldn't render "${name}" as PNG. Try SVG export instead.`);
          }
          resolve();
        }, 'image/png');
      };
      img.onerror = () => {
        onError(`Couldn't render "${name}" as PNG. Try SVG export instead.`);
        resolve();
      };
      img.src = dataUrl;
    });
  } finally {
    if (resizing) {
      el.style.width = restoreWidth;
      el.style.height = restoreHeight;
    }
  }
}
