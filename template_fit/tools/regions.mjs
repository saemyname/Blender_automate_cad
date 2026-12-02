// The areas a drawing's lines close off. Lines are painted into a fine grid; every patch of unpainted cells that
// the lines surround is one region (a lens opening, the rim around it, a temple, a table cell ...).
// Nothing here knows what a region is: it only reports where each one is, how big, and what it touches.
export function regions(strokes, width, height, S = 0.1) {
  const nx = Math.ceil(width / S) + 2, ny = Math.ceil(height / S) + 2, wall = new Uint8Array(nx * ny), y0 = -height;
  const put = (i, j) => { if (i >= 0 && j >= 0 && i < nx && j < ny) wall[j * nx + i] = 1; };
  for (const l of strokes) for (let k = 0; k + 1 < l.pts.length + (l.closed ? 1 : 0); k++) {
    const a = l.pts[k], b = l.pts[(k + 1) % l.pts.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (S * 0.5)));
    for (let t = 0; t <= n; t++) { const i = Math.round((a[0] + ((b[0] - a[0]) * t) / n) / S), j = Math.round((a[1] + ((b[1] - a[1]) * t) / n - y0) / S); put(i, j); put(i + 1, j); put(i, j + 1); put(i + 1, j + 1); }   // two cells thick: hairline gaps between strokes stay shut
  }
  const label = new Int32Array(nx * ny).fill(-1), list = [], stack = new Int32Array(nx * ny);
  for (let s = 0; s < nx * ny; s++) {
    if (wall[s] || label[s] >= 0) continue;
    const id = list.length, r = { id, cells: 0, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, sx: 0, sy: 0 }; let top = 0; stack[top++] = s; label[s] = id;
    while (top) { const c = stack[--top], i = c % nx, j = (c - i) / nx; r.cells++; r.sx += i; r.sy += j; if (i < r.x0) r.x0 = i; if (i > r.x1) r.x1 = i; if (j < r.y0) r.y0 = j; if (j > r.y1) r.y1 = j;
      if (i > 0 && !wall[c - 1] && label[c - 1] < 0) { label[c - 1] = id; stack[top++] = c - 1; } if (i < nx - 1 && !wall[c + 1] && label[c + 1] < 0) { label[c + 1] = id; stack[top++] = c + 1; }
      if (j > 0 && !wall[c - nx] && label[c - nx] < 0) { label[c - nx] = id; stack[top++] = c - nx; } if (j < ny - 1 && !wall[c + nx] && label[c + nx] < 0) { label[c + nx] = id; stack[top++] = c + nx; } }
    list.push({ id, area: r.cells * S * S, box: [r.x0 * S, r.y0 * S + y0, (r.x1 + 1) * S, (r.y1 + 1) * S + y0], cx: (r.sx / r.cells) * S, cy: (r.sy / r.cells) * S + y0 });
  }
  return { list, label, wall, nx, ny, S, y0 };
}

// Strokes that touch end to end are one drawn line, however the file chopped it up. Returns the strokes of every
// line at least `min` mm long: what is left out is dashes, hatching and tick marks.
export function solid(strokes, min = 3.5, snap = 0.06) {
  const node = new Map(), key = (p) => `${Math.round(p[0] / snap)},${Math.round(p[1] / snap)}`, parent = strokes.map((_, i) => i), find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (p, i) => { const cx = Math.round(p[0] / snap), cy = Math.round(p[1] / snap); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const j = node.get(`${cx + a},${cy + b}`); if (j !== undefined) parent[find(i)] = find(j); } node.set(key(p), i); };
  strokes.forEach((l, i) => { if (l.closed) { for (const p of l.pts) join(p, i); } else { join(l.pts[0], i); join(l.pts[l.pts.length - 1], i); for (let k = 1; k < l.pts.length - 1; k++) join(l.pts[k], i); } });
  const len = new Map(); strokes.forEach((l, i) => { const r = find(i); let d = 0; for (let k = 1; k < l.pts.length; k++) d += Math.hypot(l.pts[k][0] - l.pts[k - 1][0], l.pts[k][1] - l.pts[k - 1][1]); len.set(r, (len.get(r) || 0) + d); });
  return strokes.filter((_, i) => len.get(find(i)) >= min);
}
// Which regions lie across a single line from which.
export function neighbours(G, reach = 3) {
  const { nx, ny, label, wall } = G, adj = new Map(), link = (a, b) => { if (a < 0 || b < 0 || a === b) return; (adj.get(a) || adj.set(a, new Set()).get(a)).add(b); (adj.get(b) || adj.set(b, new Set()).get(b)).add(a); };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (!wall[j * nx + i]) continue;
    for (const [di, dj] of [[1, 0], [0, 1]]) { let a = -1, b = -1; for (let k = 1; k <= reach && a < 0; k++) { const I = i - di * k, J = j - dj * k; if (I < 0 || J < 0) break; if (!wall[J * nx + I]) a = label[J * nx + I]; } for (let k = 1; k <= reach && b < 0; k++) { const I = i + di * k, J = j + dj * k; if (I >= nx || J >= ny) break; if (!wall[J * nx + I]) b = label[J * nx + I]; } link(a, b); } }
  return adj;
}
