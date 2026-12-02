// Fits a hand-modelled template to a new drawing.
//   node tools/fit.mjs <template-cage.json> <template-sheet.svg> <target-sheet.svg> <out-cage.json>
// The template's topology is never touched: no vertex is added, removed or reconnected. Each part's
// outlines on the template's own sheet are matched to the same outlines on the target sheet, landmark
// to landmark, and the cage rides along on a smooth warp between the two.
import { readSheet } from './rebuild.mjs';
import { hull, extents, outlineField } from '../hull.js';
import { outline } from './outline.mjs';
import { VIEWS } from './sheet.mjs';

// ---------- closed outlines ----------
const area = (L) => { let a = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const ccw = (L) => (area(L) > 0 ? L : L.slice().reverse());
const box = (L) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of L) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
const at = (L, t) => { const n = L.length, i = ((Math.floor(t) % n) + n) % n, f = t - Math.floor(t), p = L[i], q = L[(i + 1) % n]; return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]; };
// where the outline crosses the line coordinate[axis] = c, as positions along it; pick(point) scores them, highest wins
function cross(L, axis, c, pick) {
  let best = null, score = -Infinity;
  for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; if ((p[axis] - c) * (q[axis] - c) > 0 || p[axis] === q[axis]) continue; const t = i + (c - p[axis]) / (q[axis] - p[axis]), s = pick(at(L, t)); if (s > score) { score = s; best = t; } }
  if (best === null) throw new Error('outline does not cross ' + c);
  return best;
}
const extreme = (L, pick) => { let b = 0; for (let i = 1; i < L.length; i++) if (pick(L[i]) > pick(L[b])) b = i; return b; };
// n points evenly spaced by length from position t0 forward to t1 (t1 itself left out)
function span(L, t0, t1, n) {
  const N = L.length; while (t1 <= t0) t1 += N;
  const pts = [at(L, t0)]; for (let i = Math.floor(t0) + 1; i <= Math.floor(t1); i++) if (i > t0 && i < t1) pts.push(L[i % N]); pts.push(at(L, t1));
  const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const out = []; let k = 0;
  for (let j = 0; j < n; j++) { const s = (len[len.length - 1] * j) / n; while (k < len.length - 2 && len[k + 1] < s) k++; const f = (s - len[k]) / (len[k + 1] - len[k] || 1); out.push([pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f]); }
  out.length_ = len[len.length - 1]; return out;
}
// landmarks in order around the outline -> control points, the same count on every outline given the same landmarks
const chain = (L, marks, counts) => marks.slice(0, -1).flatMap((t, i) => span(L, t, marks[i + 1], counts[i]));

// ---------- landmarks ----------
// A lens-shaped outline (lens, rim opening): the four points where it meets the axes through its centre.
function ring(L, n = 14) {
  L = ccw(L); const b = box(L), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  const E = cross(L, 1, cy, (p) => p[0]), T = cross(L, 0, cx, (p) => p[1]), W = cross(L, 1, cy, (p) => -p[0]), B = cross(L, 0, cx, (p) => -p[1]);
  return chain(L, [E, T, W, B, E], [n, n, n, n]);
}
// The right half of a frame front, from under the bridge round to the top of the bridge:
// bridge underside, lowest point under the lens centre, tip of the end piece, top over the lens centre, bridge top.
function half(outer, hole) {
  const L = ccw(outer), h = box(hole), cx = (h[0] + h[2]) / 2;
  const B0 = cross(L, 0, 0, (p) => -p[1]), B1 = cross(L, 0, cx, (p) => -p[1]), E = extreme(L, (p) => p[0]), T1 = cross(L, 0, cx, (p) => p[1]), T0 = cross(L, 0, 0, (p) => p[1]);
  const pts = chain(L, [B0, B1, E, T1, T0], [26, 30, 22, 22]); pts.push(at(L, T0)); return pts;
}

// ---------- thin-plate spline ----------
function solve(A, B) {                                    // A: n x n, B: n x m, in place
  const n = A.length;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; if (!f) continue; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; for (let k = 0; k < B[r].length; k++) B[r][k] -= f * B[c][k]; }
  }
  for (let c = n - 1; c >= 0; c--) { for (let k = 0; k < B[c].length; k++) { let s = B[c][k]; for (let r = c + 1; r < n; r++) s -= A[c][r] * B[r][k]; B[c][k] = s / A[c][c]; } }
  return B;
}
const U = (r2) => (r2 < 1e-12 ? 0 : 0.5 * r2 * Math.log(r2));
export function warp(src, dst, soft = 0.02) {
  const n = src.length, A = Array.from({ length: n + 3 }, () => new Float64Array(n + 3)), B = Array.from({ length: n + 3 }, () => [0, 0]);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) A[i][j] = i === j ? soft : U((src[i][0] - src[j][0]) ** 2 + (src[i][1] - src[j][1]) ** 2);
    A[i][n] = A[n][i] = 1; A[i][n + 1] = A[n + 1][i] = src[i][0]; A[i][n + 2] = A[n + 2][i] = src[i][1]; B[i] = [dst[i][0], dst[i][1]];
  }
  const w = solve(A, B);
  return (x, y) => { let u = w[n][0] + w[n + 1][0] * x + w[n + 2][0] * y, v = w[n][1] + w[n + 1][1] * x + w[n + 2][1] * y; for (let i = 0; i < n; i++) { const k = U((x - src[i][0]) ** 2 + (y - src[i][1]) ** 2); u += w[i][0] * k; v += w[i][1] * k; } return [u, v]; };
}
const mirrored = (pts) => [...pts, ...pts.filter((p) => Math.abs(p[0]) > 1e-6).map(([x, y]) => [-x, y])];
// a warp of the right half, used for both sides so the result is exactly symmetric
const both = (src, dst) => { const f = warp(mirrored(src), mirrored(dst)); return (x, y) => { const [u, v] = f(Math.abs(x), y); return [x < 0 ? -u : Math.abs(x) < 1e-6 ? 0 : u, v]; }; };

// ---------- parts ----------
const right = (loops) => loops.filter((L) => { const b = box(L); return b[0] + b[2] > 0; });
const largest = (loops) => loops.reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a));
const depthModel = (p) => (p.lean != null ? leanModel(p) : hull(p.front, p.top, p.side, { mode: p.build, thickness: p.thickness, raised: p.raised, cell: 3, relax: 0 }).model);
// A plate whose sheet says how it leans (a real drawing: top view square to the front, side view leaning). The face is
// the front line of the top view, leaned about the pivot; the thickness is what the top view shows, capped by what the
// side view allows at that height, as in hull.js.
let REACH = 0, SLIDE = null, BAND = null;                              // set by fit(): how far the front is slid to the side view after its turn, and how much further back its outer end then has to reach to meet the temple
let POSED = false, UPRIGHT = true;                        // UPRIGHT: nothing is turned: the front stands as the front view and the top view draw it, and the side view's lean is left out
function leanModel(p) {
  const F = outlineField(p.front), eA = extents(p.top, 0), eB = extents([largest(p.top)], 0), eT = { near: (x) => { const n = eB.near(x); return Number.isFinite(n) ? n : eA.near(x); }, far: (x) => eA.far(x) }, eS = extents(p.side, 1);   // the face is the band's front line; an end piece drawn separately only adds depth behind it
  const a = (p.lean * Math.PI) / 180, c = Math.cos(a), t = Math.tan(a), [yh, dh] = p.pivot;
  // True shape: the front view shows the front square on; so does the top view. Seen from the side the whole front is turned by the lean about the pivot.
  // The front view and the side view need not share a height origin: the turned front is lifted until its top and bottom sit where the side view has them.
  const front0 = (x) => dh + (eT.near(x) - dh) / c, turn = (y, d) => [yh + (d - dh) * Math.sin(a) + (y - yh) * c, dh + (d - dh) * c - (y - yh) * Math.sin(a)];
  let lift = 0; { let lo = Infinity, hi = -Infinity, s0 = Infinity, s1 = -Infinity; const T0 = (eT.far(20) - eT.near(20)) || 4; for (const q of largest(p.front)) for (const d of [0, T0]) { const h = turn(q[1], front0(Math.abs(q[0])) + d)[0]; if (Number.isFinite(h)) { lo = Math.min(lo, h); hi = Math.max(hi, h); } }
    for (const L of p.side) for (const q of L) { s0 = Math.min(s0, q[1]); s1 = Math.max(s1, q[1]); } lift = (s0 + s1 - lo - hi) / 2; }
  const pose = (y, d) => { if (UPRIGHT) return [y, dh + (d - dh) * c]; const q = turn(y, d); return [q[0] + lift, q[1]]; };
  const dFront = (x, y) => dh + (eT.near(x) - dh) / c - (y - yh) * t, tx = (x) => Math.max(0.3, (eT.far(x) - eT.near(x)) / c);
  // behind any point the part cannot reach further back than the top view shows at that x, nor than the side view shows at that height
  // (upright, the default: the side view is not consulted for the front at all; how thick it is comes from the top view alone)
  const G = 0.25, base = (x, y) => Math.max(0.3, UPRIGHT ? tx(x) : Math.min(tx(x), eS.far(y) - dFront(x, y)));
  // One sheet: the thickness the top view shows along most of its width. It is thicker outboard of the lens openings (the end
  // pieces) and, below the bridge, where the top view shows something standing proud of the back (the nose pads).
  const all = []; for (let x = 0; x <= F.box[2]; x += G) all.push(tx(x)); const sheet = all.sort((p, q) => p - q)[all.length >> 1];
  const outer = largest(p.front), edge = box(largest(right(p.front.filter((L) => L !== outer))))[2];
  // End pieces. Outboard of the lens opening, where the top view shows much more than the sheet's thickness, the sheet has turned the corner
  // and runs back to the temple (plate() carries the sheet round that corner); read straight back, its thickness there means nothing.
  const tb = box(p.top.flat())[2]; let x0e = Infinity; for (let x = edge; x <= tb; x += G) if (Number.isFinite(eA.far(x)) && tx(x) > 1.6 * sheet) { x0e = x; break; }
  const outboard = (x, y) => (Math.abs(x) >= x0e ? sheet : Math.max(sheet, base(x, y)));
  // Nose pads. The pad stands on the nose-side edge of the rim and falls away to the sheet's own thickness at the lens opening: the lens side
  // of the rim stays one sheet thick, so nothing reaches into the opening. How deep it is at a height is read on the nose-side edge (the top
  // view shows the pad as that edge carries it across), not at the vertex's own x: read there, the lens side came out deeper than the nose side.
  // Where the sheet carries the pad's profile (how far it stands back at each height, drawn against the flat front), the pad is what both
  // that profile and the top view allow. Without it, what the top view allows, fading in below the bridge.
  const hole = largest(right(p.front.filter((L) => L !== outer))), near = (L, x, y) => { let best = [x, y], bd = Infinity; for (let i = 0; i < L.length; i++) { const m = L[i], n = L[(i + 1) % L.length], dx = n[0] - m[0], dy = n[1] - m[1], t = Math.min(1, Math.max(0, ((x - m[0]) * dx + (y - m[1]) * dy) / (dx * dx + dy * dy || 1))), qx = m[0] + t * dx, qy = m[1] + t * dy, d = Math.hypot(x - qx, y - qy); if (d < bd) { bd = d; best = [qx, qy]; } } return [best, bd]; };
  const across = (x, y, high) => { const [o, dO] = near(outer, Math.abs(x), y), dH = near(hole, Math.abs(x), y)[1], u = Math.min(1, Math.max(0, (dH / (dH + dO || 1) - 0.1) / 0.8)); return Math.max(0, high(o[0], o[1])) * (1 - (1 - u) * (1 - u)); };
  let high;
  // The profile is usually drawn level with the front view, so its heights carry over. Where it is not (it reaches well past the top or the bottom of the front),
  // its heights say nothing about this view and it is left out: the top view alone then gives the pad.
  const level = p.padprofile && (() => { const fb = box(outer), ys = p.padprofile[0].map((q) => q[1]), ok = Math.min(...ys) > fb[1] - 6 && Math.max(...ys) < fb[3] + 6; if (!ok) console.log('nose pad profile: not drawn level with the front view (it reaches past the front); left out, the pad is taken from the top view alone'); return ok; })();
  if (level) {
    const P = p.padprofile[0].slice().sort((m, n) => m[1] - n[1]), flatY = (y) => yh + (y - yh) / c;
    const deep = (y) => { if (y <= P[0][1] || y >= P[P.length - 1][1]) return 0; let i = 1; while (P[i][1] < y) i++; const u = (y - P[i - 1][1]) / (P[i][1] - P[i - 1][1] || 1); return P[i - 1][0] + (P[i][0] - P[i - 1][0]) * u; };
    const flat = Math.min(...P.map((q) => q[0]));                 // the profile's own sheet thickness
    high = (x, y) => Math.min(tx(x) - sheet, (deep(flatY(y)) - flat) / c);
  } else {
    const under = extents([outer], 0).near(0), fade = (y) => { const u = Math.min(1, Math.max(0, (under + 3 - y) / 6)); return u * u * (3 - 2 * u); };
    high = (x, y) => (base(x, y) - sheet) * fade(y);
  }
  return { dFront, base, sheet, front0, pose, lift, thick: (x, y) => (Math.abs(x) <= edge ? sheet + (process.env.PADOLD ? Math.max(0, high(Math.abs(x), y)) : across(x, y, high)) : outboard(x, y)) };
}

function front(cage, S, D) {                              // bent plate with two openings
  const ctl = (p) => { const outer = largest(p.front), hole = largest(right(p.front.filter((L) => L !== outer))); return [...ring(hole), ...half(outer, hole)]; };
  const f = both(ctl(S), ctl(D)), ms = depthModel(S), md = depthModel(D);
  return cage.verts.map(([x, y, z]) => {
    const [u, v] = f(x, y), t = Math.min(1.6, Math.max(-0.6, (-z - ms.dFront(x, y)) / ms.thick(x, y)));          // how far through the plate
    return [u, v, -(md.dFront(u, v) + t * md.thick(u, v))];
  });
}
// A front modelled as its front surface only (flat, as cut from the sheet). It is laid onto the drawing's bent front
// face; its thickness is not modelled but read from the drawing, vertex by vertex, for a Solidify modifier.
// The right half of a surface, for a Mirror modifier: both eyes then share one set of vertices.
// A hand-made centre loop is rarely dead straight; the vertices nearest the centre line are put on it.
function halve(verts, faces, near = 0.7) {
  const side = (i) => (Math.abs(verts[i][0]) <= near ? 0 : Math.sign(verts[i][0])), id = new Map(), out = [], half = [];
  const keep = (i) => { if (!id.has(i)) { id.set(i, out.length); out.push(side(i) ? verts[i] : [0, verts[i][1], verts[i][2]]); } return id.get(i); };
  for (const f of faces) { if (f.some((i) => side(i) < 0) || !f.some((i) => side(i) > 0)) continue; half.push(f.map(keep)); }
  return { verts: out, faces: half };
}
// A flat sheet warped onto an outline it has no vertices for (a notch beside the bridge, a lug at the end piece) can fold over
// itself: a face then points the other way and Solidify thickens it forwards. Vertices of such faces are eased towards their
// neighbours until no face is folded. The outline loses that detail there; the mesh stays clean.
function unfold(verts, faces, pinned = new Set()) {
  const area = (f) => { let a = 0; for (let i = 0; i < f.length; i++) { const p = verts[f[i]], q = verts[f[(i + 1) % f.length]]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  const sign = Math.sign(faces.reduce((t, f) => t + area(f), 0)), nb = verts.map(() => new Set()); for (const f of faces) f.forEach((v, i) => { nb[v].add(f[(i + 1) % f.length]); nb[v].add(f[(i + f.length - 1) % f.length]); });
  let first = 0, round = 0;
  for (; round < 60; round++) { const bad = faces.filter((f) => area(f) * sign <= 0.02); if (!round) first = bad.length; if (!bad.length) break;
    for (const v of new Set(bad.flat())) { if (pinned.has(v)) continue; const n = [...nb[v]], m = [0, 1].map((k) => n.reduce((t, i) => t + verts[i][k], 0) / n.length); if (verts[v][0] > 0) verts[v][0] += (m[0] - verts[v][0]) * 0.35; verts[v][1] += (m[1] - verts[v][1]) * 0.35; } }
  if (first) console.log(`front: ${first} face${first > 1 ? 's' : ''} folded over where the template has no vertices for the outline; eased out in ${round} rounds${faces.some((f) => area(f) * sign <= 0) ? ' (some remain)' : ''}`);
  return verts;
}
// One loop cut: every quad in the ring of faces that starts at the edge a-b is split in two across that ring, the way a
// modeller adds an edge loop. All faces stay quads. Used only where a drawing needs one more vertex on the centre line.
function loopCut(P, a, b) {
  const verts = P.verts.map((v) => v.slice()), faces = P.faces.map((f) => f.slice()), mid = new Map(), key = (i, j) => (i < j ? `${i},${j}` : `${j},${i}`);
  const m = (i, j) => { const k = key(i, j); if (!mid.has(k)) { mid.set(k, verts.length); verts.push(verts[i].map((n, q) => (n + verts[j][q]) / 2)); } return mid.get(k); };
  const done = new Set(); let edge = [a, b], count = 0;
  for (;;) { const fi = faces.findIndex((f, i) => !done.has(i) && f.length === 4 && f.includes(edge[0]) && f.includes(edge[1]) && Math.abs(f.indexOf(edge[0]) - f.indexOf(edge[1])) % 2 === 1); if (fi < 0) break;
    const f = faces[fi], i = f.indexOf(edge[0]), j = f.indexOf(edge[1]), s = (j === (i + 1) % 4) ? i : j, q = [f[s], f[(s + 1) % 4], f[(s + 2) % 4], f[(s + 3) % 4]], m1 = m(q[0], q[1]), m2 = m(q[2], q[3]);
    faces[fi] = [q[0], m1, m2, q[3]]; faces.push([m1, q[1], q[2], m2]); done.add(fi); done.add(faces.length - 1); edge = [q[2], q[3]]; count++; }
  return { ...P, verts, faces, cut: count };
}
// The front's cage, made from the drawing's own outlines (no template is stretched onto them). A front is a band round each lens opening, so
// the cage is rings round the opening: one loop on the opening, one on whatever bounds the band there (the outer outline or a window through
// the bridge), and loops between; each column runs square out of the opening to that boundary. On the nose side the rings stop at an upright
// line just short of the opening, and the bridge is laid between that line and the centre line as rows of faces: one block for a plain bridge,
// one above and one below a window. Every face is a quad and the edge loops run round the lens and across the bridge, as a modeller lays them.
function ringCage(outer, hole, win, step = 4.2, rings = 2) {
  const H = ccw(hole), n0 = H.length, hl = [0]; for (let i = 1; i <= n0; i++) hl.push(hl[i - 1] + Math.hypot(H[i % n0][0] - H[i - 1][0], H[i % n0][1] - H[i - 1][1]));
  const N = Math.max(16, Math.round(hl[n0] / step)), ringAt = (sv) => { sv = ((sv % hl[n0]) + hl[n0]) % hl[n0]; let lo = 0, hi = n0; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (hl[m] <= sv) lo = m; else hi = m; } const u = (sv - hl[lo]) / (hl[hi] - hl[lo] || 1), a = H[lo], b = H[hi % n0]; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; };
  // heights at which an outline crosses the upright line at x
  const ys = (L, x) => { const o = []; for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; if ((a[0] > x) !== (b[0] > x)) o.push(a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1])); } return o.sort((p, q) => q - p); };
  // Where the bridge meets the rings: an upright "mouth". With a window, each bar of the bridge (above and below it) opens at the window's corner on that side,
  // from the corner straight up or down to the outer outline. Without one, the whole bridge opens on one line just short of the lens opening.
  const mouths = [], X = (x) => Math.max(0.001, x), above = (L, x, y) => { const v = ys(L, X(x)).filter((q) => q > y + 0.2); return v.length ? v[v.length - 1] : y + 2; }, below = (L, x, y) => { const v = ys(L, X(x)).filter((q) => q < y - 0.2); return v.length ? v[0] : y - 2; };
  if (win) { const R = win.filter((q) => q[0] >= 0), pick = (k) => R.reduce((m, q) => (q[0] + k * q[1] > m[0] + k * m[1] ? q : m)), cT = pick(1), cB = pick(-1), wT = (x) => ys(win, X(Math.min(x, cT[0] - 0.01)))[0], wB = (x) => { const v = ys(win, X(Math.min(x, cB[0] - 0.01))); return v[v.length - 1]; };
    mouths.push({ x: cT[0], lo: cT[1], hi: above(outer, cT[0], cT[1]), corner: 'lo', top: (x) => above(outer, x, wT(x)), bot: wT });
    mouths.push({ x: cB[0], hi: cB[1], lo: below(outer, cB[0], cB[1]), corner: 'hi', top: wB, bot: (x) => below(outer, x, wB(x)) }); }
  else { const top = (q) => ys(outer, X(q))[0], bot = (q) => below(outer, q, top(q)); let x = 0.5;
    // the mouth stands as far out as the bridge's underside runs on unbroken (a keyhole bridge's underside stops at the end of the keyhole), and no further than just short of the opening
    while (x + 0.25 < box(H)[0] - 1.2 && Math.abs(bot(x + 0.25) - bot(x)) < 1.2) x += 0.25; x = Math.max(1.5, x - 0.25); mouths.push({ x, hi: top(x), lo: bot(x), top, bot }); }     // (the bridge's underside is the first outline under its top: a keyhole bridge has more outline further down)
  const segs = []; for (const L of [outer, win].filter(Boolean)) for (let i = 0; i < L.length; i++) { const a = L[i], b = L[(i + 1) % L.length]; if (a[0] > -0.01 || b[0] > -0.01) segs.push([a, b, -1]); }
  mouths.forEach((m, k) => segs.push([[m.x, m.lo], [m.x, m.hi], k]));
  const MODE = process.env.CAGE || 'adapt', has = (m) => MODE === 'all' || MODE === m;       // 'base' | 'feat' | 'crease' | 'adapt' | 'all' (see README: three ways of holding a shape, compared)
  const shoot = (sv) => { const p = ringAt(sv), a = ringAt(sv - 1.5), b = ringAt(sv + 1.5), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;      // square out of the opening
    let r = Infinity, hit = -1;
    for (const [c, d, k] of segs) { const ex = d[0] - c[0], ey = d[1] - c[1], den = nx * ey - ny * ex; if (Math.abs(den) < 1e-9) continue; const t = ((c[0] - p[0]) * ey - (c[1] - p[1]) * ex) / den, u = ((c[0] - p[0]) * ny - (c[1] - p[1]) * nx) / den; if (u >= 0 && u <= 1 && t > 0.05 && t < r) { r = t; hit = k; } }
    if (!Number.isFinite(r)) r = 4; return { p, o: [p[0] + r * nx, p[1] + r * ny], hit }; };
  // Where the columns stand. Evenly round the opening, or (adapt) closer together where the band's outer side is longer than its inner side or turns: the same number of columns, spent where the shape changes.
  let at = Array.from({ length: N }, (_, j) => (hl[n0] * j) / N);
  if (has('adapt')) { const M = 8 * N, F = Array.from({ length: M }, (_, i) => shoot((hl[n0] * i) / M)), cost = [0], dir = (i) => { const a = F[(i + M - 1) % M].o, b = F[i].o; return Math.atan2(b[1] - a[1], b[0] - a[0]); };
    for (let i = 1; i <= M; i++) { const a = F[i - 1].o, b = F[i % M].o, ds = hl[n0] / M; let turn = Math.abs(dir(i % M) - dir((i + M - 1) % M)); if (turn > Math.PI) turn = 2 * Math.PI - turn; cost.push(cost[i - 1] + Math.max(ds, Math.min(+(process.env.CAP || 8) * ds, +(process.env.OUT || 1) * Math.hypot(b[0] - a[0], b[1] - a[1]))) + 1.5 * Math.min(1, turn)); }
    at = Array.from({ length: N }, (_, j) => { const c = (cost[M] * j) / N; let i = 1; while (cost[i] < c) i++; return (hl[n0] * (i - 1 + (c - cost[i - 1]) / (cost[i] - cost[i - 1] || 1))) / M; }); }
  const inner = [], out = [], onMouth = [];
  for (const sv of at) { const q = shoot(sv); inner.push(q.p); out.push(q.o); onMouth.push(q.hit); }
  // corners of the boundary get a vertex of their own: the ends of each mouth (one of them a window corner, a real corner of the drawing), the two ends of the end line
  const pinned = new Set(), sharp = [], id = (j, k) => (((j % N) + N) % N) * (rings + 1) + k, taken = new Map();
  const snap = (c, mouth, w, pin = true, reach = Infinity) => { let best = -1, bd = Infinity; for (let j = 0; j < N; j++) { if (taken.has(j)) continue; const d = Math.hypot(out[j][0] - c[0], out[j][1] - c[1]); if (d < bd) { bd = d; best = j; } } if (best < 0 || bd > reach) return -1; taken.set(best, 1); out[best] = c.slice(); if (mouth !== undefined) onMouth[best] = mouth; if (pin) pinned.add(id(best, rings)); if (w) sharp.push([id(best, rings), w]); return best; };
  // (a window's corner is a corner of the drawing and stays put; the other ends of a mouth are only where the bridge's outline is handed over to the ring's, and are free to be moved onto the drawn line with the rest of the outline)
  mouths.forEach((m, k) => { snap([m.x, m.lo], k, m.corner === 'lo' ? 0.6 : 0, m.corner === 'lo'); snap([m.x, m.hi], k, m.corner === 'hi' ? 0.6 : 0, m.corner === 'hi'); });
  { const xm = Math.max(...outer.map((q) => q[0])), e = outer.filter((q) => q[0] > xm - 0.15), top = e.reduce((m, q) => (q[1] > m[1] ? q : m)), bot = e.reduce((m, q) => (q[1] < m[1] ? q : m)); if (top[1] - bot[1] > 2) { const w = +(process.env.LUG ?? 0.5); snap(top, -1, w); snap(bot, -1, w); } }
  // Where the outer outline turns a corner (feat): the nearest column's outer vertex is put on the corner, so the cage has a vertex where the shape changes.
  // (crease): that vertex is also creased, by how sharply the outline turns there, so Subdivision does not round the corner away.
  let feats = 0;
  if (has('feat') || has('crease')) { const R = outer.filter((q) => q[0] > 0.5), cl = [0]; for (let i = 1; i < R.length; i++) cl.push(cl[i - 1] + Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1]));
    const ptAt = (sv) => { let i = 1; while (i < R.length - 1 && cl[i] < sv) i++; const u = Math.min(1, Math.max(0, (sv - cl[i - 1]) / (cl[i] - cl[i - 1] || 1))); return [R[i - 1][0] + (R[i][0] - R[i - 1][0]) * u, R[i - 1][1] + (R[i][1] - R[i - 1][1]) * u]; };
    const cand = []; for (let sv = 1.5; sv < cl[cl.length - 1] - 1.5; sv += 0.25) { const a = ptAt(sv - 1.5), c = ptAt(sv), b = ptAt(sv + 1.5); if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 3.5) continue; let t = Math.abs(Math.atan2(b[1] - c[1], b[0] - c[0]) - Math.atan2(c[1] - a[1], c[0] - a[0])); if (t > Math.PI) t = 2 * Math.PI - t; if (t > 0.3) cand.push([t, c]); }
    cand.sort((p, q) => q[0] - p[0]); const kept = [];
    for (const [t, c] of cand) { if (kept.some((k) => Math.hypot(k[1][0] - c[0], k[1][1] - c[1]) < 2.5)) continue; kept.push([t, c]); }
    for (const [t, c] of kept) { if ([...taken.keys()].some((j) => Math.hypot(out[j][0] - c[0], out[j][1] - c[1]) < 1.2)) continue; const w = has('crease') ? Math.round(Math.min(0.9, t / 1.9) * 100) / 100 : 0; if (snap(c, undefined, w, has('crease'), 0.9 * step) >= 0) feats++; } }
  const verts = [], faces = [];
  for (let j = 0; j < N; j++) for (let k = 0; k <= rings; k++) { const t = k / rings, a = inner[j], b = out[j]; verts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0]); }
  for (let j = 0; j < N; j++) for (let k = 0; k < rings; k++) faces.push([id(j, k), id(j + 1, k), id(j + 1, k + 1), id(j, k + 1)]);
  // the bridge: for each mouth, the ring's vertices on it are the outer column of a block of rows; the same number of vertices stand on the centre line, and on columns between if the bar is long
  let rows = 0, cols = 0;
  mouths.forEach((B, m) => { const col = []; for (let j = 0; j < N; j++) if (onMouth[j] === m) col.push(j); col.sort((p, q) => out[q][1] - out[p][1]); if (col.length < 2) return;
    // columns across the bar: evenly across its width, or (adapt) spent along its edges where they are long or turn (a keyhole's corner, the arch under a bar), as many as the edges call for
    const M = 60, xs = (k) => B.x * (1 - k / M), edge = (f) => { const y = Array.from({ length: M + 1 }, (_, k) => f(xs(k))), dir = (k) => { const a = Math.max(0, k - 4), b = Math.min(M, k + 4); return Math.atan2(y[b] - y[a], xs(b) - xs(a)); }, l = [0];      // (direction over a stretch of the edge, so that the wobble of a traced line is not counted as turning)
      for (let k = 1; k <= M; k++) { let turn = Math.abs(dir(k) - dir(k - 1)); if (turn > Math.PI) turn = 2 * Math.PI - turn; l.push(l[k - 1] + Math.hypot(xs(k) - xs(k - 1), y[k] - y[k - 1]) + 2.2 * (turn > 0.03 ? Math.min(1, turn) : 0)); } return l; };
    const lt = edge(B.top), lb = edge(B.bot), le = lt.map((v, k) => (k ? Math.max(v - lt[k - 1], lb[k] - lb[k - 1]) : 0)); for (let k = 1; k <= M; k++) le[k] += le[k - 1];
    const C = has('adapt') ? Math.max(2, Math.round(le[M] / 3.4)) : Math.max(1, Math.round(B.x / 4.5)), xAt = (c) => { if (!has('adapt')) return B.x * (1 - c / C); const want = (le[M] * c) / C; let k = 1; while (k < M && le[k] < want) k++; return B.x * (1 - (k - 1 + (want - le[k - 1]) / (le[k] - le[k - 1] || 1)) / M); };
    let prev = col.map((j) => id(j, rings));
    for (let c = 1; c <= C; c++) { const x = xAt(c), t = B.top(x), b = B.bot(x), cur = col.map((j) => { const f = (out[j][1] - B.lo) / (B.hi - B.lo || 1); verts.push([c === C ? -0.6 : x, b + f * (t - b), 0]); return verts.length - 1; });
      for (let i = 0; i + 1 < col.length; i++) faces.push([prev[i], prev[i + 1], cur[i + 1], cur[i]]); pinned.add(cur[0]); pinned.add(cur[cur.length - 1]); prev = cur; }
    rows += col.length - 1; cols = Math.max(cols, C); });
  console.log(`front: cage made from the outlines: ${N} columns round the lens opening, ${rings + 1} loops; bridge ${mouths.length > 1 ? 'in two bars (above and below the window)' : 'in one block'}, ${rows} rows by ${cols} column${cols > 1 ? 's' : ''}; ${verts.length} vertices, ${faces.length} faces, all quads; columns ${has('adapt') ? 'spent where the shape changes' : 'evenly spaced'}${feats ? `, ${feats} placed on corners of the outline${has('crease') ? ' and creased' : ''}` : ''}`);
  return { verts, faces, pinned, sharp };
}
// The front as a closed cage. The flat sheet is the front face; every vertex gets a twin straight behind it, as far back as the sheet is thick
// there (shifted sideways by the Square shear, so that the cut walls run straight back once the cage is bent), and the two are joined by a wall
// along every outline. The outlines are creased, so Subdivision keeps the walls flat and the outline the same curve as before.
// The end piece is drawn out of the back of this cage: the back faces at the sheet's outer end are replaced by a box running back to where the
// temple starts, as wide as the top view shows it and, at its end, as tall as the temple. One mesh, all quads.
function solid({ verts, faces, thickness, square, sharp, D, outD, band, a, place, edge, sOf, xOf, Yc, slope }) {
  const n = verts.length, V = verts.map((v) => v.slice()), key = (p, q) => (p < q ? `${p},${q}` : `${q},${p}`), used = new Map();
  for (const q of faces) q.forEach((p, i) => { const k = key(p, q[(i + 1) % q.length]); used.set(k, (used.get(k) || 0) + 1); });
  for (let i = 0; i < n; i++) V.push([verts[i][0] < 0 ? verts[i][0] : verts[i][0] + thickness[i] * square[i], verts[i][1], -thickness[i]]);
  const F = faces.map((q) => q.slice()), back = faces.map((q) => q.map((i) => i + n).reverse()), walls = [], creases = new Map(), crease = (p, q, w) => creases.set(key(p, q), [Math.min(p, q), Math.max(p, q), w]), nb = new Map();
  for (const q of faces) q.forEach((p, i) => { const o = q[(i + 1) % q.length]; if (used.get(key(p, o)) !== 1 || (verts[p][0] < 0 && verts[o][0] < 0)) return;      // an outline edge (the centre line is left open for Mirror)
    walls.push([o, p, p + n, o + n]); crease(p, o, 1); crease(p + n, o + n, 1); (nb.get(p) || nb.set(p, []).get(p)).push(o); (nb.get(o) || nb.set(o, []).get(o)).push(p); });
  const sharpAll = [...sharp, ...sharp.map(([i, w]) => [i + n, w])], out = () => ({ solid: true, faces: [...F, ...back.filter(Boolean), ...walls], verts: V, creases: [...creases.values()], ...(sharpAll.length ? { sharp: sharpAll } : {}) });
  if (!D.top || !D.top.length) return out();
  // ---- the end piece ----
  // the bend, as Blender's Curve modifier applies it: a point s along the sheet and d behind it lands at the curve's point for s, plus d along the curve's normal there
  const th = (sv) => Math.atan(slope(xOf(sv))), fwd = (sv, d) => { const x = xOf(sv), t = th(sv); return [x - d * Math.sin(t), Yc(x) + d * Math.cos(t)]; };
  const inv = (X, Y) => { let sv = sOf(X), d = Math.max(0, Y - Yc(X)); for (let it = 0; it < 16; it++) { const f = fwd(sv, d), t = th(sv), ex = X - f[0], ey = Y - f[1]; sv += ex * Math.cos(t) + ey * Math.sin(t); d += -ex * Math.sin(t) + ey * Math.cos(t); } return [sv, d]; };
  // the top view, cut across at one depth: the outermost stretch of material there
  const Lt = largest(D.top), x1 = Math.max(10, edge - 6), kY = Yc(x1) - extents([Lt], 0).near(x1);                      // top-view depth -> depth along the curve's own axis
  const cutAt = (dp) => { const xs = []; for (const L of D.top) for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; if ((p[1] - dp) * (q[1] - dp) < 0) { const x = p[0] + ((dp - p[1]) / (q[1] - p[1])) * (q[0] - p[0]); if (x > 0) xs.push(x); } } xs.sort((p, q) => q - p); return xs.length >= 2 ? [xs[1], xs[0]] : null; };
  // the sheet's outer end: the outline vertices on the end line the front view shows, top to bottom, and the faces behind that edge
  const endY = outD.filter((q) => q[0] > box(outD)[2] - 0.15).map((q) => q[1]), lo = Math.min(...endY) - 0.8, hi = Math.max(...endY) + 0.8, um = Math.max(...[...nb.keys()].map((i) => verts[i][0]));
  const cand = [...nb.keys()].filter((i) => verts[i][0] > um - 2.5 && verts[i][1] >= lo && verts[i][1] <= hi).sort((p, q) => verts[q][1] - verts[p][1]);
  let run = [], chain = []; for (const i of cand) { if (run.length && !nb.get(run[run.length - 1]).includes(i)) run = []; run.push(i); if (run.length > chain.length) chain = run.slice(); }
  // the faces behind that edge are the foot of the box; the box is those faces drawn straight out of the back (their back twins go to its far end)
  const foot = []; for (let j = 0; j + 1 < chain.length; j++) { const fi = faces.findIndex((q) => q.includes(chain[j]) && q.includes(chain[j + 1])); if (fi >= 0 && !foot.includes(fi)) foot.push(fi); }
  if (!foot.length) { console.log('front: no end piece drawn out: the sheet has no faces at its outer end'); return out(); }
  const fe = new Map(); for (const fi of foot) faces[fi].forEach((p, i) => { const o = faces[fi][(i + 1) % faces[fi].length], k = key(p, o); fe.set(k, [p, o, (fe.get(k)?.[2] || 0) + 1]); });
  const rimE = [...fe.values()].filter((e) => e[2] === 1), onEnd = new Set(chain), ring = [...new Set(rimE.flatMap((e) => [e[0], e[1]]))], all = [...new Set(foot.flatMap((fi) => faces[fi]))];
  const A = ring.filter((i) => onEnd.has(i)).sort((p, q) => verts[q][1] - verts[p][1]), B = ring.filter((i) => !onEnd.has(i)).sort((p, q) => verts[q][1] - verts[p][1]);
  if (A.length < 2 || B.length < 2) { console.log('front: no end piece drawn out: the faces at the sheet\'s outer end do not make a strip'); return out(); }
  const root = Math.max(...A.map((i) => Yc(xOf(verts[i][0])) + thickness[i])) - kY, far = REACH + Math.max(...D.top.filter((L) => box(L)[0] + box(L)[2] > 0 || L === Lt).map((L) => Math.max(...L.filter((q) => q[0] > um - 8).map((q) => q[1]))));
  if (!(far - root > 0.8) || !cutAt(root + 0.3)) { console.log('front: no end piece drawn out: the top view shows nothing behind the sheet at its outer end'); return out(); }
  // where each vertex of the foot sits in the box's section: on the outer wall (the end line) or the inner one, and how far up
  const span = (L) => { const a = verts[L[0]][1], b = verts[L[L.length - 1]][1]; return new Map(L.map((i) => [i, (verts[i][1] - b) / (a - b || 1)])); }, fA = span(A), fB = span(B);
  const where = (i) => (fA.has(i) ? [1, fA.get(i)] : fB.has(i) ? [0, fB.get(i)] : [0.5, Math.min(1, Math.max(0, (verts[i][1] - verts[A[A.length - 1]][1]) / (verts[A[0]][1] - verts[A[A.length - 1]][1] || 1)))]);
  // the box's inner wall starts at the back twins of the inner row: they are moved to where the top view has that wall
  const [xin0] = cutAt(root + 0.3); for (const i of B) { const d = thickness[i]; let sv = V[i + n][0]; for (let it = 0; it < 16; it++) sv += (xin0 - fwd(sv, d)[0]) / Math.cos(th(sv)); V[i + n][0] = sv; }
  // The corner between the front face and the outer wall. The top view draws it rounded; the cage has one vertex there. That vertex (on every row of the end line)
  // is set back by about the depth of the drawn round, so the face falls away to the wall there instead of meeting it in a square point. It is not moved inwards:
  // seen from the front, the front face's own edge has to stay on the line the front view draws.
  { const eN = extents([Lt], 0), xo = cutAt(root + 0.3)[1], n6 = eN.near(xo - 6), n8 = eN.near(xo - 8); if (Number.isFinite(n6) && Number.isFinite(n8)) { const K = [xo, n6 + (n6 - n8) * 3]; let cut = Infinity;
      for (const q of Lt) if (q[0] > xo - 8 && q[1] < root + 1) cut = Math.min(cut, Math.hypot(q[0] - K[0], q[1] - K[1]));
      if (cut > 0.15 && cut < 3.5) { const m = cut * 1.2; for (const i of A) { V[i][0] += m * slope(xOf(V[i][0])); V[i][2] = -m; } /* the bend leans 'back' inwards at the end; the vertex is slid along the sheet by as much, so it stays where the front view has it */ console.log(`front: outer corner of the front, drawn round in the top view (its middle ${cut.toFixed(2)} mm inside a square corner): the end line's ${A.length} vertices set ${m.toFixed(2)} mm back (not inwards: the front face keeps the outline the front view draws)`); } } }
  // A short way to go (under 5 mm; STUB=<mm> changes it): no box. A stub that short, narrower than the lug it stands on, only puts notches between the front and the temple.
  // The back of the sheet's outer end is moved straight back to where the temple starts instead, so the lug meets the temple at its full height.
  if (far - root < (+process.env.STUB || 5)) { const eF = extents(D.top, 0); /* each vertex goes back as far as the top view shows material at its own x (the drawn step back to the temple, not one slope across the whole end) */ for (const i of all) { const x = xOf(verts[i][0]), f = eF.far(Math.min(x, box(D.top.flat())[2] - 0.05)), d = Math.max(thickness[i], Math.min(far, (Number.isFinite(f) ? f : far) + REACH) + kY - Yc(x)); V[i + n][2] = -d; }
    console.log(`front: the temple starts ${(far - root).toFixed(1)} mm behind the sheet's outer end: no end piece drawn out, the back of the outer end (${all.length} vertices) is moved back to meet the temple`); return out(); }
  for (const fi of foot) back[fi] = null;                                                // the box takes the place of these back faces
  const sn = Math.sin(a), cs = Math.cos(a), level = (Z, Y) => (Z - place.rise - Y * sn) / cs, K = Math.max(1, Math.round((far - root) / 6)), corners = new Set([A[0], A[A.length - 1], B[0], B[B.length - 1]]);
  let prev = new Map(ring.map((i) => [i, i + n])); const yRoot = new Map(all.map((i) => [i, Yc(xOf(verts[i][0])) + thickness[i]]));
  const SOFT = 0.35, EDGE = 0.6;                                                         // the box meets the back of the sheet in a small fillet, and its long edges are eased like a temple's
  for (const [p, o] of rimE) crease(p + n, o + n, onEnd.has(p) && onEnd.has(o) ? 0 : SOFT);    // the sheet's outer wall runs on into the box's; its other three sides meet the back at an edge
  let added = 0;
  for (let k = 1; k <= K; k++) { const dp = root + ((far - root) * k) / K, [xi, xo] = cutAt(Math.min(dp, far - REACH - 0.4)) || cutAt(root + 0.3), Y = dp + kY, r = k / K, cur = new Map();
    for (const i of k === K ? all : ring) { const [t, f] = where(i), own = V[i + n][1] - (Y - yRoot.get(i)) * (sn / cs), v = band ? own * (1 - r) + level(band[0] + f * (band[1] - band[0]), Y) * r : own, [sv, d] = inv(xi + t * (xo - xi), Y); cur.set(i, V.length); V.push([sv, v, -d]); added++; }
    for (const [p, o] of rimE) walls.push([prev.get(p), prev.get(o), cur.get(o), cur.get(p)]);
    for (const i of corners) crease(prev.get(i), cur.get(i), EDGE);
    prev = cur; }
  for (const fi of foot) walls.push(faces[fi].map((i) => prev.get(i)).reverse());        // the far end
  for (const [p, o] of rimE) crease(prev.get(p), prev.get(o), 1);
  const w = cutAt(Math.min(root + 0.3, far - REACH - 0.4)) || cutAt(root + 0.3) || [0, 0];
  console.log(`front: end piece drawn out of the back of the sheet's outer end: ${(far - root).toFixed(1)} mm long, ${(w[1] - w[0]).toFixed(1)} mm wide, ${(verts[A[0]][1] - verts[A[A.length - 1]][1]).toFixed(1)} mm tall at the sheet${band ? `, ${(band[1] - band[0]).toFixed(1)} mm (the temple's height) at its end` : ''}; ${foot.length} faces drawn out, ${K} section${K > 1 ? 's' : ''}, ${added} vertices added`);
  return out();
}
function plate(P, D, crease, bend, push, raise = 0, band = null) {
  const own = !P.verts;                                   // no front template: the cage is made from the drawing's outlines alone (ringCage)
  if (!own) P = { ...P, ...halve(P.verts, P.faces) };
  const src = P.outline, outer = own ? null : largest(src), hole = own ? null : largest(right(src.filter((L) => L !== outer)));
  const outD = largest(D.front), holeD = largest(right(D.front.filter((L) => L !== outD))), md = depthModel(D), F = outlineField(D.front, 0.2, 2);
  const windowD = D.front.filter((L) => L !== outD && Math.abs(box(L)[0] + box(L)[2]) < 2 && box(L)[2] - box(L)[0] < 0.5 * (box(holeD)[2] - box(holeD)[0]))[0];
  // The bend of the front, read off the drawing: one radius seen from above, one lean seen from the side.
  // depth(x, y) = sag(x) / cos(lean) - y tan(lean) + offset, for a sheet wrapped on a cylinder and leaned back.
  const pts = []; for (let x = 1; x < F.box[2]; x += 1.5) for (let y = F.box[1]; y < F.box[3]; y += 1.5) if (F.sample(x, y) < -0.4 && md.thick(x, y) < 1.25 * md.base(x, y)) pts.push([x, y, md.dFront(x, y)]);
  let best = null;
  for (let R = Math.max(70, F.box[2] + 4); R < 600; R *= 1.02) for (let a = -0.3; a <= 0.3; a += 0.005) {
    const c = Math.cos(a), t = Math.tan(a), r = pts.map(([x, y, d]) => d - ((R - Math.sqrt(R * R - x * x)) / c - y * t)), o = r.reduce((q, v) => q + v, 0) / r.length, e = r.reduce((q, v) => q + (v - o) ** 2, 0) / r.length;
    if (!best || e < best.e) best = { R, a, o, e };
  }
  if (!bend && !push) {
    // Default: the bend is a curve drawn from the drawing itself. Seen from the side the front leans back by one angle;
    // seen from above, with the lean taken out, its face follows one line from the bridge to the end piece.
    const all = []; for (let x = 0.75; x < F.box[2]; x += 1.5) for (let y = F.box[1]; y < F.box[3]; y += 1) if (F.sample(x, y) < -0.4) all.push([x, y, md.dFront(x, y)]);
    const bins = new Map(); for (const q of all) { const k = Math.floor(q[0] / 1.5); (bins.get(k) || bins.set(k, []).get(k)).push(q); }
    let sxy = 0, sxx = 0; const mean = new Map();
    for (const [k, l] of bins) { const my = l.reduce((t, q) => t + q[1], 0) / l.length, md_ = l.reduce((t, q) => t + q[2], 0) / l.length; mean.set(k, [my, md_]); for (const q of l) { sxy += (q[1] - my) * (q[2] - md_); sxx += (q[1] - my) ** 2; } }
    const k = sxy / sxx, a = -Math.atan(k), keys = [...mean.keys()].sort((p, q) => p - q), n = keys[keys.length - 1] + 1, c = new Float64Array(n);
    for (let i = 0; i < n; i++) { let j = i; while (!mean.has(j) && j < n) j++; const m = mean.get(j) || mean.get(keys[keys.length - 1]); c[i] = m[1] - k * m[0]; }
    for (let it = 0; it < 4; it++) { const o = c.slice(); for (let i = 0; i < n; i++) c[i] = (o[Math.max(0, i - 1)] + 2 * o[i] + o[Math.min(n - 1, i + 1)]) / 4; }      // the bridge end is flat: the line meets its mirror image there
    const oy = Math.min(...c), Yc = (x) => { const u = Math.abs(x) / 1.5 - 0.5, i = Math.max(0, Math.min(n - 2, Math.floor(u))); return (c[i] + (c[i + 1] - c[i]) * (u < 0 ? 0 : u - i) - oy) * Math.cos(a); };
    const step = 0.25, len = [0]; for (let i = 1; i * step < F.box[2] + 14; i++) len.push(len[i - 1] + Math.hypot(step, Yc(i * step) - Yc((i - 1) * step)));
    let sOf = (x) => { const u = Math.min(len.length - 1.001, Math.abs(x) / step), i = Math.floor(u); return Math.sign(x) * (len[i] + (len[i + 1] - len[i]) * (u - i)); };
    let xOf = (sv) => { const t = Math.abs(sv); let lo = 0, hi = len.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (len[m] < t) lo = m; else hi = m; } return Math.sign(sv) * (lo + (t - len[lo]) / (len[hi] - len[lo] || 1)) * step; };
    const T = D.lean != null && !POSED;                    // the sheet's own height is the drawing's front-view height; the lean turns the finished front as one piece
    const flat = T ? ([x, y]) => [sOf(x), y] : ([x, y]) => [sOf(x), (y - Yc(x) * Math.sin(a)) / Math.cos(a)], back = T ? (u, v) => [xOf(u), v] : (u, v) => { const x = xOf(u); return [x, Yc(x) * Math.sin(a) + v * Math.cos(a)]; };
    const f = own ? null : both([...ring(hole), ...half(outer, hole)], [...ring(holeD), ...half(outD, holeD)].map(flat)), thickness = [];
    const edge = box(holeD)[2], endPiece = [];                                     // everything outboard of the lens opening is end piece
    let slope = (x) => (Yc(Math.abs(x) + 0.75) - Yc(Math.max(0, Math.abs(x) - 0.75))) / (Math.abs(x) < 0.75 ? Math.abs(x) + 0.75 : 1.5), square = [];
    const verts = (own ? [] : P.verts).map(([x, y]) => { const [u, v] = f(x, y), q = back(u, v); thickness.push(md.thick(q[0], q[1])); square.push(Math.round(Math.min(1, Math.max(0, slope(q[0]))) * 1e3) / 1e3); endPiece.push(q[0] > edge); return [u === 0 ? -0.6 : u, v, 0]; });   // the centre edge overshoots a little; Mirror cuts it back on the centre line
    const sheet = md.sheet ?? thickness.slice().sort((p, q) => p - q)[thickness.length >> 1];
    // Edges are cut square to the drawing (straight back), so thickness is measured straight back too: thinner along the tilted face normal.
    thickness.forEach((t, i) => { thickness[i] = Math.round((endPiece[i] ? Math.max(t, sheet) + raise : md.sheet ? Math.max(t, sheet) : t > sheet * 1.25 ? t : sheet) * Math.cos(Math.atan(square[i])) * Math.cos(a) * 1e3) / 1e3; });
    const points = []; for (let sv = 0; sv < len[len.length - 1]; sv += 5) { const x = xOf(sv); points.push([Math.round(x * 1e3) / 1e3, Math.round(Yc(x) * 1e3) / 1e3]); }
    console.log(`front bend: curve of ${points.length} points from the top view, bridge ${Yc(0).toFixed(1)} mm behind the lens crown, lean ${((a * 180) / Math.PI).toFixed(1)}° from the side view, sheet ${sheet.toFixed(2)} mm`);
    // A window through the bridge (a double bridge). The sheet's faces run in rows from the centre line out to the lens opening.
    // The window is the faces taken out of the inner rows, from the centre line out to one column: its edge then runs along
    // edges the sheet already has (all quads, no vertex added), and those vertices are put on the window the drawing shows.
    const pinned = new Set(), sharp = []; let faces = own ? [] : P.faces;
    if (windowD && !(T && !process.env.TEMPLATE)) {
      const W = windowD.map(flat), R = W.filter((q) => q[0] >= 0), pick = (k) => R.reduce((m, q) => (q[0] + k * q[1] > m[0] + k * m[1] ? q : m)), up = pick(1), low = pick(-1);
      const onC = W.filter((q) => Math.abs(q[0]) < 1.5).map((q) => q[1]), topY = Math.max(...onC), botY = Math.min(...onC);
      const mid = verts.map((q, i) => [i, q]).filter(([, q]) => q[0] === -0.6).sort((m, n) => n[1][1] - m[1][1]).map(([i]) => i), rt = 1, rb = mid.length - 2;
      // strip r: the faces between row r and row r + 1, walked from the centre line outwards
      const strips = []; for (let r = 0; r + 1 < mid.length; r++) { let a = mid[r], b = mid[r + 1]; const A = [a], B = [b], F = [], done = new Set();
        for (;;) { const fi = faces.findIndex((q, i) => !done.has(i) && q.length === 4 && q.includes(a) && q.includes(b)); if (fi < 0) break; done.add(fi); const q = faces[fi], ia = q.indexOf(a), ib = q.indexOf(b);
          a = q[(ia + 1) % 4] === b ? q[(ia + 3) % 4] : q[(ia + 1) % 4]; b = q[(ib + 1) % 4] === q[ia] ? q[(ib + 3) % 4] : q[(ib + 1) % 4]; A.push(a); B.push(b); F.push(fi); }
        strips.push({ A, B, F }); }
      const K = rb > rt ? Math.min(...strips.slice(rt, rb).map((q) => q.F.length)) : 0;
      if (K >= 3) {
        // the column whose outline vertices, above and below, stand nearest over the window's corners: the faces at the corners then stay square
        let k = 1, best = Infinity; for (let c = 1; c <= K - 1; c++) { const e = Math.abs(verts[strips[rt - 1].A[c]][0] - up[0]) + Math.abs(verts[strips[rb].B[c]][0] - low[0]); if (e < best) { best = e; k = c; } }
        const gone = new Set(); for (let r = rt; r < rb; r++) for (let c = 0; c < k; c++) gone.add(strips[r].F[c]); faces = faces.filter((_, i) => !gone.has(i));
        const set = (i, x, y) => { verts[i][0] = x; verts[i][1] = y; pinned.add(i); };
        // along the window's top and bottom edges the vertices keep the spacing of the outline vertices above and below them, so the columns between stay upright
        const span = (row, c) => Math.max(0, verts[row[c]][0]) / Math.max(1e-6, verts[row[k]][0]), oT = strips[rt - 1].A, oB = strips[rb].B;
        // The side between the two corners: where the drawn side bends most (a knee) a vertex sits on the bend, the others spread evenly.
        const nW = W.length, iu = W.indexOf(up), il = W.indexOf(low), fwd = (il - iu + nW) % nW, dir = fwd <= nW / 2 ? 1 : nW - 1, path = []; for (let q = 0; q <= Math.min(fwd, nW - fwd); q++) path.push(W[(iu + q * dir) % nW]);
        const off = (q) => Math.abs((low[0] - up[0]) * (q[1] - up[1]) - (low[1] - up[1]) * (q[0] - up[0])) / Math.hypot(low[0] - up[0], low[1] - up[1]), knee = path.reduce((m, q) => (off(q) > off(m) ? q : m), path[0]), m = rb - rt - 1;
        const sideAt = (r) => (m === 1 && off(knee) > 0.3 ? knee : path[Math.round(((r - rt) / (rb - rt)) * (path.length - 1))]);
        // How round each corner is, is read off the drawing too. The window's edge after Subdivision depends only on the vertices along it
        // and on how sharp the corner vertices are kept, so it is worked out here and the corner (where it sits just outside the drawn
        // curve, and its sharpness) chosen so that the subdivided edge lies on the drawn one.
        const ctrl = (cu, cl) => { const o = []; for (let c = 0; c <= k; c++) { const t = span(oT, c); o.push([c ? cu[0] * t : 0, topY + (cu[1] - topY) * t]); } for (let r = rt + 1; r < rb; r++) o.push(sideAt(r).slice()); for (let c = k; c >= 0; c--) { const u = span(oB, c); o.push([c ? cl[0] * u : 0, botY + (cl[1] - botY) * u]); } return o; };
        const refine = (pts, sh) => { for (let lv = 0; lv < 5; lv++) { const o = [], t = []; pts.forEach((q, i) => { const e = i === 0 || i === pts.length - 1, w = e ? 1 : Math.min(1, Math.max(0, sh[i])), a = e ? q : [(pts[i - 1][0] + 6 * q[0] + pts[i + 1][0]) / 8, (pts[i - 1][1] + 6 * q[1] + pts[i + 1][1]) / 8];
            o.push([a[0] + (q[0] - a[0]) * w, a[1] + (q[1] - a[1]) * w]); t.push(Math.max(0, sh[i] - 1)); if (i + 1 < pts.length) { o.push([(q[0] + pts[i + 1][0]) / 2, (q[1] + pts[i + 1][1]) / 2]); t.push(0); } }); pts = o; sh = t; } return pts; };
        const near = (q, L) => L.reduce((d, p) => Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1])), Infinity), unit = (p, q) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [(p[0] - q[0]) / d, (p[1] - q[1]) / d]; };
        const base = ctrl(up, low), iU = k, iL = k + m + 1, out = (i, c) => { const a = unit(c, base[i - 1]), b = unit(c, base[i + 1]), d = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1; return [(a[0] + b[0]) / d, (a[1] + b[1]) / d]; }, nU = out(iU, up), nL = out(iL, low);
        const miss = (C, cu, cl, sU, sL) => { const sh = base.map(() => 0); sh[iU] = sU; sh[iL] = sL; const L = refine(ctrl(cu, cl), sh), a = L.filter((q) => Math.hypot(q[0] - C[0], q[1] - C[1]) < 3), b = R.filter((q) => Math.hypot(q[0] - C[0], q[1] - C[1]) < 3); return Math.max(...a.map((q) => near(q, R)), ...b.map((q) => near(q, L))); };
        let cu = up, cl = low, sU = 10, sL = 10;
        for (let pass = 0; pass < 2; pass++) for (const top of [true, false]) { let best = Infinity, pick = null; for (let d = 0; d <= 1.5; d += 0.1) for (const sv of [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 10]) { const c = top ? [up[0] + nU[0] * d, up[1] + nU[1] * d] : [low[0] + nL[0] * d, low[1] + nL[1] * d], e = top ? miss(up, c, cl, sv, sL) : miss(low, cu, c, sU, sv); if (e < best - 1e-9) { best = e; pick = [c, sv, e]; } }
          if (top) { cu = pick[0]; sU = pick[1]; } else { cl = pick[0]; sL = pick[1]; } console.log(`front: window ${top ? 'upper' : 'lower'} corner: vertex ${Math.hypot(pick[0][0] - (top ? up : low)[0], pick[0][1] - (top ? up : low)[1]).toFixed(1)} mm outside the drawn curve, sharpness ${pick[1]}, edge within ${pick[2].toFixed(2)} mm of the drawing`); }
        const placed = ctrl(cu, cl); for (let c = 0; c <= k; c++) { set(strips[rt].A[c], c ? placed[c][0] : -0.6, placed[c][1]); set(strips[rb - 1].B[c], c ? placed[placed.length - 1 - c][0] : -0.6, placed[placed.length - 1 - c][1]); }
        for (let r = rt + 1; r < rb; r++) set(strips[r].A[k], placed[k + r - rt][0], placed[k + r - rt][1]);
        sharp.push([strips[rt].A[k], Math.min(1, Math.sqrt(sU / 10))], [strips[rb - 1].B[k], Math.min(1, Math.sqrt(sL / 10))]);   // Blender's crease c is a sharpness of 10 c²
        // the sheet around the window makes room by itself: every vertex inside it settles midway between its neighbours
        const used = new Map(); for (const q of faces) q.forEach((p, n) => { const o = q[(n + 1) % q.length], e = p < o ? `${p},${o}` : `${o},${p}`; used.set(e, (used.get(e) || 0) + 1); });
        const fixed = new Set(), nb = verts.map(() => new Set()); for (const [e, n] of used) { const [p, o] = e.split(',').map(Number); nb[p].add(o); nb[o].add(p); if (n === 1) { fixed.add(p); fixed.add(o); } }
        const hb = box(holeD.map(flat)), free = [...nb.keys()].filter((i) => nb[i].size && !fixed.has(i) && verts[i][0] < hb[0] + 8 && verts[i][1] > verts[mid[mid.length - 1]][1] - 4 && verts[i][1] < verts[mid[0]][1] + 4);
        for (let it = 0; it < 300; it++) for (const i of free) { const n = [...nb[i]]; verts[i][0] = n.reduce((t, o) => t + Math.max(0, verts[o][0]), 0) / n.length; verts[i][1] = n.reduce((t, o) => t + verts[o][1], 0) / n.length; }
        // vertices left without a face (those that were inside the window) are dropped
        const keep = new Map(); for (const q of faces) for (const i of q) if (!keep.has(i)) keep.set(i, 0); let n = 0; const kept = []; verts.forEach((q, i) => { if (keep.has(i)) { keep.set(i, n++); kept.push(q); } });
        const before = verts.length; verts.length = 0; verts.push(...kept); faces = faces.map((q) => q.map((i) => keep.get(i))); sharp.forEach((q) => { q[0] = keep.get(q[0]); }); const pin = [...pinned].map((i) => keep.get(i)); pinned.clear(); pin.forEach((i) => pinned.add(i));
        thickness.length = square.length = verts.length;
        console.log(`front: window through the bridge, ${(box(W)[2] - box(W)[0]).toFixed(1)} x ${(topY - botY).toFixed(1)} mm: ${gone.size} faces taken out, ${before - verts.length} vertices dropped, none added; ${free.length} vertices settled round it`);
      } else console.log('front: the drawing shows a window through the bridge, but the sheet has too few rows of faces across the bridge to open one');
    }
    if (T && !process.env.TEMPLATE) { const R = ringCage(outD.map(flat), holeD.map(flat), windowD ? windowD.map(flat) : null); verts.length = 0; verts.push(...R.verts); faces = R.faces; pinned.clear(); R.pinned.forEach((i) => pinned.add(i)); sharp.length = 0; sharp.push(...R.sharp); thickness.length = square.length = 0; }
    unfold(verts, faces, pinned);
    // The outline is drawn by Subdivision, which pulls a curve inside its vertices. Each vertex on an outline is moved until the
    // subdivided curve, not the vertex, lies on the drawn line (the curve passes through (a + 4v + b) / 6 at a vertex v with neighbours a, b).
    { const used = new Map(); for (const q of faces) q.forEach((p, n) => { const o = q[(n + 1) % q.length], e = p < o ? `${p},${o}` : `${o},${p}`; used.set(e, (used.get(e) || 0) + 1); });
      const nb = new Map(); for (const [e, n] of used) { if (n !== 1) continue; const [p, o] = e.split(',').map(Number); (nb.get(p) || nb.set(p, []).get(p)).push(o); (nb.get(o) || nb.set(o, []).get(o)).push(p); }
      const lines = [outD, holeD, ...(windowD ? [windowD] : [])].map((L) => L.map(flat)), onLine = (q) => { let best = null, bd = Infinity; for (const L of lines) for (let i = 0; i < L.length; i++) { const p = L[i], r = L[(i + 1) % L.length], dx = r[0] - p[0], dy = r[1] - p[1], t = Math.min(1, Math.max(0, ((q[0] - p[0]) * dx + (q[1] - p[1]) * dy) / (dx * dx + dy * dy || 1))), x = p[0] + t * dx, y = p[1] + t * dy, d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; best = [x, y]; } } return [best, bd]; };
      const move = [...nb.keys()].filter((i) => verts[i][0] > 0.5 && !pinned.has(i) && nb.get(i).length === 2); let before = 0, after = 0;
      const area = (q) => { let t = 0; for (let i = 0; i < q.length; i++) { const p = verts[q[i]], r = verts[q[(i + 1) % q.length]]; t += Math.max(0, p[0]) * r[1] - Math.max(0, r[0]) * p[1]; } return t / 2; }, sign = Math.sign(faces.reduce((t, q) => t + area(q), 0)), size = faces.map((q) => area(q) * sign), touch = new Map(move.map((i) => [i, []])), held = new Set();
      // the widest corner of a face, in degrees: near 180 the face is a sliver there, and Subdivision folds it
      const bent = (q) => { let w = 0; for (let i = 0; i < q.length; i++) { const p = verts[q[(i + q.length - 1) % q.length]], c = verts[q[i]], r = verts[q[(i + 1) % q.length]], ax = Math.max(0, p[0]) - Math.max(0, c[0]), ay = p[1] - c[1], bx = Math.max(0, r[0]) - Math.max(0, c[0]), by = r[1] - c[1], cr = (bx * ay - by * ax) * sign, an = (Math.atan2(cr, ax * bx + ay * by) * 180) / Math.PI; w = Math.max(w, an < 0 ? an + 360 : an); } return w; }, flatness = faces.map(bent); faces.forEach((q, k) => q.forEach((i) => touch.get(i)?.push(k)));
      for (let it = 0; it < 6; it++) { let worst = 0; const step = move.map((i) => { const [a, b] = nb.get(i).map((j) => [Math.max(0, verts[j][0]), verts[j][1]]), v = verts[i], lim = [(a[0] + 4 * v[0] + b[0]) / 6, (a[1] + 4 * v[1] + b[1]) / 6], [t, d] = onLine(lim); worst = Math.max(worst, d); return d < 1.5 ? [t[0] - lim[0], t[1] - lim[1]] : [0, 0]; });
        if (!it) before = worst; after = worst;
        // a move that would squash a face it touches (to under half its size, or over itself) is not made: the outline keeps its small miss there
        move.forEach((i, n) => { const old = verts[i].slice(), fs = touch.get(i); verts[i][0] += 0.8 * step[n][0]; verts[i][1] += 0.8 * step[n][1]; if (fs.some((k) => area(faces[k]) * sign < 0.6 * size[k] || bent(faces[k]) > Math.max(150, flatness[k] + 1))) { verts[i][0] = old[0]; verts[i][1] = old[1]; held.add(i); } }); }
      console.log(`front: ${move.length} outline vertices moved so that the subdivided outline lies on the drawing (furthest ${before.toFixed(2)} -> ${after.toFixed(2)} mm at a vertex${held.size ? `; ${held.size} held back so that no face is squashed` : ''})`); }
    // Thickness is read where each vertex ended up (a window or an eased fold moves vertices after they were first placed).
    // A nose pad is a narrow rise, and Subdivision pulls a rise in below its cage vertices (on a creased outline the surface passes through (a + 4v + b) / 6).
    // Each vertex's share of the pad is raised by a third of what it stands above its neighbours, so that the surface, not the cage, comes up to the drawn height.
    const padUp = new Map(); if (md.sheet && !process.env.PADFLAT) { const cnt = new Map(), key = (p, o) => (p < o ? `${p},${o}` : `${o},${p}`); for (const q of faces) q.forEach((p, n) => { const k = key(p, q[(n + 1) % q.length]); cnt.set(k, (cnt.get(k) || 0) + 1); });
      const rim = new Map(), any = new Map(), link = (M, p, o) => { (M.get(p) || M.set(p, []).get(p)).push(o); (M.get(o) || M.set(o, []).get(o)).push(p); }; for (const [k, c] of cnt) { const [p, o] = k.split(',').map(Number); link(any, p, o); if (c === 1) link(rim, p, o); }
      const ex = verts.map(([u, v]) => { const q = back(Math.max(0, u), v); return q[0] > edge ? 0 : Math.max(0, md.thick(q[0], q[1]) - md.sheet); });
      ex.forEach((e, i) => { if (e < 0.3) return; const N = rim.get(i) || any.get(i) || []; if (N.length) padUp.set(i, Math.max(0, (e - N.reduce((t, j) => t + ex[j], 0) / N.length) / 3)); }); }
    verts.forEach(([u, v], i) => { const q = back(Math.max(0, u), v), sq = Math.round(Math.min(1, Math.max(0, slope(q[0]))) * 1e3) / 1e3, t = md.thick(q[0], q[1]) + (padUp.get(i) || 0); square[i] = sq;
      thickness[i] = Math.round((q[0] > edge ? Math.max(t, sheet) + raise : md.sheet ? Math.max(t, sheet) : t > sheet * 1.25 ? t : sheet) * Math.cos(Math.atan(sq)) * Math.cos(a) * 1e3) / 1e3; });
    // where the object sits: its origin is the sheet's own (height 0, depth 0 at the foremost point of the bend); turning it about the pivot moves that origin
    let place = { offset: oy, rise: 0 }; if (T) { const [yh, dh] = D.pivot, n0 = dh + (oy - dh - yh * Math.tan(a)) * Math.cos(a); place = { offset: dh + (n0 - dh) * Math.cos(a) + yh * Math.sin(a), rise: yh + (n0 - dh) * Math.sin(a) - yh * Math.cos(a) + md.lift }; console.log(`front: true shape, turned ${((a * 180) / Math.PI).toFixed(1)}° about height ${yh.toFixed(1)}, lifted ${md.lift.toFixed(2)} mm to where the side view has it`); }
    if (T) {
      // The cage is handed over in its final place: every vertex is bent along the curve and turned by the lean here, not by modifiers. What is seen in
      // Edit Mode is then the frame itself, and a vertex moved by hand moves where it is put. Only Mirror and Subdivision remain on the object.
      const aP = UPRIGHT ? 0 : a; if (UPRIGHT) { const [yh, dh] = D.pivot; place = { offset: dh + (oy - dh - yh * Math.tan(a)) * Math.cos(a), rise: 0 }; band = BAND != null && band ? band.map((h) => h - BAND) : null; }     // (upright: the end piece runs straight back at the height the front view gives it; meeting the temple belongs to the leaning stage)
      const S = solid({ verts, faces, thickness, square, sharp, D, outD, band, a: aP, place, edge, sOf, xOf, Yc, slope }), sn = Math.sin(aP), cs = Math.cos(aP);
      const put = ([sv, v, z]) => { if (sv < 0) sv = 0; const x = xOf(sv), t = Math.atan(slope(x)), d = -z, X = x - d * Math.sin(t), Y = Yc(x) + d * Math.cos(t); return [sv === 0 ? 0 : X, place.rise + Y * sn + v * cs, -(place.offset + Y * cs - v * sn)]; };
      return { name: 'face_front', material: 'acetate', subsurf: P.subsurf, mirror: true, baked: true, front: faces.length, faces: S.faces, creases: S.creases, ...(S.sharp ? { sharp: S.sharp } : {}), verts: S.verts.map(put) };
    }
    return { name: 'face_front', material: 'acetate', faces, subsurf: P.subsurf, plate: true, mirror: true, crease, thickness, curve: { points, lean: a, ...place }, square, squareZ: !T, verts, ...(sharp.length ? { sharp } : {}) };
  }
  if (!bend) {                                             // --push: the sheet stays flat and each vertex is pushed back to the depth the drawing gives there
    const f = both([...ring(hole), ...half(outer, hole)], [...ring(holeD), ...half(outD, holeD)]), thickness = [], depth = [];
    const verts = P.verts.map(([x, y]) => { const [u, v] = f(x, y); thickness.push(md.thick(u, v)); depth.push(Math.round(md.dFront(u, v) * 1e3) / 1e3); return [u, v, 0]; });
    const sheet = thickness.slice().sort((p, q) => p - q)[thickness.length >> 1]; thickness.forEach((t, i) => { thickness[i] = Math.round((t > sheet * 1.25 ? t : sheet) * 1e3) / 1e3; });
    return { name: 'face_front', material: 'acetate', faces: P.faces, subsurf: P.subsurf, plate: true, mirror: true, crease, thickness, depth, verts };
  }
  const { R, a, o } = best, flat = ([x, y]) => { const s = R * Math.asin(Math.min(0.999, Math.max(-0.999, x / R))), Y = R * (1 - Math.cos(s / R)); return [s, (y - Y * Math.sin(a)) / Math.cos(a)]; };   // the drawing, unrolled
  const back = (s, h) => { const Y = R * (1 - Math.cos(s / R)); return [R * Math.sin(s / R), Y * Math.sin(a) + h * Math.cos(a)]; };
  const f = both([...ring(hole), ...half(outer, hole)], [...ring(holeD), ...half(outD, holeD)].map(flat)), thickness = [];
  const verts = P.verts.map(([x, y]) => { const [u, v] = f(x, y), q = back(u, v); thickness.push(md.thick(q[0], q[1])); return [u, v, 0]; });           // flat, front face on the origin plane
  // A front is cut from one sheet: one thickness everywhere, more only where the drawing shows a raised part (end piece, nose pad).
  const sheet = thickness.slice().sort((p, q) => p - q)[thickness.length >> 1]; thickness.forEach((t, i) => { thickness[i] = Math.round((t > sheet * 1.25 ? t : sheet) * 1e3) / 1e3; });
  console.log(`front bend: radius ${R.toFixed(0)} mm, lean ${((a * 180) / Math.PI).toFixed(1)}°, sheet ${sheet.toFixed(2)} mm, fit ±${Math.sqrt(best.e).toFixed(2)} mm`);
  return { name: 'face_front', material: 'acetate', faces: P.faces, subsurf: P.subsurf, plate: true, mirror: true, crease, thickness, bend: { radius: R, lean: a, offset: o }, verts };
}
function lens(cage, S, D, rimS, rimD) {                   // thin bent sheet, seated in the rim: its depth is kept relative to the plate around it
  const ctl = (p) => { const L = largest(right(p.front)), b = box(L); return [...ring(L, 16), [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]]; };
  const f = both(ctl(S), ctl(D)), seat = !!rimS, ms = depthModel(seat ? rimS : S), md = depthModel(seat ? rimD : D);
  return cage.verts.map(([x, y, z]) => { const [u, v] = f(x, y), k = seat ? md.thick(u, v) / ms.thick(x, y) : 1, in_ = (-z - ms.dFront(x, y)) * k;
    if (md.pose && !POSED) { const [h, d] = md.pose(v, md.front0(u) + in_); return [u, h, -d]; }           // placed in the front's own frame, then turned with it
    return [u, v, -(md.dFront(u, v) + in_)]; });
}

// A temple or its core wire. Seen from the side it is one long outline: the two corners of its front end and
// its tip are matched, the rest follows by length. Its width at each station comes from the top view.
function arm(cage, S, D) {
  // Landmarks: the two corners of the temple's front end and its tip. The corners are the outline's own corners (the points furthest forward-and-up and
  // forward-and-down), not points a fixed distance in from the front: a front end cut on a slant (the template's) and one cut square (most drawings') have
  // those at quite different places, and the cage folded over itself at the lower corner.
  const ctl = (p) => { const L = ccw(largest(p.side)), hi = extreme(L, (q) => -q[0] + q[1]), lo = extreme(L, (q) => -q[0] - q[1]), mid = [(L[hi][0] + L[lo][0]) / 2, (L[hi][1] + L[lo][1]) / 2], tip = extreme(L, (q) => Math.hypot(q[0] - mid[0], q[1] - mid[1]));
    return chain(L, [lo, tip, hi, lo], [44, 44, 4]); };
  const f = warp(ctl(S), ctl(D)), ws = extents(S.top, 1), wd = extents(D.top, 1);
  // Each vertex keeps its place across the temple's width (as a share of the width at its depth). At the very front the template's outline is rounded off and its
  // width runs down to nothing, so a share taken there is meaningless (it threw the front row of vertices several millimetres sideways): the width is read no nearer
  // the front end than where each outline has reached its full width, and the share is kept within the width.
  const full = (p, e) => { const b = box(p.top.flat()), w = (d) => e.far(d) - e.near(d), ref = w(b[1] + 6); let d = b[1]; while (d < b[1] + 5 && !(w(d) > 0.92 * ref)) d += 0.1; return d; }, s0 = full(S, ws), t0 = full(D, wd);
  return cage.verts.map(([x, y, z]) => { const [d, v] = f(-z, y), ds = Math.max(-z, s0), dd = Math.max(d, t0), a = ws.near(ds), b = ws.far(ds), a2 = wd.near(dd), b2 = wd.far(dd), u = Math.min(1.08, Math.max(-0.08, (x - a) / (b - a || 1))); return [a2 + u * (b2 - a2), v, -d]; });
}
// The other way to fit a temple: by its centre line. The drawing gives that line (side view), the height of the
// section along it (side view) and its width (top view). The template is unrolled along its own line into a
// straight bar, resized station by station, and rolled up along the target's line. The ear bend of one is put on the ear bend of the other.
function spineOf(p) {
  const eS = extents(p.side, 0), eT = extents(p.top, 1), b = box(p.side.flat()), st = [], step = 0.5;
  for (let d = b[0]; d <= b[2]; d += step) st.push({ d, y: (eS.near(d) + eS.far(d)) / 2, chord: eS.far(d) - eS.near(d), x: (eT.near(d) + eT.far(d)) / 2, w: (eT.far(d) - eT.near(d)) / 2 });
  for (let it = 0; it < 6; it++) for (const k of ['y', 'x']) { const o = st.map((q) => q[k]); for (let i = 1; i < st.length - 1; i++) st[i][k] = (o[i - 1] + 2 * o[i] + o[i + 1]) / 4; }
  let len = 0; st.forEach((q, i) => { if (i) len += Math.hypot(q.d - st[i - 1].d, q.y - st[i - 1].y); q.s = len; });
  st.forEach((q, i) => { const a = st[Math.max(0, i - 2)], c = st[Math.min(st.length - 1, i + 2)], l = Math.hypot(c.d - a.d, c.y - a.y) || 1; q.t = [(c.d - a.d) / l, (c.y - a.y) / l]; q.h = Math.max(0.3, (q.chord / 2) * q.t[0]); q.w = Math.max(0.3, q.w); });
  // the ear bend: where the line turns fastest, away from the two ends
  let bend = 0, top = 0; for (let i = 20; i < st.length - 20; i++) { const a = st[i - 12].t, c = st[i + 12].t, k = Math.abs(a[0] * c[1] - a[1] * c[0]); if (k > top) { top = k; bend = i; } }
  const at = (sv) => { const u = Math.max(0, Math.min(len, sv)); let lo = 0, hi = st.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (st[m].s < u) lo = m; else hi = m; } const f = (u - st[lo].s) / (st[hi].s - st[lo].s || 1), A = st[lo], B = st[hi], mix = (k) => A[k] + (B[k] - A[k]) * f, t = [A.t[0] + (B.t[0] - A.t[0]) * f, A.t[1] + (B.t[1] - A.t[1]) * f], over = sv - u;
    return { d: mix('d') + t[0] * over, y: mix('y') + t[1] * over, x: mix('x'), h: mix('h'), w: mix('w'), t }; };
  return { st, len, bend: st[bend].s, at };
}
function arm2(cage, S, D) {
  const a = spineOf(S), b = spineOf(D);
  const along = (sv) => (sv <= 0 ? sv : sv >= a.len ? b.len + (sv - a.len) : sv < a.bend ? (sv / a.bend) * b.bend : b.bend + ((sv - a.bend) / (a.len - a.bend)) * (b.len - b.bend));
  return cage.verts.map(([x, y, z]) => {
    const d = -z; let best = 0, bd = Infinity; for (let i = 0; i < a.st.length; i++) { const q = a.st[i], e = (q.d - d) ** 2 + (q.y - y) ** 2; if (e < bd) { bd = e; best = i; } }
    const q = a.st[best], sv = q.s + (d - q.d) * q.t[0] + (y - q.y) * q.t[1], A = a.at(sv), n = -(d - A.d) * A.t[1] + (y - A.y) * A.t[0], l = x - A.x;      // unrolled: along, across (height), sideways
    const B = b.at(along(sv)), n2 = (n * B.h) / A.h, l2 = (l * B.w) / A.w;
    return [B.x + l2, B.y + n2 * B.t[0], -(B.d - n2 * B.t[1])];
  });
}
// Hardware keeps its size and moves to where the drawing puts it.
const centre = (p, side) => { const pick = (loops) => (side ? loops.filter((L) => { const b = box(L); return (b[0] + b[2]) * side > 0; }) : loops), bb = (loops) => { const all = loops.flat(), b = box(all); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
  const fr = bb(pick(p.front)), tp = bb(pick(p.top)); return [fr[0], fr[1], -tp[1]]; };
function hardware(cage, S, D) {
  const two = S.front.some((L) => box(L)[2] < 0) && S.front.some((L) => box(L)[0] > 0);          // one object holding a left and a right piece
  const move = (side) => { const a = centre(S, side), b = centre(D, side); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; }, m = two ? { 1: move(1), [-1]: move(-1) } : { 1: move(0), [-1]: move(0) };
  return cage.verts.map(([x, y, z]) => { const t = m[x < 0 ? -1 : 1]; return [x + t[0], y + t[1], z + t[2]]; });
}

// ---------- refinement against the drawing ----------
// One step of Catmull-Clark on a closed cage: where each cage vertex ends up on the finished surface, and the surface itself.
function subdivide(verts, faces) {
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const fp = faces.map((f) => mul(f.reduce((s, i) => add(s, verts[i]), [0, 0, 0]), 1 / f.length)), edges = new Map(), ek = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  faces.forEach((f, fi) => f.forEach((a, i) => { const b = f[(i + 1) % f.length], k = ek(a, b); (edges.get(k) || edges.set(k, { a, b, f: [] }).get(k)).f.push(fi); }));
  for (const e of edges.values()) if (e.f.length !== 2) return null;                                  // open surface
  const n = verts.length, pos = verts.map(() => null), F = verts.map(() => [0, 0, 0]), R = verts.map(() => [0, 0, 0]), nf = new Int32Array(n), ne = new Int32Array(n), nb = verts.map(() => []);
  faces.forEach((f, fi) => f.forEach((v) => { F[v] = add(F[v], fp[fi]); nf[v]++; }));
  let id = n; const eid = new Map();
  for (const [k, e] of edges) { const m = mul(add(verts[e.a], verts[e.b]), 0.5); R[e.a] = add(R[e.a], m); R[e.b] = add(R[e.b], m); ne[e.a]++; ne[e.b]++; nb[e.a].push(e.b); nb[e.b].push(e.a); eid.set(k, id++); pos.push(mul(add(add(verts[e.a], verts[e.b]), add(fp[e.f[0]], fp[e.f[1]])), 0.25)); }
  for (let v = 0; v < n; v++) { const k = ne[v]; pos[v] = k ? mul(add(add(mul(F[v], 1 / nf[v]), mul(R[v], 2 / k)), mul(verts[v], k - 3)), 1 / k) : verts[v]; }
  const f0 = id; for (const p of fp) pos.push(p);
  const idx = []; faces.forEach((f, fi) => f.forEach((v, i) => { const e1 = eid.get(ek(v, f[(i + 1) % f.length])), e0 = eid.get(ek(f[(i + f.length - 1) % f.length], v)); idx.push(v, e1, f0 + fi, v, f0 + fi, e0); }));
  const nrm = verts.map(() => [0, 0, 0]);
  for (let t = 0; t < idx.length; t += 3) { const a = pos[idx[t]], b = pos[idx[t + 1]], c = pos[idx[t + 2]], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = idx[t]; nrm[v] = add(nrm[v], [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]); }
  return { pos, idx, nrm: nrm.map((q) => mul(q, 1 / (Math.hypot(...q) || 1))), nb };
}
// The finished surface is compared with the drawing one view at a time. Wherever a cage vertex lands on the
// silhouette of a view, it is moved until that silhouette lies on the drawn outline; the rest of the cage follows smoothly.
export function refine(cage, D, rounds = 8, gain = 0.8, reach = 1.6) {
  let verts = cage.verts.map((v) => v.slice()); const n = verts.length, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const views = ['front', 'top', 'side'].filter((v) => D[v]).map((v) => ({ ...VIEWS[v], T: outlineField(D[v], 0.1, 3) }));
  const twin = new Int32Array(n).fill(-1); if (cage.name === 'face_front') { const key = (x, y, z) => `${Math.round(x * 50)},${Math.round(y * 50)},${Math.round(z * 50)}`, at = new Map(cage.verts.map((v, i) => [key(...v), i])); cage.verts.forEach((v, i) => { const j = at.get(key(-v[0], v[1], v[2])); if (j !== undefined) twin[i] = j; }); }
  let left = 0;
  for (let r = 0; r < rounds; r++) {
    const S = subdivide(verts, cage.faces); if (!S) return null;
    const flat = { pos: S.pos.flat(), idx: S.idx }, off = verts.map(() => [0, 0, 0]), cnt = verts.map(() => [0, 0, 0]); left = 0;
    for (const V of views) {
      const B = outlineField(outline(flat, V), 0.1, 3), g = (x, y) => { const h = 0.15, gx = V.T.sample(x + h, y) - V.T.sample(x - h, y), gy = V.T.sample(x, y + h) - V.T.sample(x, y - h), l = Math.hypot(gx, gy) || 1; return [gx / l, gy / l]; };
      for (let i = 0; i < n; i++) {
        const p = S.pos[i], x = dot(p, V.u), y = dot(p, V.v); if (Math.abs(dot(S.nrm[i], V.w)) > 0.5 || Math.abs(B.sample(x, y)) > 0.15) continue;      // not on this view's silhouette
        const d = V.T.sample(x, y); if (Math.abs(d) > reach) continue; const q = g(x, y); left = Math.max(left, Math.abs(d));
        for (let a = 0; a < 3; a++) { const m = -d * (q[0] * V.u[a] + q[1] * V.v[a]), w = Math.abs(V.u[a]) + Math.abs(V.v[a]); if (w) { off[i][a] += m; cnt[i][a]++; } }
      }
    }
    for (let a = 0; a < 3; a++) {
      const fixed = new Uint8Array(n), val = new Float64Array(n); for (let i = 0; i < n; i++) if (cnt[i][a]) { fixed[i] = 1; val[i] = off[i][a] / cnt[i][a]; }
      for (let it = 0; it < 40; it++) { const nx = val.slice(); for (let i = 0; i < n; i++) if (!fixed[i] && S.nb[i].length) { let s = 0; for (const j of S.nb[i]) s += val[j]; nx[i] = s / S.nb[i].length; } val.set(nx); }
      for (let i = 0; i < n; i++) { let m = val[i]; if (twin[i] >= 0) m = (m + (a === 0 ? -1 : 1) * val[twin[i]]) / 2; if (a === 0 && twin[i] === i) m = 0; verts[i][a] += m * gain; }
    }
  }
  return { verts, left };
}

export function fit(cages, src, dst, opts = {}) {
  const S = new Map(src.map((p) => [p.name, p])), D = new Map(dst.map((p) => [p.name, p])), out = [];
  // The front and the lenses are made from the drawing; the template need not have them. (A template that does, with --plate, is the older way.)
  const drawnFront = (d) => d && d.lean != null && !POSED && !opts.bend && !opts.push && !process.env.TEMPLATE;
  cages = [...cages]; for (const n of ['lenses', 'face_front']) if (!cages.some((c) => c.name === n)) cages.push({ name: n });
  const twin = (name) => D.get(name) || dst.find((p) => p.name.startsWith(name));                 // front_hinge -> front_hinge_detail
  const how = (n) => (n === 'face_front' ? front : n === 'lenses' ? lens : /hinge|screw/.test(n) ? hardware : /temple/.test(n) ? (opts.spine ? arm2 : arm) : null);
  for (let c of cages) {
    let s = S.get(c.name), d = twin(c.name), name = d ? d.name : c.name;
    if (!d && c.name === 'front_screw') { s = S.get('front_hinge'); d = twin('front_hinge'); }      // a screw goes where its hinge goes
    if (c.name === 'face_front' && d && (opts.plate || drawnFront(d))) { const plateT = opts.plate || { subsurf: 2 }; const ts = D.get('left_temple')?.side || D.get('right_temple')?.side; let band = null;
      if (ts && !POSED) { const pts = ts.flat(), d0 = Math.min(...pts.map((q) => q[0])), butt = pts.filter((q) => q[0] < d0 + 1.5).map((q) => q[1]); band = [Math.min(...butt), Math.max(...butt)]; }   // the height of the temple where it meets the front
      let r = plate(plateT, d, opts.crease ?? 0, opts.bend, opts.push, opts.raise, band);
      // The last stage turns the standing front to the side view's lean (see the end of fit()). Turned about the joint alone it need not land where the side view draws it:
      // it is then slid, without turning, until its box in the side view (height and depth) sits on the drawn front's box. Slid forward, its outer end no longer
      // reaches the temple, so the front is made once more with that end reaching that much further back.
      if (d.lean != null && UPRIGHT && d.side && !process.env.NOTILT && !process.env.NOSLIDE) { const a = (d.lean * Math.PI) / 180, [yh, dh] = d.pivot, c = Math.cos(a), sn = Math.sin(a), b = [Infinity, Infinity, -Infinity, -Infinity];
        for (const [, h, z] of r.verts) { const dp = -z, H = yh + (h - yh) * c + (dp - dh) * sn, Dp = dh + (dp - dh) * c - (h - yh) * sn; b[0] = Math.min(b[0], Dp); b[1] = Math.min(b[1], H); b[2] = Math.max(b[2], Dp); b[3] = Math.max(b[3], H); }
        const sb = box(d.side.flat()); SLIDE = [(sb[1] + sb[3] - b[1] - b[3]) / 2, (sb[0] + sb[2] - b[0] - b[2]) / 2];          /* the two boxes centred on each other (putting the foremost points together instead was tried: better on three frames, worse on one, whose side view draws the front 3 mm deeper than its top view and lean give) */
        console.log(`front: after the turn, slid ${SLIDE[0].toFixed(2)} mm up and ${SLIDE[1].toFixed(2)} mm back to where the side view draws the front (its box there: ${(sb[2] - sb[0]).toFixed(1)} deep, ${(sb[3] - sb[1]).toFixed(1)} tall; the turned front: ${(b[2] - b[0]).toFixed(1)} deep, ${(b[3] - b[1]).toFixed(1)} tall)`);
        /* made again: now it is known where the temple will be against the turned front, so an end piece can end at the temple's own height, and reach it */
        REACH = SLIDE[1] < -0.3 ? -SLIDE[1] / c : 0; BAND = SLIDE[0]; console.log(`front: made again, its end piece ending at the temple's height${REACH ? ` and reaching ${REACH.toFixed(2)} mm further back, to meet the temple after the slide` : ''}`); r = plate(plateT, d, opts.crease ?? 0, opts.bend, opts.push, opts.raise, band); REACH = 0; BAND = null; }
      out.push({ ...r, verts: r.verts.map((v) => v.map((n) => Math.round(n * 1e4) / 1e4)) });
      continue; }
    if (!d && s && /hinge|screw|temple_sub/.test(c.name)) {                                         // not drawn as a part of its own (a real drawing): it goes where the temple it is fixed to goes
      const fnArm = opts.spine ? arm2 : arm, pair = (side) => [S.get(side + '_temple'), D.get(side + '_temple')], own = c.name.match(/^(left|right)_/);
      if (pair('left')[1] && pair('right')[1]) {
        let verts;
        if (/temple_sub/.test(c.name)) verts = fnArm(c, ...pair(own[1]));
        else if (D.get('hinge_pin') && cages.some((q) => q.name === 'front_screw')) {              // the drawing shows the hinge pin: every hinge part moves so the template's pin (its screw) lands there
          const pin = D.get('hinge_pin'), mid = (L) => { const b = box(L); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }, y = mid(pin.side[0])[1], screw = cages.find((q) => q.name === 'front_screw').verts;
          const move = (sign) => { const vs = screw.filter((v) => Math.sign(v[0]) === sign), m = [0, 1, 2].map((i) => (Math.min(...vs.map((v) => v[i])) + Math.max(...vs.map((v) => v[i]))) / 2), t = mid(pin.top.find((L) => Math.sign(mid(L)[0]) === sign)); return [t[0] - m[0], y - m[1], -t[1] - m[2]]; };
          const L = move(1), Rr = move(-1); verts = c.verts.map((v) => { const k = v[0] > 0 ? L : Rr; return [v[0] + k[0], v[1] + k[1], v[2] + k[2]]; });
          console.log('placed ', c.name.padEnd(18), `on the hinge pin the drawing shows: moved ${L.map((n) => n.toFixed(1)).join(', ')}`);
          out.push({ ...c, verts: verts.map((v) => v.map((n) => Math.round(n * 1e4) / 1e4)) }); continue;
        }
        else {                                                                                      // hardware keeps its size: one move per side, the one the temple makes at that spot
          const move = (vs, side) => { if (!vs.length) return [0, 0, 0]; const [ps, pd] = pair(side), m = vs.reduce((a, v) => [a[0] + v[0] / vs.length, a[1] + v[1] / vs.length, a[2] + v[2] / vs.length], [0, 0, 0]);
            const start = box(ps.side.flat())[0] + 1.5, q = [m[0], m[1], Math.min(m[2], -start)], r = fnArm({ verts: [q] }, ps, pd)[0]; return [r[0] - q[0], r[1] - q[1], r[2] - q[2]]; };
          const L = move(c.verts.filter((v) => v[0] > 0), 'left'), Rr = move(c.verts.filter((v) => v[0] <= 0), 'right'), t = own ? (own[1] === 'left' ? L : Rr) : null;
          verts = c.verts.map((v) => { const k = t || (v[0] > 0 ? L : Rr); return [v[0] + k[0], v[1] + k[1], v[2] + k[2]]; });
        }
        console.log('carried', c.name.padEnd(18), 'with its temple: the drawing does not show it on its own');
        out.push({ ...c, verts: verts.map((v) => v.map((n) => Math.round(n * 1e4) / 1e4)) }); continue;
      }
    }
    if (c.name === 'lenses' && !c.verts) { if (d && d.front && D.get('face_front')?.top && !process.env.TEMPLATELENS) out.push({ name: 'lenses', material: 'lens', solidify: d.thickness || 1.2 }); else console.log('skipped', c.name); continue; }
    if (!c.verts) { console.log('skipped', c.name); continue; }
    const fn = how(c.name); if (!s || !d || !fn) { console.log('skipped', c.name); continue; }
    const seat = opts.seat || (fn === lens && (!d.top || !d.side));                                 // a lens drawn from the front only sits in the rim the way the template's does
    let verts = fn(c, s, d, seat ? S.get('face_front') : null, D.get('face_front'));
    if (fn !== hardware && opts.refine !== false) { const r = refine({ ...c, verts }, d); if (r) { verts = r.verts; console.log('refined', name.padEnd(18), 'largest silhouette gap in the last round', r.left.toFixed(2), 'mm'); } }
    if (c.solidify && d.thickness) c = { ...c, solidify: d.thickness };                           // the drawing states the lens thickness
    out.push({ ...c, name, verts: verts.map((v) => v.map((n) => Math.round(n * 1e4) / 1e4)) });
  }
  // The lens is made from its outline, not from the template's lens (stretched to a new outline, that one creased across its middle): the right-hand lens only,
  // as rings shrinking from the drawn outline to a middle point, lying in the front's bend (one even curve through the top view's front line across the lens,
  // half a sheet behind it). The left one is the Mirror modifier's.
  { const li = out.findIndex((p) => p.name === 'lenses'), dl = D.get('lenses'), fr = D.get('face_front');
    if (li >= 0 && dl && dl.front && fr && fr.top && !process.env.TEMPLATELENS) { const L = ccw(largest(right(dl.front))), b = box(L), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, N = 48, R = 5;
      const len = [0]; for (let i = 0; i < L.length; i++) { const q = L[(i + 1) % L.length]; len.push(len[i] + Math.hypot(q[0] - L[i][0], q[1] - L[i][1])); }
      const at = (t) => { let i = 0; while (i < L.length - 1 && len[i + 1] < t) i++; const q = L[(i + 1) % L.length], u = (t - len[i]) / (len[i + 1] - len[i] || 1); return [L[i][0] + u * (q[0] - L[i][0]), L[i][1] + u * (q[1] - L[i][1])]; }, rim = Array.from({ length: N }, (_, k) => at((len[L.length] * k) / N));
      // the bend across the lens: depth = A + B x + C x^2 through the top view's front line (least squares)
      const eN = extents([largest(fr.top)], 0), xs = [], ds = []; for (let x = b[0]; x <= b[2]; x += 1) { const d = eN.near(x); if (Number.isFinite(d)) { xs.push(x - cx); ds.push(d); } }
      const m = [0, 0, 0, 0, 0], r = [0, 0, 0]; xs.forEach((x, i) => { for (let k = 0; k < 5; k++) m[k] += x ** k; for (let k = 0; k < 3; k++) r[k] += ds[i] * x ** k; });
      const det = (a) => a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6]), M = [m[0], m[1], m[2], m[1], m[2], m[3], m[2], m[3], m[4]], col = (k) => M.map((v, i) => (i % 3 === k ? r[(i / 3) | 0] : v)), Dt = det(M), co = [0, 1, 2].map((k) => det(col(k)) / Dt);
      const sheet = depthModel(fr).sheet || 4, c = Math.cos(((fr.lean || 0) * Math.PI) / 180), dh = fr.pivot ? fr.pivot[1] : 0, depth = (x, y) => { const d = co[0] + co[1] * (x - cx) + co[2] * ((x - cx) ** 2 + (y - cy) ** 2) + sheet / 2; return dh + (d - dh) * c; };
      const verts = [], faces = []; for (let k = 0; k < R; k++) { const f = 1 - k / R; for (const q of rim) { const x = cx + (q[0] - cx) * f, y = cy + (q[1] - cy) * f; verts.push([x, y, -depth(x, y)]); } }
      verts.push([cx, cy, -depth(cx, cy)]); for (let k = 0; k + 1 < R; k++) for (let i = 0; i < N; i++) faces.push([k * N + i, k * N + (i + 1) % N, (k + 1) * N + (i + 1) % N, (k + 1) * N + i]);
      for (let i = 0; i < N; i++) faces.push([(R - 1) * N + i, (R - 1) * N + (i + 1) % N, R * N]);
      out[li] = { name: 'lenses', material: 'lens', subsurf: 0, mirror: true, solidify: out[li].solidify || 1.2, verts: verts.map((v) => v.map((n) => Math.round(n * 1e4) / 1e4)), faces };
      console.log(`lenses: made from the drawn outline (${N} points round, ${R} rings to a middle point; ${verts.length} vertices), right-hand lens + Mirror; lying in the front's bend, ${(1 / (2 * co[2] || 1e-9)).toFixed(0)} mm radius across the lens`); } }
  // The drawing itself goes into the file as three line drawings standing round the frame: the top view under it, the side view beside it, and the
  // front view ahead of it, leaning as the front leans (it shows the front square on). They are there to model against; they are not exported.
  const ff = D.get('face_front'), md = ff && ff.lean != null && !POSED ? depthModel(ff) : null;
  if (md?.pose) { const verts = [], edges = [], r = (n) => Math.round(n * 1e3) / 1e3, add = (L, P) => { const o = verts.length; L.forEach((q) => verts.push(P(q).map(r))); L.forEach((_, i) => edges.push([o + i, o + ((i + 1) % L.length)])); };
    const sides = dst.flatMap((p) => p.side || []).flat(), fronts = dst.flatMap((p) => p.front || []).flat(), under = Math.min(...sides.map((q) => q[1])) - 12, beside = Math.max(...fronts.map((q) => Math.abs(q[0]))) + 15;
    for (const p of dst) { for (const L of p.front || []) add(L, ([x, y]) => { const [h, d] = md.pose(y, -12); return [x, h, -d]; }); for (const L of p.top || []) add(L, ([x, d]) => [x, under, -d]); for (const L of p.side || []) add(L, ([d, h]) => [beside, h, -d]); }
    out.push({ name: 'drawing', reference: true, verts, edges, faces: [] }); }
  // The last stage: the front (and the lenses in it) is built standing, as the front view and the top view draw it, and is then turned to the lean the side view shows,
  // about the height and depth where the temple meets it. The turn is the object's rotation, not baked into the mesh: set it to 0 and the front is back on its two views.
  if (ff && ff.lean != null && UPRIGHT && !process.env.NOTILT) { const t = [(ff.lean * Math.PI) / 180, ff.pivot[0], ff.pivot[1], 0, 0];
    if (SLIDE) { t[3] = SLIDE[0]; t[4] = SLIDE[1]; }
    for (const p of out) if (p.name === 'face_front' || p.name === 'lenses' || p.name.startsWith('front_')) p.tilt = t;
    console.log(`front: turned ${ff.lean.toFixed(1)}° to the side view's lean about height ${ff.pivot[0].toFixed(1)}, depth ${ff.pivot[1].toFixed(1)} (object rotation; the mesh itself stands as the front and top views draw it)`); }
  { const fin = dst.find((p) => p.finish)?.finish; if (fin) for (const p of out) if (p.material === 'acetate') p.finish = fin; }      // the look the sheet gives the acetate
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const { readFileSync, writeFileSync } = await import('node:fs');
  const args = process.argv.slice(2), opts = {}, pi = args.indexOf('--plate');             // --plate <cage.json> <surface.obj> [crease]: stretch a front-surface template onto the drawing (the older way; without it the front is made from the drawing)
  if (pi >= 0) { const [, pj, po, cr] = args.splice(pi, 4), { readObj } = await import('./objsheet.mjs'), P = JSON.parse(readFileSync(pj, 'utf8'))[0]; opts.plate = { ...P, outline: outline(readObj(po), VIEWS.front) }; opts.crease = +(cr || 0); }
  const gi = args.indexOf('--lean'); if (gi >= 0) { args.splice(gi, 1); UPRIGHT = false; }        // --lean: turn the front to the side view's lean (the default leaves everything as the front and top views draw it)
  const g2 = args.indexOf('--upright'); if (g2 >= 0) args.splice(g2, 1);
  const qi = args.indexOf('--posed'); if (qi >= 0) { args.splice(qi, 1); POSED = true; }         // --posed: read the front view as the leaning frame seen from ahead (the old reading), not as the front's true shape
  const ui = args.indexOf('--push'); if (ui >= 0) { args.splice(ui, 1); opts.push = true; }       // --push: no bend, each vertex pushed back to the drawn depth
  const ri = args.indexOf('--raise'); if (ri >= 0) { opts.raise = +args.splice(ri, 2)[1]; }          // --raise <mm>: extra thickness for the raised parts of the front (see reach.mjs)
  const ei = args.indexOf('--seat'); if (ei >= 0) { args.splice(ei, 1); opts.seat = true; }        // --seat: keep the lens where it sits in the rim, by the rim's depth
  const si = args.indexOf('--spine'); if (si >= 0) { args.splice(si, 1); opts.spine = true; }      // --spine: fit temples by their centre line instead of by their outline
  const bi = args.indexOf('--bend'); if (bi >= 0) { args.splice(bi, 1); opts.bend = true; }       // --bend: wrap the front with one Bend modifier instead of pushing it back point by point
  const [cageFile, srcSheet, dstSheet, outFile] = args;
  const out = fit(JSON.parse(readFileSync(cageFile, 'utf8')), readSheet(readFileSync(srcSheet, 'utf8')), readSheet(readFileSync(dstSheet, 'utf8')), opts);
  writeFileSync(outFile, JSON.stringify(out));
  for (const p of out) if (!p.reference) console.log(p.name.padEnd(18), p.verts.length, 'cage vertices,', p.faces.length, 'faces', p.baked ? '· closed cage in its final place: Mirror + Subdivision only' : p.plate ? `· front surface + Solidify ${Math.min(...p.thickness).toFixed(1)}–${Math.max(...p.thickness).toFixed(1)} mm` : '');
}
