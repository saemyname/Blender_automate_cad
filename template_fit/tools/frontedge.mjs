// frontedge.mjs <edge.json> <sheet.svg> [out.svg x0 z0 w]: how far the front face's own outline is from the front view's lines
import { readFileSync, writeFileSync } from 'node:fs';
import { readSheet } from './rebuild.mjs';
import { frontEdge } from './check.mjs';
const [file, sheet, out, X0, Z0, W] = process.argv.slice(2), E = JSON.parse(readFileSync(file, 'utf8')), ff = readSheet(readFileSync(sheet, 'utf8')).find((p) => p.name === 'face_front');
const lines = ff.front, r = frontEdge(E.edge.map(([a, b]) => [[a[0], a[2]], [b[0], b[2]]]), lines);
console.log(`front face outline vs front view: median ${r.med.toFixed(2)}  p90 ${r.p90.toFixed(2)}  p99 ${r.p99.toFixed(2)}  max ${r.max.toFixed(2)} mm;  ${(100 * r.over).toFixed(1)}% of the outline further than 0.3 mm from the drawing`);
if (out) { const x0 = +X0, z0 = +Z0, w = +W; let o = ''; for (const L of lines) o += `<path d="M${L.map((q) => `${q[0]},${-q[1]}`).join('L')}Z" fill="none" stroke="#000" stroke-width="${w / 300}"/>`;
  for (const [a, b] of E.cage) o += `<line x1="${a[0]}" y1="${-a[2]}" x2="${b[0]}" y2="${-b[2]}" stroke="#9ab" stroke-width="${w / 500}"/>`;
  for (const [a, b] of E.edge) o += `<line x1="${a[0]}" y1="${-a[2]}" x2="${b[0]}" y2="${-b[2]}" stroke="#d0301a" stroke-width="${w / 260}"/>`;
  writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="${x0} ${-(z0 + w)} ${w} ${w}"><rect x="${x0}" y="${-(z0 + w)}" width="${w}" height="${w}" fill="#fff"/>${o}</svg>`); }
