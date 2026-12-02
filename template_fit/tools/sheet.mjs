// Lays out a drawing sheet for any set of parts: the assembled views for people to read,
// then every part on its own, as closed outlines seen from the front, the top and the side.
// The per-part outlines are what the program reads back. Inside each part group the coordinates
// are the frame's own millimetres (y flipped), so a part's place in the assembly is in the drawing.
import { project } from './project.mjs';
import { outline, depthRange, trace } from './outline.mjs';
import { hull } from '../hull.js';

export const VIEWS = { front: { u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] }, top: { u: [1, 0, 0], v: [0, 0, -1], w: [0, 1, 0] }, side: { u: [0, 0, -1], v: [0, 1, 0], w: [1, 0, 0] } };
const f = (n) => (Math.round(n * 100) / 100).toString();
const d = (lines, closed) => lines.filter((l) => l.length > 1).map((l) => `M${l.map(([x, y]) => `${f(x)} ${f(-y)}`).join('L')}${closed ? 'Z' : ''}`).join('');
const bounds = (lines) => { let a = Infinity, b = Infinity, c = -Infinity, e = -Infinity; for (const l of lines) for (const [x, y] of l) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); e = Math.max(e, y); } return [a, b, c, e]; };

// Where a plate is thicker than its plain sheet (a nose pad, an end piece): drawn dashed on its
// front view, the way hidden features are drawn on a real sheet.
export function raised(solid, front, top, side) {
  const model = hull(front, top, side, { mode: 'plate', cell: 3, relax: 0 }).model, r = depthRange(solid, VIEWS.front, 0.25), mask = new Uint8Array(r.nx * r.ny);
  for (let j = 0; j < r.ny; j++) for (let i = 0; i < r.nx; i++) { const k = j * r.nx + i; if (r.hi[k] === -Infinity) continue; if (r.hi[k] - r.lo[k] - model.base(r.x0 + (i + 0.5) * r.S, r.y0 + (j + 0.5) * r.S) > 0.8) mask[k] = 1; }
  return trace(mask, r.nx, r.ny, r.x0, r.y0, r.S).filter((l) => l.length > 14);
}

export function partsSheet(parts, meta) {
  const W = 594, M = 16, GAP = 12, items = [];
  // assembled views
  for (const v of ['top', 'front', 'side']) {
    const r = project(parts, VIEWS[v]), all = [...r.solid, ...r.lens];
    items.push({ label: `${v.toUpperCase()} VIEW`, box: bounds(all), body: `<path class="ln" d="${d(r.solid)}"/><path class="ln thin" d="${d(r.lens)}"/>`, attrs: `data-assembly="${v}"`, big: true });
  }
  // every part, three outlines each
  for (const p of parts) {
    const o = Object.fromEntries(['front', 'top', 'side'].map((v) => [v, outline(p.solid, VIEWS[v])]));
    const dashed = p.build === 'plate' ? raised(p.solid, o.front, o.top, o.side) : [];
    let note = '';
    if (p.build === 'shell') { const r = depthRange(p.solid, VIEWS.front, 0.25), t = []; for (let k = 0; k < r.hi.length; k++) if (r.hi[k] > -Infinity) t.push(r.hi[k] - r.lo[k]); t.sort((a, b) => a - b); note = f(Math.round(t[t.length >> 1] * 20) / 20); }
    for (const v of ['front', 'top', 'side']) {
      const extra = v === 'front' && dashed.length ? `<path class="hid" data-raised="1" d="${d(dashed, true)}"/>` : '';
      items.push({ label: v === 'front' ? `${p.name.toUpperCase()} · front${note ? ` · t ${note}` : ''}` : v, box: bounds(o[v]), body: `<path class="ln" fill-rule="evenodd" d="${d(o[v], true)}"/>${extra}`, attrs: `data-part="${p.name}" data-material="${p.material}" data-build="${p.build || 'solid'}"${note ? ` data-thickness="${note}"` : ''} data-view="${v}"` });
    }
  }
  // flow layout, row by row
  let x = M, y = 34, rowH = 0; const out = [];
  for (const it of items) {
    const w = it.box[2] - it.box[0], h = it.box[3] - it.box[1];
    if (x + w > W - M) { x = M; y += rowH + GAP + 6; rowH = 0; }
    out.push(`<text class="${it.big ? 'h' : 't'}" x="${f(x)}" y="${f(y - 2)}">${it.label}</text><g ${it.attrs} transform="translate(${f(x - it.box[0])} ${f(y + 2 + it.box[3])})">${it.body}</g>`);
    x += Math.max(w, it.label.length * 1.5) + GAP; rowH = Math.max(rowH, h + 2);
  }
  const H = y + rowH + M + 8;
  const rows = meta.rows.map(([k, v], i) => `<text class="t" x="${f(330 + (i % 3) * 86)}" y="${f(13 + Math.floor(i / 3) * 4.4)}">${k}: <tspan class="v">${v}</tspan></text>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${f(H)}" width="${W}mm" height="${f(H)}mm" data-standard="acad-2">
<style>
  .ln{fill:none;stroke:#111;stroke-width:.24;stroke-linejoin:round;stroke-linecap:round} .thin{stroke-width:.12} .hid{fill:none;stroke:#111;stroke-width:.14;stroke-dasharray:1 .7}
  .t{font:2.6px Helvetica,Arial,sans-serif;fill:#111} .v{font-weight:700} .h{font:700 3.4px Helvetica,Arial,sans-serif;fill:#111}
  .big{font:700 7px Helvetica,Arial,sans-serif;fill:#111;letter-spacing:.8px}
</style>
<rect x="0" y="0" width="${W}" height="${f(H)}" fill="#fff"/>
<rect class="ln" x="8" y="6" width="${W - 16}" height="${f(H - 12)}"/><path class="ln" d="M8 24H${W - 8}M150 6V24M320 6V24"/>
<text class="big" x="14" y="18">FRAME SPEC</text>
<text class="t" x="154" y="12">STYLE</text><text class="h" x="154" y="19">${meta.name}</text>
<text class="t" x="230" y="12">SCALE 1:1 · mm</text><text class="h" x="230" y="19">ACAD-2</text>
<g id="spec">${rows}</g>
${out.join('\n')}
</svg>
`;
}
