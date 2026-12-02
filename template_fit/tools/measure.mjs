// Two-way surface distance between meshes: every vertex of A to the nearest point on B's triangles, and back.
export function triGrid(pos, idx, cell = 2) {
  const g = new Map(), key = (i, j, k) => `${i},${j},${k}`, tris = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = [pos[idx[t] * 3], pos[idx[t] * 3 + 1], pos[idx[t] * 3 + 2]], b = [pos[idx[t + 1] * 3], pos[idx[t + 1] * 3 + 1], pos[idx[t + 1] * 3 + 2]], c = [pos[idx[t + 2] * 3], pos[idx[t + 2] * 3 + 1], pos[idx[t + 2] * 3 + 2]];
    const id = tris.length; tris.push([a, b, c]);
    const lo = [0, 1, 2].map((q) => Math.floor(Math.min(a[q], b[q], c[q]) / cell)), hi = [0, 1, 2].map((q) => Math.floor(Math.max(a[q], b[q], c[q]) / cell));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) { const kk = key(i, j, k); (g.get(kk) || g.set(kk, []).get(kk)).push(id); }
  }
  return { g, tris, cell, key };
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function ptTri(p, [a, b, c]) {                              // Ericson, closest point on triangle
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return Math.hypot(...ap);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return Math.hypot(...bp);
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return Math.hypot(ap[0] - ab[0] * v, ap[1] - ab[1] * v, ap[2] - ab[2] * v); }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return Math.hypot(...cp);
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return Math.hypot(ap[0] - ac[0] * w, ap[1] - ac[1] * w, ap[2] - ac[2] * w); }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); const q = [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; return Math.hypot(ap[0] - ab[0] * v - ac[0] * w, ap[1] - ab[1] * v - ac[1] * w, ap[2] - ab[2] * v - ac[2] * w);
}
export function dists(pos, G) {
  const out = [];
  for (let i = 0; i < pos.length; i += 3) {
    const p = [pos[i], pos[i + 1], pos[i + 2]], c = p.map((v) => Math.floor(v / G.cell)); let best = Infinity;
    for (let r = 1; r <= 4 && best > (r - 1) * G.cell; r++) { const seen = new Set();
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let d = -r; d <= r; d++) { const l = G.g.get(G.key(c[0] + a, c[1] + b, c[2] + d)); if (!l) continue; for (const id of l) { if (seen.has(id)) continue; seen.add(id); const q = ptTri(p, G.tris[id]); if (q < best) best = q; } } }
    out.push(best);
  }
  return out.sort((a, b) => a - b);
}
export const stat = (d) => `med ${d[d.length >> 1].toFixed(2)} p90 ${d[Math.floor(d.length * 0.9)].toFixed(2)} p99 ${d[Math.floor(d.length * 0.99)].toFixed(2)} max ${d[d.length - 1].toFixed(2)}`;
