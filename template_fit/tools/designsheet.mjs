// Draws a three-view sheet for a frame design.   node tools/designsheet.mjs [name ...]
// A design is a traced front view (tools/trace.py -> data/designs/<picture>.json) and a few numbers (data/designs/designs.json): the bend
// and thickness of the front, the lean, and the temples. From those this draws the top view of the front and both views of the temples;
// tools/variantsheet.mjs then works out the side view of the front, and the sheet is written to data/variants/<name>-sheet.svg.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { sheet } from './pdfsheet.mjs';

const here = new URL('..', import.meta.url).pathname, designs = JSON.parse(readFileSync(`${here}data/designs/designs.json`, 'utf8'));
const lerp = (pts, s) => { for (let i = 1; i < pts.length; i++) if (s <= pts[i][0]) { const [a, va] = pts[i - 1], [b, vb] = pts[i]; return va + ((vb - va) * (s - a)) / (b - a); } return pts[pts.length - 1][1]; };
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

function draw(name, D) {
  const T = JSON.parse(readFileSync(`${here}data/designs/${D.picture}.json`, 'utf8')), outer = T.outer[0], hole = T.holes[1];
  const W = Math.max(...outer.map((q) => q[0])), holeIn = Math.min(...hole.map((q) => q[0])), tw = D.temple.width;
  // ---- the front from above: [x, depth]. Its face follows one even curve; its back runs a sheet's thickness behind, with the nose pads and the end piece standing further back.
  const face = (x) => (x * x) / (2 * D.radius), padX = holeIn + 0.6, pad = (x) => { const u = Math.abs(x - padX) / D.pad[1]; return u < 1 ? D.pad[0] * Math.cos((u * Math.PI) / 2) ** 2 : 0; };
  const xe = W - tw, join = Math.round((face(W) + D.sheet + D.reach) * 10) / 10, back = (x) => { const b = face(x) + D.sheet + pad(x); return b + (join - b) * smooth((x - (xe - 2.2)) / 2.2); };
  const half = []; for (let x = 0; x < W - 0.8; x += 0.25) half.push([x, face(x)]);
  for (let a = 0; a <= 6; a++) { const t = (a / 6) * (Math.PI / 2); half.push([W - 0.8 + 0.8 * Math.sin(t), face(W - 0.8) + 0.8 - 0.8 * Math.cos(t)]); }      // the outer front corner, rounded
  half.push([W, join]); for (let x = W - 0.25; x > 0; x -= 0.25) half.push([x, back(x)]); half.push([0, back(0)]);
  const top = [...half, ...half.slice(1, -1).reverse().map(([x, d]) => [-x, d])];
  // ---- a temple: its line seen from the side (depth, height) bends down behind the ear; seen from above (x, depth) it leans in towards the tip.
  const t = D.temple, straight = t.bend, R = t.radius, len = t.length;
  const line = (s) => { if (s <= straight) return { d: join + s, y: -t.drop * s, a: Math.atan(t.drop) }; const a0 = Math.atan(t.drop), a = a0 + (s - straight) / R; return { d: join + straight + R * (Math.sin(a) - Math.sin(a0)), y: -t.drop * straight - R * (Math.cos(a0) - Math.cos(a)), a }; };
  const tall = (s) => lerp(t.height.map(([u, v]) => [u * len, v]), s), wide = (s) => lerp([[0, tw], [len * 0.4, tw * 0.82], [len, tw * 0.64]], s);
  const cx = (s) => W - tw / 2 + t.out * Math.sin((Math.min(s, 0.6 * len) / (0.6 * len)) * Math.PI) - t.in * smooth((s - 0.42 * len) / (0.58 * len)) * ((s - 0.42 * len) / (0.58 * len));
  const up = [], dn = [], lo = [], hi = [];
  for (let s = 0; s <= len - 0.001; s += 0.3) { const p = line(s), h = tall(s) / 2, w = wide(s) / 2; up.push([p.d + Math.sin(p.a) * h, p.y + Math.cos(p.a) * h]); dn.push([p.d - Math.sin(p.a) * h, p.y - Math.cos(p.a) * h]); lo.push([cx(s) - w, p.d]); hi.push([cx(s) + w, p.d]); }
  // the tip, rounded, in both views
  const tipS = (() => { const p = line(len), h = tall(len) / 2, o = []; for (let k = 1; k < 10; k++) { const b = Math.PI / 2 - (k / 10) * Math.PI; o.push([p.d + Math.cos(p.a) * h * Math.cos(b) * 0.45 + Math.sin(p.a) * h * Math.sin(b), p.y - Math.sin(p.a) * h * Math.cos(b) * 0.45 + Math.cos(p.a) * h * Math.sin(b)]); } return o; })();
  const tipT = (() => { const p = line(len), w = wide(len) / 2, o = []; for (let k = 1; k < 8; k++) { const b = (k / 8) * Math.PI; o.push([cx(len) + w * Math.cos(b), p.d + w * 0.9 * Math.sin(b)]); } return o; })();
  const side = [...up, ...tipS, ...dn.reverse()], leftTop = [...hi, ...tipT, ...lo.reverse()];
  const parts = [
    { name: 'face_front', material: 'acetate', build: 'plate', front: [outer, ...T.holes], top: [top], lean: D.lean, pivot: [0, join] },
    { name: 'lenses', material: 'lens', build: 'shell', front: T.lenses },
    { name: 'left_temple', material: 'acetate', build: 'solid', top: [leftTop], side: [side] },
    { name: 'right_temple', material: 'acetate', build: 'solid', top: [leftTop.map(([x, d]) => [-x, d])], side: [side] },
  ];
  const tmp = `${mkdtempSync(`${tmpdir()}/sheet-`)}/base.svg`, out = `${here}data/variants/${name}-sheet.svg`;
  writeFileSync(tmp, sheet(parts, name));
  console.log(execFileSync('node', [`${here}tools/variantsheet.mjs`, tmp, out, D.title || name], { encoding: 'utf8' }).trim());
  if (D.finish) writeFileSync(out, readFileSync(out, 'utf8').replace('<svg ', `<svg data-finish='${JSON.stringify(D.finish)}' `));
}

const want = process.argv.slice(2);
for (const [name, D] of Object.entries(designs)) if (!want.length || want.includes(name)) draw(name, D);
