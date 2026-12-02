// The checks, as functions (no files): used by tools/shapecheck.mjs, tools/frontedge.mjs and the page in the browser.
import { outline } from './outline.mjs';
import { VIEWS } from './sheet.mjs';

const samples = (loops, step = 0.4) => { const o = []; for (const L of loops) for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step)); for (let k = 0; k < n; k++) o.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]); } return o; };
// nearest-point lookup on a grid of buckets
function index(pts, cell = 2) { const m = new Map(); for (const p of pts) { const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`; (m.get(k) || m.set(k, []).get(k)).push(p); } return { m, cell }; }
function nearest(I, x, y, cap = 12) { const { m, cell } = I, ci = Math.floor(x / cell), cj = Math.floor(y / cell); let best = cap;
  for (let r = 0; r * cell <= best + cell; r++) for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) { if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue; const l = m.get(`${i},${j}`); if (l) for (const p of l) { const d = Math.hypot(p[0] - x, p[1] - y); if (d < best) best = d; } }
  return best; }
// Seen from above or from the side a drawing shows a part's outer line only; a gap one can see through (past a lens opening) is not drawn.
const area = (L) => { let a = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); }, outer = (loops, view) => (view === 'front' ? loops : [loops.reduce((a, b) => (area(b) > area(a) ? b : a))]);
// A part drawn in several pieces that touch (a front and its end pieces, seen from above): the lines where they touch are not outline.
const toSeg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const wanted = (loops, view) => { if (view === 'front' || loops.length < 2) return samples(outer(loops, view)); const o = []; loops.forEach((L, i) => { for (const p of samples([L])) { let seam = false; loops.forEach((M, j) => { if (j !== i && !seam) for (let k = 0; k < M.length; k++) if (toSeg(p, M[k], M[(k + 1) % M.length]) < 0.25) { seam = true; break; } }); if (!seam) o.push(p); } }); return o; };
const stand = (solid, lean, [yh, dh]) => { const a = (lean * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), pos = solid.pos.slice(); for (let i = 0; i < pos.length; i += 3) { const y = pos[i + 1] - yh, d = -pos[i + 2] - dh; pos[i + 1] = yh + y * c - d * s; pos[i + 2] = -(dh + d * c + y * s); } return { pos, idx: solid.idx }; };

// Does the built frame have the shape the drawing shows? parts: the sheet (readSheet); solidOf(name): { pos, idx } of the built part or null;
// tilt: the front's last stage [angle, height, depth, up, back] if it was built standing. Returns { rows, drawn }.
export function shapeCheck(parts, solidOf, tilt = null, env = {}) {
const rows = [], drawn = { front: [], top: [], side: [] };
for (const view of ['front', 'top', 'side']) {
  const pairs = [];
  for (const p of parts) { let solid = p[view] && solidOf(p.name); if (!solid) continue;
    const lp = p.lean != null ? p : p.name === 'lenses' ? parts.find((q) => q.lean != null) : null; if (lp && env.LEAN && (view === 'top' || (view === 'front' && !env.POSED))) solid = stand(solid, lp.lean, lp.pivot);
    if (lp && !env.LEAN && !env.NOTILT && view === 'side') { solid = stand(solid, -lp.lean, lp.pivot); const sl = tilt; if (sl) for (let i = 0; i < solid.pos.length; i += 3) { solid.pos[i + 1] += sl[3]; solid.pos[i + 2] -= sl[4]; } }          /* a front built standing is turned to the lean as its last stage (the object's rotation in the .blend): seen from the side it is checked turned */
    pairs.push({ name: p.name, want: wanted(p[view], view), got: samples(outer(outline(solid, VIEWS[view], 0.1), view)), wantLoops: view === 'front' ? p[view] : p[view].length > 1 ? p[view] : outer(p[view], view) }); }
  if (!pairs.length) continue;
  // slide the whole view to where the outlines agree best
  const idx = pairs.map((q) => index(q.want)), cost = (dx, dy) => { let s = 0, n = 0; pairs.forEach((q, k) => { for (let i = 0; i < q.got.length; i += 5) { s += Math.min(4, nearest(idx[k], q.got[i][0] + dx, q.got[i][1] + dy)); n++; } }); return s / n; };
  // start where the outlines' boxes sit on each other (the better of that and no slide at all), then refine
  const bb = (P) => P.reduce((r, p) => [Math.min(r[0], p[0]), Math.min(r[1], p[1]), Math.max(r[2], p[0]), Math.max(r[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]), bw = bb(pairs.flatMap((q) => q.want)), bg = bb(pairs.flatMap((q) => q.got)), t0 = [(bw[0] + bw[2] - bg[0] - bg[2]) / 2, (bw[1] + bw[3] - bg[1] - bg[3]) / 2];
  let t = cost(t0[0], t0[1]) < cost(0, 0) ? t0 : [0, 0], c = cost(t[0], t[1]), step = 4;
  for (let round = 0; round < 12; round++) { for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = [t[0] + ax * step, t[1] + ay * step], k = cost(u[0], u[1]); if (k < c - 1e-5) { t = u; c = k; } } step *= 0.6; }
  for (const q of pairs) {
    const got = q.got.map(([x, y]) => [x + t[0], y + t[1]]), a = q.want.map(([x, y]) => nearest(index(got), x, y)).sort((m, n) => m - n), b = got.map(([x, y]) => nearest(index(q.want), x, y)).sort((m, n) => m - n);
    const all = [...a, ...b].sort((m, n) => m - n), bx = q.want.reduce((r, p) => [Math.min(r[0], p[0]), Math.min(r[1], p[1]), Math.max(r[2], p[0]), Math.max(r[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
    rows.push({ view, name: q.name, med: all[all.length >> 1], p90: all[Math.floor(all.length * 0.9)], max: all[all.length - 1], size: Math.hypot(bx[2] - bx[0], bx[3] - bx[1]), slide: t });
    drawn[view].push({ want: q.wantLoops, got });
  }
}
  return { rows, drawn };
}

// How far the front face's own outline (segments [[x, height], [x, height]]) is from the front view's lines.
export function frontEdge(edge, lines) {
  const dseg = (q, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy); };
  const toDrawing = (q) => { let d = Infinity; for (const L of lines) for (let i = 0; i < L.length; i++) d = Math.min(d, dseg(q, L[i], L[(i + 1) % L.length])); return d; };
  // the built outline, sampled; the centre line (x = 0) is where Mirror joins the halves, not an outline
  const S2 = edge.filter(([a, b]) => !(Math.abs(a[0]) < 0.02 && Math.abs(b[0]) < 0.02)), pts = []; for (const [a, b] of S2) { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25)); for (let k = 0; k <= n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
  const d1 = pts.map(toDrawing).sort((p, q) => p - q), d2 = [];
  // and the other way: every point of the drawing's right half to the built outline
  for (const L of lines) for (const q of L) { if (q[0] < 0.5) continue; let d = Infinity; for (const [a, b] of S2) d = Math.min(d, dseg(q, a, b)); d2.push(d); } d2.sort((p, q) => p - q);
  const all = [...d1, ...d2].sort((p, q) => p - q), at = (a, f) => a[Math.min(a.length - 1, Math.floor(a.length * f))];
  return { med: at(all, 0.5), p90: at(all, 0.9), p99: at(all, 0.99), max: all[all.length - 1], over: all.filter((d) => d > 0.3).length / all.length };
}
