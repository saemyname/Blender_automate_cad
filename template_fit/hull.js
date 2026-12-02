// Rebuilds a solid part from three closed outlines: its front, top and side views.
// A point belongs to the part when all three outlines contain it. Each outline becomes a signed
// distance map, the three are combined with a soft maximum (which rounds the edges where they meet),
// and the surface is meshed as quads. Pure maths: runs in the browser and in Node.
// Axes: x right, y up, z forward. Views: front (x, y) · top (x, depth) · side (depth, y), depth = -z.

// ---------- 2D: outline -> signed distance ----------
function fillMask(polys, x0, y0, nx, ny, S) {            // even-odd fill, so holes just work
  const mask = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const y = y0 + (j + 0.5) * S, xs = [];
    for (const P of polys) for (let i = 0, n = P.length; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n];
      if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - x0) / S - 0.5)), i1 = Math.min(nx - 1, Math.floor((xs[k + 1] - x0) / S - 0.5));
      for (let i = i0; i <= i1; i++) mask[j * nx + i] = 1;
    }
  }
  return mask;
}
function edt1(f, n, d, v, z) {                           // Felzenszwalb, one line of squared distances
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s; do { const p = v[k]; s = (f[q] + q * q - (f[p] + p * p)) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0);
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[q] = (q - p) * (q - p) + f[p]; }
}
function distanceTo(mask, nx, ny, target) {              // squared distance (in cells) to the nearest cell equal to target
  const BIG = 1e12, g = new Float64Array(nx * ny), m = Math.max(nx, ny), f = new Float64Array(m), d = new Float64Array(m), v = new Int32Array(m), z = new Float64Array(m + 1);
  for (let i = 0; i < nx; i++) { for (let j = 0; j < ny; j++) f[j] = mask[j * nx + i] === target ? 0 : BIG; edt1(f, ny, d, v, z); for (let j = 0; j < ny; j++) g[j * nx + i] = d[j]; }
  for (let j = 0; j < ny; j++) { for (let i = 0; i < nx; i++) f[i] = g[j * nx + i]; edt1(f, nx, d, v, z); for (let i = 0; i < nx; i++) g[j * nx + i] = d[i]; }
  return g;
}
export function outlineField(polys, S = 0.1, pad = 2.5) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const P of polys) for (const [x, y] of P) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const box = [x0, y0, x1, y1]; x0 -= pad; y0 -= pad;
  const nx = Math.ceil((x1 + pad - x0) / S), ny = Math.ceil((y1 + pad - y0) / S), mask = fillMask(polys, x0, y0, nx, ny, S);
  const out = distanceTo(mask, nx, ny, 1), inn = distanceTo(mask, nx, ny, 0), d = new Float32Array(nx * ny);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? -(Math.sqrt(inn[i]) - 0.5) * S : (Math.sqrt(out[i]) - 0.5) * S;
  // Near the outline the grid estimate is only good to a cell. There the true distance to the
  // nearest outline segment is used instead, so the surface built from it is smooth, not stepped.
  const B = 1, buckets = new Map(), bk = (i, j) => i * 100003 + j;
  for (const P of polys) for (let i = 0, n = P.length; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n], seg = [a[0], a[1], b[0] - a[0], b[1] - a[1]];
    for (let u = Math.floor((Math.min(a[0], b[0]) - 0.8) / B); u <= Math.floor((Math.max(a[0], b[0]) + 0.8) / B); u++) for (let v = Math.floor((Math.min(a[1], b[1]) - 0.8) / B); v <= Math.floor((Math.max(a[1], b[1]) + 0.8) / B); v++) { const k = bk(u, v); (buckets.get(k) || buckets.set(k, []).get(k)).push(seg); }
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i; if (Math.abs(d[k]) > 0.7) continue;
    const x = x0 + (i + 0.5) * S, y = y0 + (j + 0.5) * S, list = buckets.get(bk(Math.floor(x / B), Math.floor(y / B))); if (!list) continue;
    let m = Infinity; for (const [ax, ay, ex, ey] of list) { const t = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1))), q = (x - ax - ex * t) ** 2 + (y - ay - ey * t) ** 2; if (q < m) m = q; }
    if (m < Infinity) d[k] = (mask[k] ? -1 : 1) * Math.sqrt(m);
  }
  const sample = (x, y) => {                             // bilinear; far outside counts as outside
    const u = (x - x0) / S - 0.5, w = (y - y0) / S - 0.5;
    if (u < 0 || w < 0 || u > nx - 1 || w > ny - 1) return pad;
    const i = Math.min(nx - 2, Math.floor(u)), j = Math.min(ny - 2, Math.floor(w)), a = u - i, b = w - j, k = j * nx + i;
    return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + nx] * (1 - a) + d[k + nx + 1] * a) * b;
  };
  return { sample, box };
}

// ---------- 3D: three outlines -> one solid ----------
const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };

// Nearest and farthest extent of an outline along one axis, as functions of the other axis.
// axis 0: for each x, the range of y. axis 1: for each y, the range of x.
export function extents(polys, axis, S = 0.1) {
  const o = 1 - axis; let a0 = Infinity, a1 = -Infinity;
  for (const P of polys) for (const p of P) { a0 = Math.min(a0, p[axis]); a1 = Math.max(a1, p[axis]); }
  const n = Math.max(2, Math.ceil((a1 - a0) / S) + 1), lo = new Float32Array(n).fill(Infinity), hi = new Float32Array(n).fill(-Infinity);
  for (const P of polys) for (let i = 0, m = P.length; i < m; i++) {
    const p = P[i], q = P[(i + 1) % m], u0 = Math.min(p[axis], q[axis]), u1 = Math.max(p[axis], q[axis]);
    for (let k = Math.max(0, Math.ceil((u0 - a0) / S)); k <= Math.min(n - 1, Math.floor((u1 - a0) / S)); k++) {
      const u = a0 + k * S, t = Math.abs(q[axis] - p[axis]) < 1e-9 ? 0 : (u - p[axis]) / (q[axis] - p[axis]), w = p[o] + (q[o] - p[o]) * t;
      if (w < lo[k]) lo[k] = w; if (w > hi[k]) hi[k] = w;
    }
  }
  for (let k = 0; k < n; k++) if (lo[k] === Infinity) { const j = k ? k - 1 : 1; lo[k] = lo[j]; hi[k] = hi[j]; }
  for (const arr of [lo, hi]) for (let s = 0; s < 3; s++) { let prev = arr[0]; for (let k = 1; k < n - 1; k++) { const cur = arr[k]; arr[k] = (prev + 2 * cur + arr[k + 1]) / 4; prev = cur; } }
  const at = (arr) => (u) => { const f = Math.min(n - 1.001, Math.max(0, (u - a0) / S)), k = Math.floor(f); return arr[k] + (arr[k + 1] - arr[k]) * (f - k); };
  return { near: at(lo), far: at(hi), min: Math.min(...lo), max: Math.max(...hi) };
}

// A bent sheet's face as depth(x, y) = a(x) + b(y) + cross terms. Seen from above we only know, for
// each x, the extreme of that depth over the y the part covers there; seen from the side, the same
// for each y. Alternating between the two recovers a and b for a given set of cross terms.
// Cross terms (twist and double curvature) are in X = |x| - mean, Y = y - mean: XY, X²Y, XY², X²Y².
export function bentFace(F, edgeTop, edgeSide, pick, cross = [0, 0, 0, 0]) {
  const S = 0.25, [x0, y0, x1, y1] = F.box, nx = Math.ceil((x1 - x0) / S) + 1, ny = Math.ceil((y1 - y0) / S) + 1;
  const inside = new Uint8Array(nx * ny); let sx = 0, sy = 0, n = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (F.sample(x0 + i * S, y0 + j * S) < 0) { inside[j * nx + i] = 1; sx += Math.abs(x0 + i * S); sy += y0 + j * S; n++; }
  const mxc = sx / n, myc = sy / n, X = Float64Array.from({ length: nx }, (_, i) => Math.abs(x0 + i * S) - mxc), Y = Float64Array.from({ length: ny }, (_, j) => y0 + j * S - myc);
  const cr = (Xi, Yj) => Xi * Yj * (cross[0] + cross[1] * Xi + cross[2] * Yj + cross[3] * Xi * Yj);
  const a = new Float64Array(nx), b = new Float64Array(ny), eT = Float64Array.from({ length: nx }, (_, i) => edgeTop(x0 + i * S)), eS = Float64Array.from({ length: ny }, (_, j) => edgeSide(y0 + j * S));
  a.set(eT);
  for (let it = 0; it < 16; it++) {
    for (let j = 0; j < ny; j++) { let m = null; for (let i = 0; i < nx; i++) if (inside[j * nx + i]) { const v = a[i] + cr(X[i], Y[j]); m = m === null ? v : pick(m, v); } if (m !== null) b[j] = eS[j] - m; }
    for (let i = 0; i < nx; i++) { let m = null; for (let j = 0; j < ny; j++) if (inside[j * nx + i]) { const v = b[j] + cr(X[i], Y[j]); m = m === null ? v : pick(m, v); } if (m !== null) a[i] = eT[i] - m; }
  }
  // rows and columns that only graze the part (its very edge) carry no reliable reading: continue the trend from inside
  const mend = (arr, m, count) => {
    const ok = (k) => count[k] >= 8; let first = -1, last = -1; for (let k = 0; k < m; k++) if (ok(k)) { if (first < 0) first = k; last = k; }
    if (first < 0) return;
    for (let k = 0; k < m; k++) { if (ok(k)) continue; let l = k - 1, r = k + 1; while (l >= 0 && !ok(l)) l--; while (r < m && !ok(r)) r++;
      if (l >= 0 && r < m) arr[k] = arr[l] + ((arr[r] - arr[l]) * (k - l)) / (r - l);
      else if (l >= 0) { const q = Math.max(first, l - 6); arr[k] = arr[l] + (l > q ? ((arr[l] - arr[q]) / (l - q)) * (k - l) : 0); }
      else { const q = Math.min(last, r + 6); arr[k] = arr[r] + (q > r ? ((arr[r] - arr[q]) / (r - q)) * (k - r) : 0); } }
  };
  const cx = new Int32Array(nx), cy = new Int32Array(ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (inside[j * nx + i]) { cx[i]++; cy[j]++; }
  mend(a, nx, cx); mend(b, ny, cy);
  for (const arr of [a, b]) for (let q = 0; q < 6; q++) { let prev = arr[0]; for (let k = 1; k < arr.length - 1; k++) { const cur = arr[k]; arr[k] = (prev + 2 * cur + arr[k + 1]) / 4; prev = cur; } }   // no kinks in the face
  const lin = (arr, m, u) => { const f = Math.min(m - 1.001, Math.max(0, u)), k = Math.floor(f); return arr[k] + (arr[k + 1] - arr[k]) * (f - k); };
  const depth = (x, y) => lin(a, nx, (x - x0) / S) + lin(b, ny, (y - y0) / S) + cr(Math.abs(x) - mxc, y - myc);
  // how unevenly a second pair of edge lines (the far side of a sheet of even thickness) sits behind this face
  depth.misfit = (farTop, farSide, known) => {
    const dx = [], dy = [], my = new Float64Array(ny).fill(-Infinity);
    for (let i = 0; i < nx; i++) { let m = -Infinity; for (let j = 0; j < ny; j++) if (inside[j * nx + i]) { const v = a[i] + b[j] + cr(X[i], Y[j]); if (v > m) m = v; if (v > my[j]) my[j] = v; } if (m > -Infinity) dx.push(farTop(x0 + i * S) - m); }
    for (let j = 0; j < ny; j++) if (my[j] > -Infinity) dy.push(farSide(y0 + j * S) - my[j]);
    const all = [...dx, ...dy].sort((p, q) => p - q), t = known ?? all[all.length >> 1];
    // judged on the best-fitting 70%: pads and end pieces stand proud of the sheet and must not steer the fit
    const dev = all.map((v) => Math.abs(v - t)).sort((p, q) => p - q), keep = Math.max(1, Math.floor(dev.length * 0.7));
    return { thick: t, cost: dev.slice(0, keep).reduce((sum, v) => sum + v, 0) / keep };
  };
  return depth;
}

// A sheet of even thickness shows four edge lines (near and far, from above and from the side).
// The cross terms are tuned until the far pair sits one even thickness behind the near pair.
export function fitSheet(F, eT, eS, known) {
  let c = [0, 0, 0, 0], best = bentFace(F, eT.near, eS.near, Math.min, c), cost = best.misfit(eT.far, eS.far, known).cost;
  const step = [2e-3, 4e-5, 4e-5, 1e-6];
  for (let round = 0; round < 7; round++) {
    for (let q = 0; q < 4; q++) for (const dir of [1, -1]) {
      const t = c.slice(); t[q] += dir * step[q]; const f = bentFace(F, eT.near, eS.near, Math.min, t), k = f.misfit(eT.far, eS.far, known).cost;
      if (k < cost - 1e-5) { c = t; best = f; cost = k; q--; break; }
    }
    for (let q = 0; q < 4; q++) step[q] /= 2;
  }
  best.cross = c; best.cost = cost;
  return best;
}

// mode 'solid': the part is whatever all three outlines allow.
// mode 'plate': the same, but its front face is a bent sheet: front-most line seen from above
//               plus front-most line seen from the side. (A frame front.)
// mode 'shell': a thin bent sheet with both faces built that way. (A lens.)
export function hull(front, top, side, opts = {}) {      // each: array of closed polylines [[x, y], ...]
  const F = outlineField(front), T = outlineField(top), Sd = outlineField(side), k = opts.round ?? 0.3, mode = opts.mode || 'solid';
  let f = (x, y, z) => smax(smax(F.sample(x, y), T.sample(x, -z), k), Sd.sample(-z, y), k), model = null;
  if (mode !== 'solid') {
    const eT = extents(top, 0), eS = extents(side, 1);
    const dFront = mode === 'shell' ? fitSheet(F, eT, eS, opts.thickness) : bentFace(F, eT.near, eS.near, Math.min);
    // Thickness behind the front face. Seen from above, the back-most line at each x sits one
    // thickness behind the deepest front point there; seen from the side, the same for each y.
    const G = 0.25, gx = Math.ceil((F.box[2] - F.box[0]) / G) + 1, gy = Math.ceil((F.box[3] - F.box[1]) / G) + 1, tx = new Float32Array(gx).fill(NaN), ty = new Float32Array(gy).fill(NaN), mx = new Float32Array(gx).fill(-Infinity), my = new Float32Array(gy).fill(-Infinity);
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) { const x = F.box[0] + i * G, y = F.box[1] + j * G; if (F.sample(x, y) >= 0) continue; const v = dFront(x, y); if (v > mx[i]) mx[i] = v; if (v > my[j]) my[j] = v; }
    for (let i = 0; i < gx; i++) if (mx[i] > -Infinity) tx[i] = Math.max(0.3, eT.far(F.box[0] + i * G) - mx[i]);
    for (let j = 0; j < gy; j++) if (my[j] > -Infinity) ty[j] = Math.max(0.3, eS.far(F.box[1] + j * G) - my[j]);
    const fill = (a) => { let last = NaN; for (let i = 0; i < a.length; i++) { if (isNaN(a[i])) a[i] = last; else last = a[i]; } for (let i = a.length - 1; i >= 0; i--) { if (isNaN(a[i])) a[i] = last; else last = a[i]; } return a; };
    fill(tx); fill(ty);
    for (const arr of [tx, ty]) for (let q = 0; q < 10; q++) { let prev = arr[0]; for (let k = 1; k < arr.length - 1; k++) { const cur = arr[k]; arr[k] = (prev + 2 * cur + arr[k + 1]) / 4; prev = cur; } }
    const lin = (a, u) => { const q = Math.min(a.length - 1.001, Math.max(0, u)), i = Math.floor(q); return a[i] + (a[i + 1] - a[i]) * (q - i); };
    let thick;
    if (mode === 'shell') { const t = opts.thickness ?? Math.max(0.3, dFront.misfit(eT.far, eS.far).thick); thick = () => t; }      // a lens has one thickness
    else {
      // Plain plate: the thinner of what the top and the side allow. Inside a region the drawing
      // marks as raised (a nose pad, an end piece), the full depth seen from above.
      const R = opts.raised && opts.raised.length ? outlineField(opts.raised) : null;
      const base = (x, y) => Math.min(lin(tx, (x - F.box[0]) / G), lin(ty, (y - F.box[1]) / G));
      thick = (x, y) => { const b = base(x, y); if (!R) return b; const w = Math.min(1, Math.max(0, 0.5 - R.sample(x, y) / 0.8)); return b + (lin(tx, (x - F.box[0]) / G) - b) * w; };
      model = { dFront, base, thick: (x, y) => thick(x, y) };
    }
    const dBack = (x, y) => dFront(x, y) + thick(x, y);
    if (!model) model = { dFront, thick: (x, y) => thick(x, y) };
    const faceFront = (x, y, z) => dFront(x, y) + z;                 // > 0 in front of the bent face (depth = -z)
    const faceBack = (x, y, z) => -z - dBack(x, y);                  // > 0 behind the back face
    const solid = f;
    f = mode === 'shell' ? (x, y, z) => smax(smax(F.sample(x, y), faceFront(x, y, z), k * 0.5), faceBack(x, y, z), k * 0.5)
      : (x, y, z) => smax(smax(solid(x, y, z), faceFront(x, y, z), k), faceBack(x, y, z), k);
  }
  const lo = [Math.max(F.box[0], T.box[0]), Math.max(F.box[1], Sd.box[1]), -Math.min(T.box[3], Sd.box[2])];
  const hi = [Math.min(F.box[2], T.box[2]), Math.min(F.box[3], Sd.box[3]), -Math.max(T.box[1], Sd.box[0])];
  const thin = Math.min(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const S = opts.cell ?? Math.min(0.36, Math.max(0.12, thin / 10));
  return { ...relax(surfaceNets(f, lo.map((v) => v - 2 * S), hi.map((v) => v + 2 * S), S), opts.relax ?? 10), field: f, cell: S, model };
}

// Taubin smoothing: takes the grid's staircase out of the surface without shrinking the part.
function relax(m, passes) {
  const n = m.pos.length / 3, nb = Array.from({ length: n }, () => []);
  for (let i = 0; i < m.lines.length; i += 2) { nb[m.lines[i]].push(m.lines[i + 1]); nb[m.lines[i + 1]].push(m.lines[i]); }
  const p = Float32Array.from(m.pos), q = new Float32Array(p.length);
  for (let s = 0; s < passes * 2; s++) {
    const w = s % 2 ? -0.53 : 0.5;
    for (let i = 0; i < n; i++) {
      const l = nb[i]; if (!l.length) { q[i * 3] = p[i * 3]; q[i * 3 + 1] = p[i * 3 + 1]; q[i * 3 + 2] = p[i * 3 + 2]; continue; }
      let x = 0, y = 0, z = 0; for (const j of l) { x += p[j * 3]; y += p[j * 3 + 1]; z += p[j * 3 + 2]; }
      q[i * 3] = p[i * 3] + w * (x / l.length - p[i * 3]); q[i * 3 + 1] = p[i * 3 + 1] + w * (y / l.length - p[i * 3 + 1]); q[i * 3 + 2] = p[i * 3 + 2] + w * (z / l.length - p[i * 3 + 2]);
    }
    p.set(q);
  }
  m.pos = Array.from(p); return m;
}

// Surface nets: one vertex in every cell the surface passes through, one quad across every grid edge it cuts.
export function surfaceNets(f, lo, hi, S) {
  const nx = Math.ceil((hi[0] - lo[0]) / S) + 1, ny = Math.ceil((hi[1] - lo[1]) / S) + 1, nz = Math.ceil((hi[2] - lo[2]) / S) + 1;
  const val = new Float32Array(nx * ny * nz), at = (i, j, k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) val[at(i, j, k)] = f(lo[0] + i * S, lo[1] + j * S, lo[2] + k * S);
  const cell = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1), ca = (i, j, k) => (k * (ny - 1) + j) * (nx - 1) + i, pos = [];
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = C.map(([a, b, c]) => val[at(i + a, j + b, k + c)]); let neg = 0; for (const q of v) if (q < 0) neg++;
    if (neg === 0 || neg === 8) continue;
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of E) { if ((v[a] < 0) === (v[b] < 0)) continue; const t = v[a] / (v[a] - v[b]); x += C[a][0] + (C[b][0] - C[a][0]) * t; y += C[a][1] + (C[b][1] - C[a][1]) * t; z += C[a][2] + (C[b][2] - C[a][2]) * t; n++; }
    cell[ca(i, j, k)] = pos.length / 3; pos.push(lo[0] + (i + x / n) * S, lo[1] + (j + y / n) * S, lo[2] + (k + z / n) * S);
  }
  const idx = [], lines = [];
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d); lines.push(a, b, b, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = val[at(i, j, k)] < 0;
    if (a !== val[at(i + 1, j, k)] < 0) quad(cell[ca(i, j - 1, k - 1)], cell[ca(i, j, k - 1)], cell[ca(i, j, k)], cell[ca(i, j - 1, k)], !a);
    if (a !== val[at(i, j + 1, k)] < 0) quad(cell[ca(i - 1, j, k - 1)], cell[ca(i - 1, j, k)], cell[ca(i, j, k)], cell[ca(i, j, k - 1)], !a);
    if (a !== val[at(i, j, k + 1)] < 0) quad(cell[ca(i - 1, j - 1, k)], cell[ca(i, j - 1, k)], cell[ca(i, j, k)], cell[ca(i - 1, j, k)], !a);
  }
  return { pos, idx, lines, uv: new Array((pos.length / 3) * 2).fill(0) };
}
