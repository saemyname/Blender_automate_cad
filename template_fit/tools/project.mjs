// Orthographic projection of the part solids into drawing linework, with hidden lines removed.
// Outlines are the smooth silhouette: where the surface normal turns edge-on to the view.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function project(parts, view, opts = {}) {              // view = { u, v, w }, w points at the viewer
  const { u, v, w } = view, CELL = 2.5, hash = new Map();
  const occ = [];                                    // opaque triangles, in view space
  const P = (pos, i) => { const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]; return [dot(p, u), dot(p, v), dot(p, w)]; };
  for (const part of parts) {
    if (part.material === 'lens') continue;
    const { pos, idx } = part.solid;
    for (let t = 0; t < idx.length; t += 3) {
      const a = P(pos, idx[t]), b = P(pos, idx[t + 1]), c = P(pos, idx[t + 2]), den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(den) < 1e-9) continue;
      const id = occ.length; occ.push([a, b, c, den]);
      const x0 = Math.floor(Math.min(a[0], b[0], c[0]) / CELL), x1 = Math.floor(Math.max(a[0], b[0], c[0]) / CELL), y0 = Math.floor(Math.min(a[1], b[1], c[1]) / CELL), y1 = Math.floor(Math.max(a[1], b[1], c[1]) / CELL);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x * 100003 + y; (hash.get(k) || hash.set(k, []).get(k)).push(id); }
    }
  }
  const hidden = (m) => {
    const list = hash.get(Math.floor(m[0] / CELL) * 100003 + Math.floor(m[1] / CELL)); if (!list) return false;
    for (const id of list) {
      const [a, b, c, den] = occ[id];
      const l1 = ((b[1] - c[1]) * (m[0] - c[0]) + (c[0] - b[0]) * (m[1] - c[1])) / den, l2 = ((c[1] - a[1]) * (m[0] - c[0]) + (a[0] - c[0]) * (m[1] - c[1])) / den, l3 = 1 - l1 - l2;
      if (l1 < 0.002 || l2 < 0.002 || l3 < 0.002) continue;
      if (l1 * a[2] + l2 * b[2] + l3 * c[2] > m[2] + 0.15) return true;
    }
    return false;
  };

  const out = { solid: [], lens: [] };
  for (const part of parts) {
    const { pos, idx } = part.solid, nv = pos.length / 3, n = new Float64Array(nv * 3);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ex = pos[b] - pos[a], ey = pos[b + 1] - pos[a + 1], ez = pos[b + 2] - pos[a + 2], fx = pos[c] - pos[a], fy = pos[c + 1] - pos[a + 1], fz = pos[c + 2] - pos[a + 2];
      const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
      for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
    }
    const g = new Float64Array(nv);
    for (let i = 0; i < nv; i++) { const l = Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]) || 1; n[i * 3] /= l; n[i * 3 + 1] /= l; n[i * 3 + 2] /= l; g[i] = n[i * 3] * w[0] + n[i * 3 + 1] * w[1] + n[i * 3 + 2] * w[2]; }
    const segs = [];
    for (let t = 0; t < idx.length; t += 3) {
      const tri = [idx[t], idx[t + 1], idx[t + 2]], cut = [];
      for (let e = 0; e < 3; e++) {
        let i = tri[e], j = tri[(e + 1) % 3]; if (i > j) [i, j] = [j, i];
        if ((g[i] < 0) === (g[j] < 0)) continue;
        const s = g[i] / (g[i] - g[j]), a = P(pos, i), b = P(pos, j);
        const nx = n[i * 3] + (n[j * 3] - n[i * 3]) * s, ny = n[i * 3 + 1] + (n[j * 3 + 1] - n[i * 3 + 1]) * s, nz = n[i * 3 + 2] + (n[j * 3 + 2] - n[i * 3 + 2]) * s;
        cut.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, nx * u[0] + ny * u[1] + nz * u[2], nx * v[0] + ny * v[1] + nz * v[2]]);
      }
      if (cut.length !== 2) continue;
      // test just outside the outline, so the part's own facets cannot hide its silhouette
      const ox = cut[0][3] + cut[1][3], oy = cut[0][4] + cut[1][4], ol = Math.hypot(ox, oy) || 1;
      const m = [(cut[0][0] + cut[1][0]) / 2 + (ox / ol) * 0.12, (cut[0][1] + cut[1][1]) / 2 + (oy / ol) * 0.12, (cut[0][2] + cut[1][2]) / 2];
      if (!hidden(m)) segs.push([cut[0], cut[1]]);
    }
    // Hard edges: where two faces meet at a sharp angle (an end cap, a step, a chamfer), or where a
    // surface simply stops. A smooth silhouette never finds these, and they are what separates parts.
    const fn = [], edges = new Map();
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ex = pos[b] - pos[a], ey = pos[b + 1] - pos[a + 1], ez = pos[b + 2] - pos[a + 2], fx = pos[c] - pos[a], fy = pos[c + 1] - pos[a + 1], fz = pos[c + 2] - pos[a + 2];
      const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx, l = Math.hypot(nx, ny, nz);
      fn.push(l > 1e-12 ? [nx / l, ny / l, nz / l] : null);
      if (l <= 1e-12) continue;
      for (let e = 0; e < 3; e++) { const i = idx[t + e], j = idx[t + ((e + 1) % 3)]; if (i === j) continue; const k = i < j ? i * 4194304 + j : j * 4194304 + i; (edges.get(k) || edges.set(k, []).get(k)).push(t / 3); }
    }
    const sharp = Math.cos(((opts.crease ?? 38) * Math.PI) / 180), hard = [];
    for (const [k, fs] of edges) {
      const na = fn[fs[0]], nb = fs.length > 1 ? fn[fs[1]] : null;
      if (nb && na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2] > sharp) continue;
      const fa = dot(na, w), fb = nb ? dot(nb, w) : -1;
      if (fa <= 0.02 && fb <= 0.02) continue;                                      // both faces turned away
      const i = Math.floor(k / 4194304), j = k % 4194304, a = P(pos, i), b = P(pos, j);
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 + 0.05];
      if (!hidden(m)) hard.push([a, b]);
    }
    (part.material === 'lens' ? out.lens : out.solid).push(...chain(segs), ...chain(hard));
  }
  if (opts.seams !== false) out.solid.push(...seams(parts, P, out.solid));
  const long = (l) => { let d = 0; for (let k = 1; k < l.length; k++) d += Math.hypot(l[k][0] - l[k - 1][0], l[k][1] - l[k - 1][1]); return d > (opts.minLength ?? 0.9); };
  out.solid = out.solid.filter(long); out.lens = out.lens.filter(long);          // specks are not lines
  return out;
}

// Where one part stops and another begins on the page. The parts are painted into a fine grid by
// depth; wherever two neighbouring cells show different parts, that boundary is a line, unless an
// outline already runs there.
function seams(parts, P, drawn) {
  const S = 0.1, solid = parts.map((p, i) => [p, i]).filter(([p]) => p.material !== 'lens');
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const tris = [];
  for (const [part, id] of solid) {
    const { pos, idx } = part.solid, v = []; for (let i = 0; i < pos.length / 3; i++) { const q = P(pos, i); v.push(q); x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    for (let t = 0; t < idx.length; t += 3) tris.push([v[idx[t]], v[idx[t + 1]], v[idx[t + 2]], id]);
  }
  if (solid.length < 2 || !tris.length) return [];                     // one part alone has no seams
  x0 -= 1; y0 -= 1; const nx = Math.ceil((x1 - x0 + 1) / S), ny = Math.ceil((y1 - y0 + 1) / S);
  const depth = new Float32Array(nx * ny).fill(-Infinity), who = new Int16Array(nx * ny).fill(-1);
  for (const [a, b, c, id] of tris) {
    const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(den) < 1e-12) continue;
    const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - x0) / S)), i1 = Math.min(nx - 1, Math.ceil((Math.max(a[0], b[0], c[0]) - x0) / S));
    const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1], c[1]) - y0) / S)), j1 = Math.min(ny - 1, Math.ceil((Math.max(a[1], b[1], c[1]) - y0) / S));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = x0 + (i + 0.5) * S, py = y0 + (j + 0.5) * S;
      const l1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / den, l2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      const z = l1 * a[2] + l2 * b[2] + l3 * c[2], k = j * nx + i; if (z > depth[k]) { depth[k] = z; who[k] = id; }
    }
  }
  const taken = new Set(), cell = (x, y) => `${Math.round(x / 0.3)},${Math.round(y / 0.3)}`;
  for (const line of drawn) for (let k = 1; k < line.length; k++) { const [ax, ay] = line[k - 1], [bx, by] = line[k], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.15)); for (let q = 0; q <= n; q++) taken.add(cell(ax + ((bx - ax) * q) / n, ay + ((by - ay) * q) / n)); }
  const near = (x, y) => { for (let dx = -0.3; dx <= 0.3; dx += 0.3) for (let dy = -0.3; dy <= 0.3; dy += 0.3) if (taken.has(cell(x + dx, y + dy))) return true; return false; };
  const segs = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = who[j * nx + i], r = who[j * nx + i + 1], u = who[(j + 1) * nx + i], X = x0 + (i + 1) * S, Y = y0 + (j + 1) * S;
    if (a >= 0 && r >= 0 && a !== r && !near(X, Y - S / 2)) segs.push([[X, Y - S], [X, Y]]);
    if (a >= 0 && u >= 0 && a !== u && !near(X - S / 2, Y)) segs.push([[X - S, Y], [X, Y]]);
  }
  return chain(segs).filter((l) => l.length > 12).map((l) => { for (let s = 0; s < 6; s++) l = l.map((p, k) => (k === 0 || k === l.length - 1 ? p : [(l[k - 1][0] + 2 * p[0] + l[k + 1][0]) / 4, (l[k - 1][1] + 2 * p[1] + l[k + 1][1]) / 4])); return l; });
}

function chain(segs) {                                // join segments end to end into polylines
  const key = (p) => `${Math.round(p[0] * 500)},${Math.round(p[1] * 500)}`, ends = new Map(), used = new Uint8Array(segs.length), lines = [];
  segs.forEach((s, i) => s.forEach((p) => { const k = key(p); (ends.get(k) || ends.set(k, []).get(k)).push(i); }));
  const grow = (line, atEnd) => {
    for (;;) {
      const tip = atEnd ? line[line.length - 1] : line[0], next = (ends.get(key(tip)) || []).find((i) => !used[i]);
      if (next === undefined) return;
      used[next] = 1; const [a, b] = segs[next], other = key(a) === key(tip) ? b : a;
      atEnd ? line.push(other) : line.unshift(other);
    }
  };
  segs.forEach((s, i) => { if (used[i]) return; used[i] = 1; const line = [s[0], s[1]]; grow(line, true); grow(line, false); lines.push(line.map(([x, y]) => [x, y])); });
  return lines;
}
