// Drawing in, part meshes out.   node tools/rebuild.mjs <sheet.svg> <outDir>
// Reads an ACAD-2 sheet without a browser (its outlines are plain M/L/Z paths), rebuilds every part
// with hull.js and writes one OBJ per part (millimetres) plus parts.json for the Blender step.
import { hull } from '../hull.js';

export function readSheet(svg) {
  const parts = new Map();
  for (const g of svg.matchAll(/<g ([^>]*data-part[^>]*)>([\s\S]*?)<\/g>/g)) {
    const a = Object.fromEntries([...g[1].matchAll(/data-([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const p = parts.get(a.part) || parts.set(a.part, { name: a.part, material: a.material || 'acetate', build: a.build || 'solid' }).get(a.part);
    if (a.thickness) p.thickness = +a.thickness;
    if (a.lean) { p.lean = +a.lean; p.pivot = (a.pivot || '0,0').split(',').map(Number); }      // top view drawn square to a front that leans (see pdfsheet.mjs)
    for (const path of g[2].matchAll(/<path ([^>]*?)\sd="([^"]*)"/g)) {
      const loops = path[2].split('M').filter((s) => s.trim()).map((s) => s.replace(/Z/g, '').split('L').map((q) => { const [x, y] = q.trim().split(/[ ,]+/).map(Number); return [x, -y]; }));
      if (/data-raised/.test(path[1])) p.raised = loops; else p[a.view] = loops;
    }
  }
  const fin = svg.match(/<svg[^>]*data-finish='([^']*)'/);                                       // how the acetate looks (colour, pattern, how clear): carried to the cage file
  if (fin) for (const p of parts.values()) if (p.material === 'acetate') p.finish = JSON.parse(fin[1]);
  return [...parts.values()];
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const { readFileSync, writeFileSync, mkdirSync } = await import('node:fs');
  const [, , sheet, out] = process.argv, parts = readSheet(readFileSync(sheet, 'utf8')); mkdirSync(out, { recursive: true });
  const meta = [];
  for (const p of parts) {
    const t = Date.now(), h = hull(p.front, p.top, p.side, { mode: p.build, thickness: p.thickness, raised: p.raised });
    let o = `o ${p.name}\n`; for (let i = 0; i < h.pos.length; i += 3) o += `v ${h.pos[i].toFixed(4)} ${h.pos[i + 1].toFixed(4)} ${h.pos[i + 2].toFixed(4)}\n`;
    for (let i = 0; i < h.idx.length; i += 3) o += `f ${h.idx[i] + 1} ${h.idx[i + 1] + 1} ${h.idx[i + 2] + 1}\n`;
    writeFileSync(`${out}/${p.name}.obj`, o);
    meta.push({ name: p.name, material: p.material, build: p.build, file: `${p.name}.obj`, tris: h.idx.length / 3 });
    console.log(p.name.padEnd(20), p.build.padEnd(6), `${h.idx.length / 3} tris`, `${Date.now() - t} ms`);
  }
  writeFileSync(`${out}/parts.json`, JSON.stringify(meta, null, 1));
}
