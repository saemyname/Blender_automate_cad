// An outline drawing made a little wider or taller, as three views that agree with each other.
//   node tools/variantsheet.mjs <source sheet.svg> <out sheet.svg> <name> [wide = 1] [tall = 1]
// What is kept from the source sheet: the front outline, the lens openings, the lens, the top view of the front and both views of the
// temples. What is left out: the hinge pin and the nose pad profile (outlines only). What is made new: the side view of the front. It is
// worked out from the other two views (what the standing front shows from the side at each height, turned by the lean about the point
// where the temple meets it), and the temple is put at the height of the end piece it joins. So after the build the turned front needs
// no slide.
import { readFileSync, writeFileSync } from 'node:fs';
import { readSheet } from './rebuild.mjs';
import { sheet } from './pdfsheet.mjs';

const [, , src, out, name = 'VARIANT', wide = '1', tall = '1'] = process.argv, sx = +wide, sy = +tall;
if (!src || !out) { console.log('usage: node tools/variantsheet.mjs <source sheet.svg> <out sheet.svg> <name> [wide] [tall]'); process.exit(1); }
const P = new Map(readSheet(readFileSync(src, 'utf8')).map((p) => [p.name, p])), ff = P.get('face_front');
const area = (L) => Math.abs(L.reduce((t, p, i) => t + p[0] * L[(i + 1) % L.length][1] - L[(i + 1) % L.length][0] * p[1], 0) / 2), box = (L) => [Math.min(...L.map((q) => q[0])), Math.min(...L.map((q) => q[1])), Math.max(...L.map((q) => q[0])), Math.max(...L.map((q) => q[1]))];
const inside = (L, x, y) => { let c = false; for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) c = !c; } return c; };
const X = (L) => L.map(([x, y]) => [x * sx, y]), XY = (L) => L.map(([x, y]) => [x * sx, y * sy]), H = (L, dy = 0) => L.map(([d, h]) => [d, h * sy + dy]);

// front and top, stretched
const front = ff.front.map(XY), top = ff.top.map(X), outer = front.slice().sort((a, b) => area(b) - area(a))[0], cuts = front.filter((L) => L !== outer);
// the top view, read at one x: the foremost and the rearmost material there
const span = (x) => { let lo = Infinity, hi = -Infinity; for (const L of top) for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; if (a[0] > x !== b[0] > x) { const d = a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]); lo = Math.min(lo, d); hi = Math.max(hi, d); } } return [lo, hi]; };
const ob = box(outer), ths = []; for (let x = 0; x < ob[2]; x += 0.5) { const [lo, hi] = span(x); if (hi > lo) ths.push(hi - lo); } const sheetT = ths.sort((a, b) => a - b)[ths.length >> 1];
const holeX = Math.max(...cuts.filter((L) => box(L)[0] + box(L)[2] > 0).sort((a, b) => area(b) - area(a))[0].map((q) => q[0]));
let xs = ob[2]; for (let x = holeX; x < ob[2]; x += 0.1) { const [lo, hi] = span(x); if (hi - lo > 1.6 * sheetT) { xs = x; break; } }           // where the end piece begins, from above
const endY = outer.filter((q) => q[0] > ob[2] - 0.3).map((q) => q[1]), lug = [Math.min(...endY), Math.max(...endY)], lugMid = (lug[0] + lug[1]) / 2;
// the temple goes to the height of the end piece it joins; the front turns about that height, at the depth where the temple starts
const ts = (P.get('left_temple') || P.get('right_temple')).side, tp = ts.flat(), d0 = Math.min(...tp.map((q) => q[0])), butt = tp.filter((q) => q[0] < d0 + 1.5).map((q) => q[1] * sy), dy = lugMid - (Math.min(...butt) + Math.max(...butt)) / 2;
const JOIN = ff.pivot[1], lean = ff.lean, a = (lean * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
// the side view of the front, from the other two
const fr = [], bk = []; for (let y = ob[1] - 0.2; y <= ob[3] + 0.2; y += 0.4) { let lo = Infinity, hi = -Infinity; for (let x = 0; x <= ob[2]; x += 0.25) { if (!inside(outer, x, y) || cuts.some((L) => inside(L, x, y))) continue; const [n, f] = span(Math.min(x, ob[2] - 0.05)); if (!(f > n)) continue;
    lo = Math.min(lo, n); hi = Math.max(hi, x >= xs && y >= lug[0] - 0.6 && y <= lug[1] + 0.6 ? f : n + sheetT); } if (Number.isFinite(lo)) { fr.push([lo, y]); bk.push([hi, y]); } }
const sideFace = [...fr, ...bk.reverse()].map(([d, h]) => [JOIN + (d - JOIN) * co - (h - lugMid) * si, lugMid + (h - lugMid) * co + (d - JOIN) * si]);

const parts = [
  { name: 'face_front', material: 'acetate', build: 'plate', front, top, side: [sideFace], lean, pivot: [lugMid, JOIN] },
  { name: 'lenses', material: 'lens', build: 'shell', front: P.get('lenses').front.map(XY) },
  ...['left_temple', 'right_temple'].filter((n) => P.has(n)).map((n) => ({ name: n, material: 'acetate', build: 'solid', top: P.get(n).top.map(X), side: P.get(n).side.map((L) => H(L, dy)) })),
];
writeFileSync(out, sheet(parts, name).replace('read from the drawing PDF', sx === 1 && sy === 1 ? 'outlines only: front, top, side' : `outlines only: front, top, side (${sx} x as wide, ${sy} x as tall)`).replace('data-source="pdf"', 'data-source="variant"'));
console.log(`${out}: ${(ob[2] - ob[0]).toFixed(1)} wide, ${(ob[3] - ob[1]).toFixed(1)} tall (source ${((ob[2] - ob[0]) / sx).toFixed(1)} x ${((ob[3] - ob[1]) / sy).toFixed(1)}); sheet ${sheetT.toFixed(1)} thick, end piece from x ${xs.toFixed(1)}, ${(lug[1] - lug[0]).toFixed(1)} tall; temple moved ${dy.toFixed(2)} mm up to its height; lean ${lean} deg about height ${lugMid.toFixed(1)}, depth ${JOIN}`);
