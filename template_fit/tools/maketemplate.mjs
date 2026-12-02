// Makes the template's temples, core wires and hinges, from numbers only (no mesh is read).
//   node tools/maketemplate.mjs <cage.json>
// Replaces those parts in the cage file and leaves the others as they are. Every face is a quad.
// Axes as in every cage file: x right (the left temple is on +x), y up, z forward (so z < 0 is behind the front). Millimetres.
import { readFileSync, writeFileSync } from 'node:fs';

const r4 = (n) => Math.round(n * 1e4) / 1e4;

// ---------- pieces ----------
// A tube: rings of the same vertex count, joined side by side, each end closed by a strip of quads.
function tube(rings) {
  const n = rings[0].length, verts = rings.flat(), faces = [];
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < n; k++) faces.push([i * n + k, (i + 1) * n + k, (i + 1) * n + ((k + 1) % n), i * n + ((k + 1) % n)]);
  const cap = (base, flip) => { for (let k = 0; k < n / 2 - 1; k++) { const f = [base + k, base + k + 1, base + n - 2 - k, base + n - 1 - k]; faces.push(flip ? f.reverse() : f); } };
  cap(0, false); cap((rings.length - 1) * n, true);
  return { verts, faces };
}
const join = (...ps) => { const verts = [], faces = []; for (const p of ps) { const o = verts.length; verts.push(...p.verts); faces.push(...p.faces.map((f) => f.map((i) => i + o))); } return { verts, faces }; };
const mirrorX = (p) => ({ verts: p.verts.map(([x, y, z]) => [-x, y, z]), faces: p.faces.map((f) => f.slice().reverse()) });

// A flat piece standing on the xz plane, from y0 to y1: its outline (even count, read as pairs from both ends) and a small rounding of its edges.
function slab(outline, y0, y1, e = 0.12) {
  const c = outline.reduce((a, [x, z]) => [a[0] + x / outline.length, a[1] + z / outline.length], [0, 0]);
  const inset = (d) => outline.map(([x, z]) => { const dx = c[0] - x, dz = c[1] - z, l = Math.hypot(dx, dz) || 1, k = Math.min(d, l * 0.5); return [x + (dx / l) * k, z + (dz / l) * k]; });
  const ring = (L, y) => L.map(([x, z]) => [x, y, z]);
  return tube([ring(inset(e), y0), ring(outline, y0 + e), ring(outline, y1 - e), ring(inset(e), y1)]);
}
// An outline: a bar from A to B, w wide, its end at B round. Points go up one side, round B and back down the other.
function stadium(A, B, w, side = 4, arc = 6) {
  const d = [B[0] - A[0], B[1] - A[1]], l = Math.hypot(...d), u = [d[0] / l, d[1] / l], n = [-u[1], u[0]], h = w / 2, out = [];
  for (let i = 0; i < side; i++) { const t = (i / side) * l; out.push([A[0] + u[0] * t + n[0] * h, A[1] + u[1] * t + n[1] * h]); }
  for (let j = 0; j < arc; j++) { const a = Math.PI / 2 - ((j + 0.5) * Math.PI) / arc; out.push([B[0] + (u[0] * Math.cos(a) + n[0] * Math.sin(a)) * h, B[1] + (u[1] * Math.cos(a) + n[1] * Math.sin(a)) * h]); }
  for (let i = side - 1; i >= 0; i--) { const t = (i / side) * l; out.push([A[0] + u[0] * t - n[0] * h, A[1] + u[1] * t - n[1] * h]); }
  return out;
}
const circle = (c, r, n = 12) => Array.from({ length: n }, (_, k) => { const a = ((k + 0.5) * 2 * Math.PI) / n; return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]; });

// ---------- the temple ----------
// Its centre line, seen from the side (z, y) and from above (z, x), as a function of the distance along it.
const FRONT = -9.4, BEND = -108, LEN = 148;
function spine(s) {
  // straight, falling a little, to the ear bend; then an even curve down to the tip
  const straight = FRONT - BEND, drop = 0.012;
  if (s <= straight) return { z: FRONT - s, y: 10.6 - drop * s, a: Math.atan(drop) };
  const R = 42, t = (s - straight) / R, a0 = Math.atan(drop), a = a0 + t;
  const z = BEND - R * (Math.sin(a) - Math.sin(a0)), y = 10.6 - drop * straight - R * (Math.cos(a0) - Math.cos(a));
  return { z, y, a };
}
// across (x) and up-down size along the length, and the sideways path seen from above
const lerp = (pts, s) => { for (let i = 1; i < pts.length; i++) if (s <= pts[i][0]) { const [a, va] = pts[i - 1], [b, vb] = pts[i]; return va + ((vb - va) * (s - a)) / (b - a); } return pts[pts.length - 1][1]; };
const height = (s) => lerp([[0, 11.2], [14, 9.6], [45, 7.2], [95, 5.6], [LEN - 12, 4.6], [LEN, 4.2]], s);
const width = (s) => lerp([[0, 4.0], [30, 3.6], [95, 3.2], [LEN, 3.0]], s);
const sideX = (s) => lerp([[0, 70.5], [40, 71.4], [80, 71.6], [100, 70.9], [125, 68.2], [LEN, 61.8]], s);

// the cross-section: twelve points, a rectangle whose corners round off once subdivided (k: how far the corner points sit from the corner)
function section(s, w, h, k = 0.78) {
  const p = spine(s), x0 = sideX(s), n = [-Math.sin(p.a), Math.cos(p.a)];                // n: up, square to the line in the side view, as (z, y)
  const q = [[1, 0], [1, k], [k, 1], [0, 1], [-k, 1], [-1, k], [-1, 0], [-1, -k], [-k, -1], [0, -1], [k, -1], [1, -k]];
  return q.map(([a, b]) => [r4(x0 + (a * w) / 2), r4(p.y + (b * h) / 2 * n[1]), r4(p.z + (b * h) / 2 * n[0])]);
}
function stations(len, dense) {
  const s = [0, 0.35, 1.4, 3.5, 7]; let v = 7;
  while (v < len - 7) { const step = dense(v); v += step; if (v < len - 6) s.push(v); }
  s.push(len - 5, len - 2.2, len);
  return s;
}
const bendAt = FRONT - BEND;
const temple = () => tube(stations(LEN, (v) => (Math.abs(v - bendAt - 12) < 22 ? 4.5 : 7.5)).map((s) => section(s, width(s), height(s))));
// the core wire: a thin blade inside the temple, taller where the hinge holds it
const core = () => { const end = LEN - 9; return tube(stations(end, (v) => (Math.abs(v - bendAt - 12) < 22 ? 4.5 : 8)).map((s) => section(s + 0.8, 0.8, s < 9 ? 4.2 : s < 15 ? 4.2 - ((s - 9) / 6) * 2.6 : 1.6, 0.5))); };

// ---------- the hinge ----------
// Three knuckles on one upright pin: two on the front (top and bottom), one on the temple between them. The pin sits inside the temple's line.
const PIN = [66.9, -13.9], R = 1.05, Y = [9.25, 10.05, 10.15, 11.05, 11.15, 11.95];
const frontHinge = () => join(slab(stadium([69.2, -5.2], PIN, 2 * R), Y[0], Y[1]), slab(stadium([69.2, -5.2], PIN, 2 * R), Y[4], Y[5]));
const templeHinge = () => slab(stadium([70.0, -20.6], PIN, 2 * R), Y[2], Y[3]);
const screw = () => join(slab(circle(PIN, 0.95), Y[5], Y[5] + 0.45, 0.14), slab(circle(PIN, 0.42, 8), Y[0] - 0.25, Y[5], 0.08));

// ---------- write ----------
const [, , file] = process.argv;
if (!file) { console.log('usage: node tools/maketemplate.mjs <cage.json>'); process.exit(1); }
const L = (name, material, p) => ({ name, material, subsurf: 1, verts: p.verts.map((v) => v.map(r4)), faces: p.faces });
const lt = temple(), lc = core(), lh = templeHinge();
const made = [
  L('right_temple_sub', 'metal', mirrorX(lc)), L('right_temple_hinge', 'metal', mirrorX(lh)), L('right_temple', 'acetate', mirrorX(lt)),
  L('left_temple_sub', 'metal', lc), L('left_temple_hinge', 'metal', lh), L('left_temple', 'acetate', lt),
  L('front_screw', 'metal', join(screw(), mirrorX(screw()))), L('front_hinge', 'metal', join(frontHinge(), mirrorX(frontHinge()))),
];
const old = JSON.parse(readFileSync(file, 'utf8')), names = new Set(made.map((p) => p.name));
const out = [...made, ...old.filter((p) => !names.has(p.name))];
writeFileSync(file, JSON.stringify(out));
for (const p of made) console.log(p.name.padEnd(18), p.verts.length, 'vertices', p.faces.length, 'faces');
