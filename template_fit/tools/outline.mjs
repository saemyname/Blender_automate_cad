// Closed outline(s) of one part seen from one direction: what its view in the drawing is made of.
// The part's triangles are painted into a fine grid and the edge of the painted area is traced.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function outline(solid, view, S = 0.08) {
  const { u, v } = view, { pos, idx } = solid, P = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) { const p = [pos[i], pos[i + 1], pos[i + 2]], q = [dot(p, u), dot(p, v)]; P.push(q); x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
  x0 -= 4 * S; y0 -= 4 * S; const nx = Math.ceil((x1 - x0) / S) + 5, ny = Math.ceil((y1 - y0) / S) + 5, mask = new Uint8Array(nx * ny);
  for (let t = 0; t < idx.length; t += 3) {
    const a = P[idx[t]], b = P[idx[t + 1]], c = P[idx[t + 2]], den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(den) < 1e-12) continue;
    const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - x0) / S)), i1 = Math.min(nx - 1, Math.ceil((Math.max(a[0], b[0], c[0]) - x0) / S));
    const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1], c[1]) - y0) / S)), j1 = Math.min(ny - 1, Math.ceil((Math.max(a[1], b[1], c[1]) - y0) / S));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = x0 + (i + 0.5) * S, py = y0 + (j + 0.5) * S;
      const l1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / den, l2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / den;
      if (l1 >= -1e-6 && l2 >= -1e-6 && 1 - l1 - l2 >= -1e-6) mask[j * nx + i] = 1;
    }
  }
  return trace(mask, nx, ny, x0, y0, S);
}

// Closed loops around the painted cells of a grid.
export function trace(mask, nx, ny, x0, y0, S) {
  // trace: every boundary between a painted and an unpainted cell is one unit edge; edges link at grid corners
  const next = new Map(), key = (i, j) => j * (nx + 1) + i, add = (a, b) => { (next.get(a) || next.set(a, []).get(a)).push(b); };
  const m = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? 0 : mask[j * nx + i]);
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    if (m(i, j) !== m(i - 1, j) && j < ny) { const a = key(i, j), b = key(i, j + 1); m(i, j) ? add(b, a) : add(a, b); }       // vertical edge, painted side kept on the left
    if (m(i, j) !== m(i, j - 1) && i < nx) { const a = key(i, j), b = key(i + 1, j); m(i, j) ? add(a, b) : add(b, a); }       // horizontal edge
  }
  const loops = [];
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const loop = []; let cur = start;
      for (;;) { const outs = next.get(cur); if (!outs || !outs.length) break; const nb = outs.pop(); loop.push([x0 + (cur % (nx + 1)) * S, y0 + Math.floor(cur / (nx + 1)) * S]); cur = nb; if (cur === start) break; }
      if (loop.length > 12) loops.push(loop);
    }
  }
  // the staircase is smoothed, then thinned to a point every ~0.3 mm
  return loops.map((L) => {
    for (let s = 0; s < 5; s++) { const n = L.length; L = L.map((p, i) => { const a = L[(i + n - 1) % n], b = L[(i + 1) % n]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]; }); }
    const step = Math.max(1, Math.round(0.3 / S)); return L.filter((_, i) => i % step === 0);
  }).filter((L) => L.length >= 6);
}

// For every cell of a view, how far the part reaches toward and away from the viewer there.
export function depthRange(solid, view, S = 0.25) {
  const { u, v, w } = view, { pos, idx } = solid, P = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) { const p = [pos[i], pos[i + 1], pos[i + 2]], q = [dot(p, u), dot(p, v), dot(p, w)]; P.push(q); x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
  x0 -= 2 * S; y0 -= 2 * S; const nx = Math.ceil((x1 - x0) / S) + 3, ny = Math.ceil((y1 - y0) / S) + 3, hi = new Float32Array(nx * ny).fill(-Infinity), lo = new Float32Array(nx * ny).fill(Infinity);
  for (let t = 0; t < idx.length; t += 3) {
    const a = P[idx[t]], b = P[idx[t + 1]], c = P[idx[t + 2]], den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(den) < 1e-12) continue;
    const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - x0) / S)), i1 = Math.min(nx - 1, Math.ceil((Math.max(a[0], b[0], c[0]) - x0) / S));
    const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1], c[1]) - y0) / S)), j1 = Math.min(ny - 1, Math.ceil((Math.max(a[1], b[1], c[1]) - y0) / S));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = x0 + (i + 0.5) * S, py = y0 + (j + 0.5) * S;
      const l1 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / den, l2 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      const z = l1 * a[2] + l2 * b[2] + l3 * c[2], k = j * nx + i; if (z > hi[k]) hi[k] = z; if (z < lo[k]) lo[k] = z;
    }
  }
  return { x0, y0, nx, ny, S, hi, lo };
}
