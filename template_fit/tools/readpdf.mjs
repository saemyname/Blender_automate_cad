// Finds the views of a frame on a real tech drawing, by shape alone.
//   node tools/readpdf.mjs <raw.svg from pdftocairo -svg> <out.json>
// No text is read and no position on the sheet is assumed. The thick pen draws the object; the areas it closes off are
// compared with what a frame must look like: two lens openings that mirror each other mark a front view, the wider of the
// two fronts is the one drawn flat (before bending), the band lined up with it is the front seen from above, the two long
// bars growing out of that band are the temples, and the one lens-sized area without a twin is the lens shape.
import { readFileSync, writeFileSync } from 'node:fs';
import { lines } from './pdflines.mjs';
import { regions, solid, neighbours } from './regions.mjs';
import { trace } from './outline.mjs';

const W = (r) => r.box[2] - r.box[0], H = (r) => r.box[3] - r.box[1];
// outline of a set of regions, bridged over the lines that separate them
function union(G, ids, grow = 3) {
  const set = new Set(ids), b = [Infinity, Infinity, -Infinity, -Infinity]; for (const r of G.list) if (set.has(r.id)) { b[0] = Math.min(b[0], r.box[0]); b[1] = Math.min(b[1], r.box[1]); b[2] = Math.max(b[2], r.box[2]); b[3] = Math.max(b[3], r.box[3]); }
  const S = G.S, pad = grow + 3, i0 = Math.round(b[0] / S) - pad, j0 = Math.round((b[1] - G.y0) / S) - pad, nx = Math.round((b[2] - b[0]) / S) + 2 * pad, ny = Math.round((b[3] - b[1]) / S) + 2 * pad; let m = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const I = i + i0, J = j + j0; if (I >= 0 && J >= 0 && I < G.nx && J < G.ny && set.has(G.label[J * G.nx + I])) m[j * nx + i] = 1; }
  const pass = (src, want) => { const o = new Uint8Array(src); for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; if (src[k] !== want && (src[k - 1] === want || src[k + 1] === want || src[k - nx] === want || src[k + nx] === want)) o[k] = want; } return o; };
  for (let q = 0; q < grow; q++) m = pass(m, 1); for (let q = 0; q < grow - 1; q++) m = pass(m, 0);        // close the seams; one cell is kept: the outline runs down the middle of the pen stroke
  return trace(m, nx, ny, i0 * S, j0 * S + G.y0, S);
}
const area = (L) => { let a = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const largest = (loops) => loops.reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a));
const span = (L) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of L) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };

export function read(svg, turn, opts = {}) {
  const L = lines(svg, turn), ink = L.lines.filter((l) => !l.filled && l.color === 'black'), log = [];
  // What draws the object? Where the sheet uses several pens, the heaviest one. Where it uses one pen for everything,
  // every continuous line: dashes and hatching drop out because they are short and touch nothing.
  const byPen = new Map(); for (const l of ink) { let d = 0; for (let k = 1; k < l.pts.length; k++) d += Math.hypot(l.pts[k][0] - l.pts[k - 1][0], l.pts[k][1] - l.pts[k - 1][1]); byPen.set(l.width, (byPen.get(l.width) || 0) + d); }
  const pens = [...byPen].filter(([, d]) => d > 500).map(([w]) => w).sort((p, q) => q - p), onePen = pens.length < 2 || opts.onePen;
  const G = regions(onePen ? solid(ink) : ink.filter((l) => l.width === pens[0]), L.width, L.height), adj = neighbours(G);
  log.push(onePen ? 'one pen for everything: object lines told apart by being continuous' : `pens ${pens.join(', ')}: object lines are the ${pens[0]} pen`);
  const parts = G.list.filter((r) => r.area > 3 && r.area < 4000 && W(r) < 0.8 * L.width && H(r) < 0.8 * L.height && r.area < 0.97 * W(r) * H(r));   // not the sheet, not boxes or table cells
  const ok = new Set(parts.map((r) => r.id)), byId = new Map(G.list.map((r) => [r.id, r]));
  // 1. front views: two areas of lens size that mirror each other
  const lensy = parts.filter((r) => r.area > 500 && W(r) > 35 && W(r) < 70 && H(r) > 20 && H(r) < 60 && r.area > 0.5 * W(r) * H(r)), fronts = [], used = new Set();   // an opening is a full area; a rim drawn as a ring is not
  for (const a of lensy) for (const b of lensy) { if (a.id >= b.id || used.has(a.id) || used.has(b.id)) continue; const dx = Math.abs(a.cx - b.cx);
    if (Math.abs(a.area - b.area) < 0.03 * a.area && Math.abs(a.cy - b.cy) < 0.6 && Math.abs(W(a) - W(b)) < 0.6 && dx > W(a) + 5 && dx < W(a) + 40) { used.add(a.id); used.add(b.id); fronts.push({ openings: a.cx < b.cx ? [a, b] : [b, a], cx: (a.cx + b.cx) / 2, cy: (a.cy + b.cy) / 2 }); } }
  // A frame is symmetric and the clutter around it is not: a piece belongs to a view only if it sits on the view's centre line or has a twin across it.
  const twin = (r, cx, among) => Math.abs(r.cx - cx) < 1 || among.some((q) => q.id !== r.id && Math.abs(q.cx + r.cx - 2 * cx) < 0.7 && Math.abs(q.cy - r.cy) < 0.7 && Math.abs(q.area - r.area) < 0.08 * r.area + 1);
  for (const f of fronts) {
    const [a, b] = f.openings, x0 = a.box[0] - 22, x1 = b.box[2] + 22, y0 = a.box[1] - 14, y1 = a.box[3] + 14;
    // The rim is whatever lies across one line from an opening. Beyond the rim, only small pieces inside the rim's own reach
    // belong (an end piece drawn as its own block, a rivet): areas boxed in by dimension lines sit further out.
    const rim = new Set(); for (const o of f.openings) for (const n of adj.get(o.id) || []) if (ok.has(n) && n !== a.id && n !== b.id) rim.add(n);
    const rb = [Infinity, Infinity, -Infinity, -Infinity]; for (const id of rim) { const r = byId.get(id); rb[0] = Math.min(rb[0], r.box[0]); rb[1] = Math.min(rb[1], r.box[1]); rb[2] = Math.max(rb[2], r.box[2]); rb[3] = Math.max(rb[3], r.box[3]); }
    // Reached from the rim, also through the sliver between two lines drawn close together (a bridge set off by a pair of lines).
    const extra = new Set(), todo = [...rim]; while (todo.length) for (const n of adj.get(todo.pop()) || []) { const r = byId.get(n); if (!r || rim.has(n) || extra.has(n) || n === a.id || n === b.id) continue; const sliver = r.area <= 3; if (!sliver && !ok.has(n)) continue;
      if (r.area < 400 && twin(r, f.cx, sliver ? G.list : parts) && r.box[0] > rb[0] - 9 && r.box[2] < rb[2] + 9 && r.box[1] > rb[1] - 1 && r.box[3] < rb[3] + 1) { extra.add(n); todo.push(n); } }
    f.members = [a, b, ...[...rim, ...extra].map((id) => byId.get(id))]; f.outer = largest(union(G, f.members.map((r) => r.id))); f.width = span(f.outer)[2] - span(f.outer)[0];
    f.holes = f.openings.map((r) => largest(union(G, [r.id], 2)));
    // A window through the front besides the lens openings (the gap of a double bridge): an area on the centre line that the
    // front closes in on every side. A bridge piece set off by lines is open to the page above and below, so it is not one.
    const mem = new Set(f.members.map((r) => r.id)), win = f.members.filter((r) => r !== a && r !== b && !rim.has(r.id) && r.area > 15 && Math.abs(r.cx - f.cx) < 1 && [...(adj.get(r.id) || [])].every((n) => mem.has(n) || (byId.get(n) && byId.get(n).area <= 3)));
    f.windows = win.map((r) => largest(union(G, [r.id], 2)));
  }
  // 2. the temples seen from above: two long bars that mirror each other. Views are lined up on a drawing, so the front
  //    that shares their centre line is the one the top view was projected from: the flat one.
  // A dimension line may cross a temple and cut its area in two: slender areas stacked end to end count as one bar.
  const taken = new Set(fronts.flatMap((f) => f.members.map((r) => r.id))), slim = parts.filter((r) => !taken.has(r.id) && W(r) < 30 && H(r) > 20 && r.area > 0.08 * W(r) * H(r)), of = new Map(slim.map((r) => [r.id, r.id])), root = (i) => (of.get(i) === i ? i : root(of.get(i)));
  for (const a of slim) for (const n of adj.get(a.id) || []) { const b = byId.get(n); if (!b || !of.has(n) || a.id >= n) continue; const stacked = Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]) > 0.5 * Math.min(W(a), W(b)) && (Math.abs(a.box[3] - b.box[1]) < 1.5 || Math.abs(b.box[3] - a.box[1]) < 1.5); if (stacked) of.set(root(a.id), root(n)); }
  const groups = new Map(); for (const r of slim) { const k = root(r.id), g = groups.get(k) || groups.set(k, { ids: [], area: 0, sx: 0, sy: 0, box: [Infinity, Infinity, -Infinity, -Infinity] }).get(k); g.ids.push(r.id); g.area += r.area; g.sx += r.cx * r.area; g.sy += r.cy * r.area; g.box = [Math.min(g.box[0], r.box[0]), Math.min(g.box[1], r.box[1]), Math.max(g.box[2], r.box[2]), Math.max(g.box[3], r.box[3])]; }
  const bars = [...groups.values()].map((g) => ({ ...g, cx: g.sx / g.area, cy: g.sy / g.area })).filter((g) => H(g) > 90 && W(g) < 30), barIds = new Set(bars.flatMap((g) => g.ids)); let pair = [];
  for (const p of bars) for (const q of bars) if (p.cx < q.cx - 60 && Math.abs(p.cy - q.cy) < 2.5 && Math.abs(p.area - q.area) < 0.1 * p.area && Math.abs(p.box[1] - q.box[1]) < 1.5 && Math.abs(p.box[3] - q.box[3]) < 1.5 && (!pair.length || p.area > pair[0].area)) pair = [p, q];
  const axis = pair.length ? (pair[0].cx + pair[1].cx) / 2 : null;
  fronts.sort((p, q) => (axis !== null ? Math.abs(p.cx - axis) - Math.abs(q.cx - axis) : q.width - p.width)); const flat = fronts[0], bent = fronts[1];
  if (flat && flat.windows.length) log.push(`window through the bridge: ${flat.windows.map((L) => { const q = span(L); return `${(q[2] - q[0]).toFixed(1)} x ${(q[3] - q[1]).toFixed(1)}`; }).join(', ')}`);
  log.push(`front views found: ${fronts.length}` + fronts.map((f, i) => `  [${i ? 'after bend' : 'flat'}] width ${f.width.toFixed(1)} opening ${W(f.openings[0]).toFixed(1)} x ${H(f.openings[0]).toFixed(1)} apart ${(f.openings[1].box[0] - f.openings[0].box[2]).toFixed(1)}`).join(''));
  if (axis !== null) log.push(`temples from above: ${H(pair[0]).toFixed(1)} long, ${(pair[1].cx - pair[0].cx).toFixed(1)} apart, centre line ${Math.abs(axis - flat.cx).toFixed(2)} mm off the flat front's`);
  // 3. lens shape: a lens-sized area with no twin
  const single = lensy.filter((r) => !used.has(r.id)).sort((p, q) => q.area - p.area)[0], lens = single ? largest(union(G, [single.id], 2)) : null;
  if (single) log.push(`lens shape: ${W(single).toFixed(1)} x ${H(single).toFixed(1)}`);
  // 4. the front seen from above: starting on the centre line between the temples' front ends, every symmetric piece reached without leaving the band
  let top = null;
  if (flat && pair.length) {
    const fs = span(flat.outer), band = (r) => Math.abs(r.cx - flat.cx) < flat.width / 2 + 6 && !taken.has(r.id) && H(r) < 32 && !barIds.has(r.id) && (r.cy < fs[1] || r.cy > fs[3]);
    const near = (r) => band(r) && twin(r, flat.cx, parts);
    // The band is one area across the centre line. On a sheet where one end piece is closed off by a line and the other is not,
    // its centre is off the centre line, so it counts as long as it reaches well to both sides.
    const seed = parts.filter((r) => band(r) && W(r) > 8 && (Math.abs(r.cx - flat.cx) < 1 || (r.box[0] < flat.cx - flat.width / 4 && r.box[2] > flat.cx + flat.width / 4))).sort((p, q) => q.area - p.area)[0];
    // A piece without a twin still belongs if its twin is already part of the band: the spot mirrored across the centre line lies
    // inside the band (an end piece closed off by a line on one side only).
    const at = (x, y) => G.label[Math.round((y - G.y0) / G.S) * G.nx + Math.round(x / G.S)];
    const tucked = (r, got) => band(r) && r.area < 80 && r.box[1] > seed.box[1] - 1 && r.box[3] < seed.box[3] + 1 && r.box[0] > fs[0] - 2 && r.box[2] < fs[2] + 2 && got.has(at(2 * flat.cx - r.cx, r.cy));
    // The front ends where the temples begin: a piece reaching back past that line is hinge, not front.
    const above = seed && pair[0].cy > seed.cy, front = (r) => (above ? r.box[3] < pair[0].box[1] + 1 : r.box[1] > pair[0].box[3] - 1);
    if (seed) { const got = new Set([seed.id]), todo = [seed.id]; while (todo.length) for (const n of adj.get(todo.pop()) || []) { const r = byId.get(n); if (r && ok.has(n) && !got.has(n) && front(r) && (near(r) || tucked(r, got)) && r.area > 6) { got.add(n); todo.push(n); } }
      const outline = largest(union(G, [...got])), sb = span(outline); top = { front: outline, temples: pair.map((r) => largest(union(G, r.ids, r.ids.length > 1 ? 3 : 2))), cx: flat.cx };
      log.push(`front from above: ${(sb[2] - sb[0]).toFixed(1)} wide, ${(sb[3] - sb[1]).toFixed(1)} deep, in ${got.size} piece${got.size > 1 ? 's' : ''}`); }
  }
  return { page: [L.width, L.height], flat, bent, lens, top, log, lines: L, grid: G };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const r = read(readFileSync(process.argv[2], 'utf8')); r.log.forEach((l) => console.log(l));
  const slim = (f) => f && { outer: f.outer, holes: f.holes, windows: f.windows, cx: f.cx, cy: f.cy, width: f.width };
  if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ page: r.page, flat: slim(r.flat), bent: slim(r.bent), lens: r.lens, top: r.top }));
}
