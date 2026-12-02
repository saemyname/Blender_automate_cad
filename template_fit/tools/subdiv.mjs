// What Blender's modifiers make of a cage, worked out here so that a frame can be shown and checked without Blender.
//   finish(part)  ->  { pos: [x, y, z, ...], idx: [triangles], quads: [[a, b, c, d], ...], front: [true for a face of the front face] }
// Mirror (across x = 0, joined on the plane), then Subdivision (Catmull-Clark with creased edges and vertices, as OpenSubdiv has them:
// Blender's crease w is sharpness 10 w^2, one less at each level). Solidify is left out (a lens is shown as its one surface).
const key = (a, b) => (a < b ? a * 1e7 + b : b * 1e7 + a);

export function mirror(part, merge = 0.01) {
  const V = part.verts.map((v) => (Math.abs(v[0]) <= merge ? [0, v[1], v[2]] : v.slice())), twin = V.map((v, i) => (v[0] === 0 ? i : -1)), n = V.length;
  for (let i = 0; i < n; i++) if (twin[i] < 0) { twin[i] = V.length; V.push([-V[i][0], V[i][1], V[i][2]]); }
  const F = part.faces.map((f) => f.slice()), front = part.faces.map((_, i) => i < (part.front || 0));
  part.faces.forEach((f, i) => { F.push(f.map((j) => twin[j]).reverse()); front.push(front[i]); });
  const creases = (part.creases || []).flatMap(([a, b, w]) => (twin[a] === a && twin[b] === b ? [[a, b, w]] : [[a, b, w], [twin[a], twin[b], w]]));
  const sharp = (part.sharp || []).flatMap(([i, w]) => (twin[i] === i ? [[i, w]] : [[i, w], [twin[i], w]]));
  return { verts: V, faces: F, creases, sharp, front };
}

function level(M) {
  const { verts: V, faces: F } = M, nV = V.length, E = new Map(), es = [];                            // edges: key -> index; es[i] = { a, b, faces, s }
  const edge = (a, b) => { const k = key(a, b); let i = E.get(k); if (i == null) { i = es.length; E.set(k, i); es.push({ a, b, f: [], s: 0 }); } return i; };
  const fe = F.map((f, fi) => f.map((a, n) => { const i = edge(a, f[(n + 1) % f.length]); es[i].f.push(fi); return i; }));
  for (const [k, s] of M.es) { const i = E.get(k); if (i != null) es[i].s = s; }
  for (const e of es) if (e.f.length !== 2) e.s = Infinity;                                           // an open edge stays where it is
  const add = (p, q, w = 1) => { p[0] += q[0] * w; p[1] += q[1] * w; p[2] += q[2] * w; }, mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
  const fp = F.map((f) => { const c = [0, 0, 0]; for (const i of f) add(c, V[i], 1 / f.length); return c; });
  const ep = es.map((e) => { const m = mix(V[e.a], V[e.b], 0.5); if (e.s >= 1) return m; const c = [0, 0, 0]; add(c, V[e.a], 0.25); add(c, V[e.b], 0.25); for (const f of e.f) add(c, fp[f], 0.25); return e.s > 0 ? mix(c, m, e.s) : c; });
  const ve = V.map(() => []), vf = V.map(() => []); es.forEach((e, i) => { ve[e.a].push(i); ve[e.b].push(i); }); F.forEach((f, fi) => f.forEach((i) => vf[i].push(fi)));
  const vp = V.map((v, i) => { if (!ve[i].length) return v.slice(); const n = ve[i].length, hard = ve[i].filter((e) => es[e].s > 0), vs = M.vs.get(i) || 0;
    const smooth = () => { const q = [0, 0, 0], r = [0, 0, 0]; for (const f of vf[i]) add(q, fp[f], 1 / vf[i].length); for (const e of ve[i]) add(r, mix(V[es[e].a], V[es[e].b], 0.5), 1 / n); const o = [0, 0, 0]; add(o, q, 1 / n); add(o, r, 2 / n); add(o, v, (n - 3) / n); return o; };
    const creased = () => { const o = [0, 0, 0]; add(o, v, 0.75); for (const e of hard) add(o, V[es[e].a === i ? es[e].b : es[e].a], 0.125); return o; };
    if (vs >= 1 || hard.length > 2) return v.slice();
    if (hard.length === 2) { const s = Math.min(1, (es[hard[0]].s + es[hard[1]].s) / 2), c = creased(); return vs > 0 ? mix(c, v, vs) : s < 1 ? mix(smooth(), c, s) : c; }
    return vs > 0 ? mix(smooth(), v, vs) : smooth(); });
  const nv = [...vp, ...fp, ...ep], fo = nV, eo = nV + F.length, nf = [], front = [], nes = new Map(), nvs = new Map();
  F.forEach((f, fi) => f.forEach((a, n) => { const e1 = fe[fi][n], e0 = fe[fi][(n + f.length - 1) % f.length]; nf.push([a, eo + e1, fo + fi, eo + e0]); front.push(M.front[fi]); }));
  es.forEach((e, i) => { if (e.s > 0 && e.f.length === 2) { const s = e.s - 1; if (s > 0) { nes.set(key(e.a, eo + i), s); nes.set(key(e.b, eo + i), s); } } });
  for (const [i, s] of M.vs) if (s - 1 > 0) nvs.set(i, s - 1);
  return { verts: nv, faces: nf, es: nes, vs: nvs, front };
}

// Blender puts each vertex of the last level on the limit surface ("Use Limit Surface"): where endless subdivision would take it.
function limit(M) {
  const { verts: V, faces: F } = M, cnt = new Map(), nb = V.map(() => new Set()), dg = V.map(() => []);
  for (const f of F) f.forEach((a, n) => { const b = f[(n + 1) % f.length], k = key(a, b); cnt.set(k, (cnt.get(k) || 0) + 1); nb[a].add(b); nb[b].add(a); if (f.length === 4) dg[a].push(f[(n + 2) % 4]); });
  const hardE = (a, b) => cnt.get(key(a, b)) !== 2 || (M.es.get(key(a, b)) || 0) >= 1;
  return V.map((v, i) => { const N = [...nb[i]], n = N.length, hard = N.filter((j) => hardE(i, j)); if (!n || (M.vs.get(i) || 0) >= 1 || hard.length > 2) return v.slice();
    if (hard.length === 2) return [0, 1, 2].map((c) => (4 * v[c] + V[hard[0]][c] + V[hard[1]][c]) / 6);
    return [0, 1, 2].map((c) => (n * n * v[c] + 4 * N.reduce((t, j) => t + V[j][c], 0) + dg[i].reduce((t, j) => t + V[j][c], 0)) / (n * (n + 5))); });
}

export function finish(part) {
  let M = part.mirror ? mirror(part) : { verts: part.verts.map((v) => v.slice()), faces: part.faces.map((f) => f.slice()), creases: part.creases || [], sharp: part.sharp || [], front: part.faces.map((_, i) => i < (part.front || 0)) };
  M = { verts: M.verts, faces: M.faces, front: M.front, es: new Map(M.creases.map(([a, b, w]) => [key(a, b), 10 * w * w])), vs: new Map(M.sharp.map(([i, w]) => [i, 10 * w * w])) };
  for (let n = 0; n < (part.subsurf || 0); n++) M = level(M);
  if (part.subsurf) M.verts = limit(M);
  // faces look outwards (Blender recalculates normals on import; here the cage's own winding is used, and it follows the direction the outline was drawn in)
  let vol = 0; for (const f of M.faces) for (let k = 1; k + 1 < f.length; k++) { const a = M.verts[f[0]], b = M.verts[f[k]], c = M.verts[f[k + 1]]; vol += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
  if (vol < 0) M.faces = M.faces.map((f) => [f[0], ...f.slice(1).reverse()]);
  const idx = []; for (const f of M.faces) for (let k = 1; k + 1 < f.length; k++) idx.push(f[0], f[k], f[k + 1]);
  return { pos: M.verts.flat(), idx, faces: M.faces, front: M.front };
}
