// score.mjs for a frame built from a real drawing. The drawing has no origin in common with the reference asset and
// shows the frame level on its temples, so the built frame is first laid on the reference as one rigid body:
// a turn about the left-right axis and a shift up-down and front-back (never sideways: both are symmetric).
//   node tools/scorefit.mjs <builtObjDir> <referenceObjDir> [bodies]
// bodies: which parts carry the alignment (a regular expression; default the front and both temples). With
// 'face_front' alone the front is laid on the reference front by itself, which takes a difference in lean out of its score.
import { existsSync, readdirSync } from 'node:fs';
import { triGrid, dists } from './measure.mjs';
import { readObj } from './objsheet.mjs';
const [, , built, ref, bodies = 'face_front|left_temple|right_temple'] = process.argv, want = new RegExp(`^(${bodies})\\.obj$`), st = (d) => `med ${d[d.length >> 1].toFixed(2)} p90 ${d[Math.floor(d.length * 0.9)].toFixed(2)} max ${d[d.length - 1].toFixed(2)}`;
const twin = (f) => (existsSync(`${built}/${f}`) ? f : readdirSync(built).find((n) => f.startsWith(n.slice(0, -4))));
const move = (pos, [a, ty, tz]) => { const c = Math.cos(a), s = Math.sin(a), o = new Array(pos.length); for (let i = 0; i < pos.length; i += 3) { o[i] = pos[i]; o[i + 1] = pos[i + 1] * c - pos[i + 2] * s + ty; o[i + 2] = pos[i + 1] * s + pos[i + 2] * c + tz; } return o; };
// the bodies that carry the shape: front and temples
const body = readdirSync(ref).filter((n) => want.test(n) && twin(n)), sample = [], grids = [];
for (const f of body) { const a = readObj(`${ref}/${f}`), b = readObj(`${built}/${twin(f)}`), step = Math.max(1, Math.floor(b.pos.length / 3 / 500)); grids.push(triGrid(a.pos, a.idx)); const p = []; for (let i = 0; i < b.pos.length / 3; i += step) p.push(b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]); sample.push(p); }
const cost = (t) => { let s = 0, n = 0; sample.forEach((p, k) => { for (const d of dists(move(p, t), grids[k])) { s += Math.min(d, 6); n++; } }); return s / n; };
const mid = (dir, i) => { const p = readObj(`${dir}/${i}`).pos; let y = 0, z = 0; for (let k = 0; k < p.length; k += 3) { y += p[k + 1]; z += p[k + 2]; } return [(y * 3) / p.length, (z * 3) / p.length]; };
const m0 = mid(ref, 'face_front.obj'), m1 = mid(built, twin('face_front.obj')); let t = [0, m0[0] - m1[0], m0[1] - m1[1]], c = cost(t); const step = [0.04, 2, 2];
for (let round = 0; round < 14; round++) { for (let q = 0; q < 3; q++) for (const dir of [1, -1]) { const u = t.slice(); u[q] += dir * step[q]; const k = cost(u); if (k < c - 1e-5) { t = u; c = k; q--; break; } } for (let q = 0; q < 3; q++) step[q] *= 0.6; }
console.log(`laid on the reference: turned ${((t[0] * 180) / Math.PI).toFixed(1)}°, moved ${t[1].toFixed(1)} up, ${t[2].toFixed(1)} forward`);
for (const f of readdirSync(ref).filter((n) => n.endsWith('.obj')).sort()) {
  const g = twin(f); if (!g) { console.log(f.slice(0, -4).padEnd(19), 'not built'); continue; }
  const a = readObj(`${ref}/${f}`), b = readObj(`${built}/${g}`), bp = move(b.pos, t);
  console.log(f.slice(0, -4).padEnd(19), '| ref→built', st(dists(a.pos, triGrid(bp, b.idx))), '| built→ref', st(dists(bp, triGrid(a.pos, a.idx))));
}
