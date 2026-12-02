// A real tech drawing -> the per-part sheet that fit.mjs reads.
//   node tools/pdfsheet.mjs <raw.svg from pdftocairo -svg> <out-sheet.svg> [name] [words.txt from tools/ocr.swift]
// With the words, named details are read too: so far the nose pad profile.
// readpdf.mjs finds the views; this puts them in one frame of millimetres and names the parts.
//   x      0 on the centre line of the front
//   y      0 at the middle of the lens openings; the side view is lined up with the front view by height
//   depth  0 at the foremost point of the front seen from above; the side view is lined up with the top view
//          where the temple starts
// A front drawn square from above but leaning in the side view carries data-lean (degrees) and data-pivot (height, depth).
// The drawing shows the front, the lens and the temples. It does not show hinges, screws or core wires as outlines
// of their own: those parts are left out of the sheet and fit.mjs carries them along with the temple.
import { readFileSync, writeFileSync } from 'node:fs';
import { read } from './readpdf.mjs';
import { regions, solid } from './regions.mjs';
import { trace } from './outline.mjs';
import { extents } from '../hull.js';

const box = (L) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of L) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
const area = (L) => { let a = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const largest = (loops) => loops.reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a));
const W = (r) => r.box[2] - r.box[0], H = (r) => r.box[3] - r.box[1];
// outline of a set of regions, closed over the lines between them (as in readpdf.mjs)
function union(G, ids, grow = 3) {
  const set = new Set(ids), b = [Infinity, Infinity, -Infinity, -Infinity]; for (const r of G.list) if (set.has(r.id)) { b[0] = Math.min(b[0], r.box[0]); b[1] = Math.min(b[1], r.box[1]); b[2] = Math.max(b[2], r.box[2]); b[3] = Math.max(b[3], r.box[3]); }
  const S = G.S, pad = grow + 3, i0 = Math.round(b[0] / S) - pad, j0 = Math.round((b[1] - G.y0) / S) - pad, nx = Math.round((b[2] - b[0]) / S) + 2 * pad, ny = Math.round((b[3] - b[1]) / S) + 2 * pad; let m = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const I = i + i0, J = j + j0; if (I >= 0 && J >= 0 && I < G.nx && J < G.ny && set.has(G.label[J * G.nx + I])) m[j * nx + i] = 1; }
  const pass = (src, want) => { const o = new Uint8Array(src); for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; if (src[k] !== want && (src[k - 1] === want || src[k + 1] === want || src[k - nx] === want || src[k + nx] === want)) o[k] = want; } return o; };
  for (let q = 0; q < grow; q++) m = pass(m, 1); for (let q = 0; q < grow - 1; q++) m = pass(m, 0);
  return largest(trace(m, nx, ny, i0 * S, j0 * S + G.y0, S));
}

// The side view. A temple seen from the side is the one long, low area on the sheet that is not a temple seen from
// above; the front seen from the side is the stack of narrow areas at one end of it, about as tall as the front (a front that wraps back to the temple is the widest: about 20 mm).
// On a sheet with several pens the front's profile is often drawn with the second pen, so every pen but the lightest counts.
export function sideView(R, log = []) {
  const ink = R.lines.lines.filter((l) => !l.filled && l.color === 'black'), pens = [...new Set(ink.map((l) => l.width))].sort((a, b) => b - a);
  const G = regions(solid(pens.length > 2 ? ink.filter((l) => l.width > pens[pens.length - 1]) : ink), R.lines.width, R.lines.height);
  const tall = box(R.flat.outer), fh = tall[3] - tall[1], used = [R.flat, R.bent].filter(Boolean).map((f) => box(f.outer)).concat(R.top ? [box(R.top.front), ...R.top.temples.map(box)] : []);
  const free = (r) => !used.some((b) => r.cx > b[0] - 2 && r.cx < b[2] + 2 && r.cy > b[1] - 2 && r.cy < b[3] + 2);
  let arm = G.list.filter((r) => free(r) && W(r) > 100 && W(r) < 190 && H(r) > 8 && H(r) < 70 && r.area < 0.6 * W(r) * H(r)).sort((a, b) => b.area - a.area)[0], armIds = arm ? [arm.id] : [];
  if (!arm) {
    // A temple drawn with lines across it (the end of a core wire, a bend line) is several areas end to end: a run of long, low areas
    // that touch, together as long as a temple.
    const bits = G.list.filter((r) => free(r) && W(r) > 30 && W(r) < 190 && H(r) < 45 && r.area > 40 && r.area < 0.9 * W(r) * H(r)).sort((a, b) => a.box[0] - b.box[0]), runs = [];
    for (const r of bits) { const run = runs.find((q) => r.box[0] < q.box[2] + 3 && r.box[3] > q.box[1] - 3 && r.box[1] < q.box[3] + 3); if (run) { run.ids.push(r.id); run.box = [Math.min(run.box[0], r.box[0]), Math.min(run.box[1], r.box[1]), Math.max(run.box[2], r.box[2]), Math.max(run.box[3], r.box[3])]; } else runs.push({ ids: [r.id], box: r.box.slice() }); }
    const run = runs.filter((q) => q.ids.length > 1 && W(q) > 100 && W(q) < 190 && H(q) > 8 && H(q) < 70).sort((a, b) => W(b) - W(a))[0];
    // what is drawn inside those areas (the hinge, the core wire) is part of the temple's area, not a bite out of its outline
    if (run) { const parts = G.list.filter((r) => run.ids.includes(r.id)); for (const r of G.list) if (!run.ids.includes(r.id) && free(r) && W(r) < 30 && parts.some((q) => r.box[0] > q.box[0] - 0.3 && r.box[2] < q.box[2] + 0.3 && r.box[1] > q.box[1] - 0.3 && r.box[3] < q.box[3] + 0.3)) run.ids.push(r.id); }
    if (run) { arm = run; armIds = run.ids; log.push(`side view: the temple is drawn in several areas end to end (${run.ids.length} with what is drawn inside them), taken together`); }
  }
  if (!arm) { log.push('side view: not found'); return null; }
  const pieces = (x0, x1) => G.list.filter((r) => !armIds.includes(r.id) && free(r) && r.area > 8 && W(r) < 32 && H(r) < fh + 6 && r.box[0] > x0 && r.box[2] < x1 && r.box[3] > arm.box[1] - 4 && r.box[1] < arm.box[3] + 12);
  const lead = pieces(arm.box[0] - 32, arm.box[0] + 2), trail = pieces(arm.box[2] - 2, arm.box[2] + 32), flip = trail.length > lead.length, front = flip ? trail : lead;   // which end the front is on
  if (!front.length) { log.push('side view: temple found, front profile not found'); return null; }
  let temple = union(G, armIds, armIds.length > 1 ? 4 : 2), face = union(G, front.map((r) => r.id));
  if (flip) { const m = (L) => L.map(([x, y]) => [-x, y]).reverse(); temple = m(temple); face = m(face); }
  const bt = box(temple), bf = box(face);
  log.push(`side view: temple ${(bt[2] - bt[0]).toFixed(1)} long, drops ${(bt[3] - bt[1]).toFixed(1)}; front ${(bf[2] - bf[0]).toFixed(1)} deep, ${(bf[3] - bf[1]).toFixed(1)} tall, in ${front.length} piece${front.length > 1 ? 's' : ''}`);
  return { temple, face };
}

// Text on the sheet, as tools/ocr.swift prints it (fractions of the upright page) -> [{ text, box in page mm }].
export const readLabels = (txt, R) => txt.split('\n').filter((l) => l.trim()).map((l) => { const [a, b, c, d, ...w] = l.split(' '); return { text: w.join(' '), box: [+a * R.lines.width, -d * R.lines.height, +c * R.lines.width, -b * R.lines.height] }; });
// The "Nosepad Profile" detail: the front cut through a nose pad, seen from the side. A straight line is the face of the
// front; the curve beside it is the back of the pad. It is drawn level with the flat front view, so heights carry over.
// Returned as [depth behind the face, height on the page], bottom to top.
export function padProfile(R, labels, log = []) {
  const lab = labels.find((l) => /nose\s*pad\s*profile/i.test(l.text)); if (!lab) return null;
  const cx = (lab.box[0] + lab.box[2]) / 2, x0 = cx - 32, x1 = cx + 32, y0 = lab.box[3], y1 = lab.box[3] + 62, ink = R.lines.lines.filter((l) => !l.filled && l.pts.every((p) => p[0] > x0 && p[0] < x1 && p[1] > y0 && p[1] < y1));
  const face = ink.filter((l) => l.pts.length === 2 && Math.abs(l.pts[0][0] - l.pts[1][0]) < 0.05).sort((a, b) => Math.abs(b.pts[0][1] - b.pts[1][1]) - Math.abs(a.pts[0][1] - a.pts[1][1]))[0]; if (!face) return null;
  const fx = face.pts[0][0], lo = Math.min(face.pts[0][1], face.pts[1][1]), hi = Math.max(face.pts[0][1], face.pts[1][1]);
  // curves wholly on one side of the face; the wavy break lines cross it and drop out
  const near = (l) => l.pts.length >= 8 && l.pts.every((p) => Math.abs(p[0] - fx) < 14 && p[1] > lo - 3 && p[1] < hi + 3), right = ink.filter((l) => near(l) && l.pts.every((p) => p[0] > fx + 0.5)), left = ink.filter((l) => near(l) && l.pts.every((p) => p[0] < fx - 0.5));
  const pts = (right.length >= left.length ? right : left).flatMap((l) => l.pts).map((p) => [Math.abs(p[0] - fx), p[1]]).sort((a, b) => a[1] - b[1]);
  if (pts.length < 12) return null;
  const d = pts.map((p) => p[0]), sheet = Math.min(...d), peak = Math.max(...d), top = pts.filter((p) => p[0] > sheet + 0.15);
  log.push(`nose pad profile: sheet ${sheet.toFixed(1)} thick, pad ${peak.toFixed(1)} deep at its highest, ${(top[top.length - 1][1] - top[0][1]).toFixed(1)} long`);
  return pts;
}

// The hinge pins seen from above: two true circles that mirror each other across the centre line, close to where the
// temples start. A draughtsman draws the pin as a circle and nothing else on that part of the sheet is one.
export function hingePins(R, yJoin, log = []) {
  const found = [];
  for (const l of R.lines.lines) { if (l.filled || l.pts.length < 12) continue; const b = box(l.pts), w = b[2] - b[0], h = b[3] - b[1]; if (w < 1.2 || w > 3.6 || Math.abs(w - h) > 0.1) continue;
    const c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], r = l.pts.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1])), m = r.reduce((a, v) => a + v, 0) / r.length;
    if (Math.max(...r.map((v) => Math.abs(v - m))) < 0.04 && Math.abs(c[1] - yJoin) < 14) found.push({ c, d: 2 * m, pts: l.pts }); }
  let best = null;
  for (const a of found) for (const b of found) if (a.c[0] < b.c[0] - 60 && Math.abs(a.c[0] + b.c[0] - 2 * R.flat.cx) < 0.7 && Math.abs(a.c[1] - b.c[1]) < 0.3 && Math.abs(a.d - b.d) < 0.1 && (!best || Math.abs(a.c[1] - yJoin) < Math.abs(best[0].c[1] - yJoin))) best = [a, b];
  if (best) log.push(`hinge pins from above: ${best[0].d.toFixed(1)} across, ${(best[1].c[0] - best[0].c[0]).toFixed(1)} apart`);
  return best;
}

// The lens is drawn once. Turned the way that matches the right-hand opening best, and put there.
function seatLens(lens, hole) {
  const c = (L) => { const b = box(L); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }, cl = c(lens), ch = c(hole);
  const miss = (L) => { let s = 0; for (let i = 0; i < hole.length; i += 6) { let d = Infinity; for (let j = 0; j < L.length; j += 3) d = Math.min(d, Math.hypot(hole[i][0] - ch[0] - L[j][0], hole[i][1] - ch[1] - L[j][1])); s += d; } return s; };
  const a = lens.map(([x, y]) => [x - cl[0], y - cl[1]]), b = a.map(([x, y]) => [-x, y]).reverse(), pick = miss(a) <= miss(b) ? a : b;
  return pick.map(([x, y]) => [x + ch[0], y + ch[1]]);
}

export function toParts(R, log = [], labels = []) {
  if (!R.flat || !R.top) throw new Error('the drawing needs a front view and a top view');
  // A drawing usually has two front views: the front as cut flat, and the front after it is bent. The top view shows the bent front, so the bent front view is the one
  // that agrees with it (same width; the flat one is wider by the wrap). The front is built from the bent view and the top view; FLATFRONT=1 takes the flat one.
  const FV = R.bent && !process.env.FLATFRONT ? R.bent : R.flat;
  log.push(`front outline taken from the ${FV === R.bent ? 'bent' : 'flat'} front view (${(box(FV.outer)[2] - box(FV.outer)[0]).toFixed(1)} mm wide; the top view shows the front ${(box(R.top.front)[2] - box(R.top.front)[0]).toFixed(1)} mm wide)`);
  const S = sideView(R, log); if (!S) throw new Error('no side view found');
  const cx = FV.cx, holes = FV.holes.slice().sort((a, b) => box(a)[0] - box(b)[0]), hb = box(holes[1]), y0 = (hb[1] + hb[3]) / 2;
  const F = (L) => L.map(([x, y]) => [x - cx, y - y0]);
  // top view: temples run back from the front
  const tf = box(R.top.front), tt = box(R.top.temples[0]), up = (tt[1] + tt[3]) / 2 > (tf[1] + tf[3]) / 2, cxTop = (tf[0] + tf[2]) / 2, T = (L) => L.map(([x, y]) => [x - cxTop, up ? y - tf[1] : tf[3] - y]);      // (the top view is centred on its own middle: the bent front view need not stand above it on the page)
  const join = up ? tt[1] - tf[1] : tf[3] - tt[3];                                            // depth where the temple starts
  // side view: the front is as high as in the front view
  const st = box(S.temple), sf = box(S.face), fo = box(FV.outer), dy = (sf[1] + sf[3]) / 2 - ((fo[1] + fo[3]) / 2 - y0);
  // The top view is drawn square to the front; the side view shows the front leaning (pantoscopic tilt) against level temples.
  // Both are kept as drawn. The sheet states the lean, read off the front edge of the side profile, and the point the front
  // turns about, at the depth where the temple starts. fit.mjs builds the bent face from
  // the top view and leans it; nothing is inferred back from a redrawn view.
  const eS = extents([S.face], 1), fit = []; for (let y = sf[1] + 0.15 * (sf[3] - sf[1]); y <= sf[1] + 0.85 * (sf[3] - sf[1]); y += 0.5) fit.push([y, eS.near(y)]);
  const my = fit.reduce((a, q) => a + q[0], 0) / fit.length, mx = fit.reduce((a, q) => a + q[1], 0) / fit.length, k = fit.reduce((a, q) => a + (q[0] - my) * (q[1] - mx), 0) / fit.reduce((a, q) => a + (q[0] - my) ** 2, 0);
  const lean = -Math.atan(k), c = Math.cos(lean), t = Math.tan(lean), flatTop = T(R.top.front);
  // Front and temple are drawn in one side view, so the profile of the front sits where it is drawn against the temple.
  // The height the front turns about is the one that puts the leaned top view's front line on that profile.
  // The two views are one frame seen twice, turned against each other by the lean about the joint of front and temple (the hinge).
  // So the front turns about the height where the temple meets it. Where that joint lies in depth is clear in the side view (the
  // temple's front end) but not from above, where the end piece runs on into the temple without a line across. It follows from the
  // rest: the depth that puts the leaned top view's front line on the side view's front edge.
  const butt = S.temple.filter((q) => q[0] < st[0] + 1), hinge = butt.reduce((a, q) => a + q[1], 0) / butt.length - dy, yh = hinge;
  // By default the side view decides nothing about the front (user's decision, 2026-11-18): the front and the temple meet where the top view ends the front's band,
  // and the side view is only laid against that depth to give the temple its shape. SIDEJOINT=1 puts the joint where the side view has it instead (the front then
  // gets the stretch between the two, read off the top view's temple outline, as an end piece).
  const Jside = c * (-(my - dy - yh) * t - (mx - st[0])), J = process.env.SIDEJOINT ? Jside : join, Sd = (L) => L.map(([x, y]) => [x - st[0] + J, y - dy]);
  log.push(`lean ${((lean * 180) / Math.PI).toFixed(1)}° read from the side view; the front turns about the height where the temple meets it (${hinge.toFixed(1)}); the joint is ${J.toFixed(1)} behind the foremost point (the band of the front ends at ${join.toFixed(1)} in the top view: an end piece ${(J - join).toFixed(1)} long runs back to the joint)`);
  const pad = padProfile(R, labels, log);
  const fh = R.flat.holes.slice().sort((a, b) => box(a)[0] - box(b)[0])[1], y0pad = (box(fh)[1] + box(fh)[3]) / 2;      // the pad's profile is drawn level with the flat front view, whichever front view the outline is taken from
  // hinge pin: where the top view draws it; its height is the middle of the temple's front end in the side view
  const pins = hingePins(R, up ? tt[1] : tt[3], log), ring = (cx_, cy_, r) => Array.from({ length: 24 }, (_, i) => [cx_ + r * Math.cos((i * Math.PI) / 12), cy_ + r * Math.sin((i * Math.PI) / 12)]);
  const pinTop = pins ? pins.map((q) => T(q.pts)) : null, pinDepth = pinTop ? (box(pinTop[0])[1] + box(pinTop[0])[3]) / 2 : 0;
  if (pins) log.push(`hinge pin: ${(pinDepth - join).toFixed(1)} behind the start of the temple, at height ${hinge.toFixed(1)}`);
  const flipX = (L) => L.map(([x, y]) => [-x, y]).reverse(), rightLens = R.lens ? seatLens(F(R.lens), F(holes[1])) : F(holes[1]);
  // The opening follows the lens it holds, a constant step inside the lens line. Where the drawn opening line leaves the lens line by more than that step,
  // the drawing shows something behind the front through the opening (the nose pad, seen past the rim), not the front face: the opening is put back at its usual step.
  const openings = holes.map(F);
  if (R.lens && !process.env.RAWHOLE) [flipX(rightLens), rightLens].forEach((lens, k) => { const near = (p) => { let best = p, bd = Infinity; for (let i = 0; i < lens.length; i++) { const m = lens[i], q = lens[(i + 1) % lens.length], dx = q[0] - m[0], dy = q[1] - m[1], t = Math.min(1, Math.max(0, ((p[0] - m[0]) * dx + (p[1] - m[1]) * dy) / (dx * dx + dy * dy || 1))), x = m[0] + t * dx, y = m[1] + t * dy, d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = [x, y]; } } return [best, bd]; };
    const N = openings[k].map(near), step = N.map((q) => q[1]).sort((a, b) => a - b)[N.length >> 1], cap = step + 0.15; let moved = 0, most = 0;
    openings[k] = openings[k].map((p, i) => { const [n, d] = N[i]; if (d <= cap) return p; moved++; most = Math.max(most, d - cap); return [n[0] + ((p[0] - n[0]) * cap) / d, n[1] + ((p[1] - n[1]) * cap) / d]; });
    if (moved && k) log.push(`lens opening: the drawn line leaves the lens line (usual step ${step.toFixed(2)} mm) by up to ${most.toFixed(2)} mm more over ${moved} points (the nose pad seen through the opening); the opening is put back at its usual step there`); });
  // from above, what lies ahead of the joint belongs to the front (its end piece), the rest is temple
  const clip = (L, keep) => { const o = []; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length], a = keep(p[1]), b2 = keep(q[1]); if (a) o.push(p); if (a !== b2) { const u = (J - p[1]) / (q[1] - p[1]); o.push([p[0] + u * (q[0] - p[0]), J]); } } return o; };
  const whole = R.top.temples.map(T).sort((a, b) => box(a)[0] - box(b)[0]), temples = J > join + 0.3 ? whole.map((L) => clip(L, (d) => d >= J)) : whole, lugs = J > join + 0.3 ? whole.map((L) => clip(L, (d) => d <= J)).filter((L) => L.length > 2) : [];
  log.push(`frame: ${(fo[2] - fo[0]).toFixed(1)} wide, ${(fo[3] - fo[1]).toFixed(1)} tall, ${(tf[3] - tf[1]).toFixed(1)} deep from above, ${(sf[2] - sf[0]).toFixed(1)} deep from the side; temple starts ${J.toFixed(1)} behind the foremost point`);
  return [
    { name: 'face_front', material: 'acetate', build: 'plate', front: [F(FV.outer), ...openings, ...(FV.windows || []).map(F)], top: [flatTop, ...lugs], side: [Sd(S.face)], lean: (lean * 180) / Math.PI, pivot: [yh, J], ...(pad ? { padprofile: [pad.map(([d, y]) => [d, y - y0pad])] } : {}) },
    { name: 'lenses', material: 'lens', build: 'shell', front: [flipX(rightLens), rightLens] },
    { name: 'left_temple', material: 'acetate', build: 'solid', top: [temples[1]], side: [Sd(S.temple)] },
    { name: 'right_temple', material: 'acetate', build: 'solid', top: [temples[0]], side: [Sd(S.temple)] },
    ...(pins ? [{ name: 'hinge_pin', material: 'metal', build: 'solid', top: pinTop, side: [ring(pinDepth, hinge, pins[0].d / 2)] }] : []),
  ];
}

// The sheet: all front views drawn over each other, then the top views, then the side views. fit.mjs reads the
// coordinates inside each group and ignores where the group sits on the page.
export function sheet(parts, name) {
  const f = (n) => (Math.round(n * 100) / 100).toString(), d = (loops) => loops.map((l) => `M${l.map(([x, y]) => `${f(x)} ${f(-y)}`).join('L')}Z`).join('');
  const all = (v) => parts.flatMap((p) => p[v] || []).flat(), bx = Object.fromEntries(['front', 'top', 'side'].map((v) => [v, box(all(v))])), M = 14;
  const wide = Math.max(bx.front[2] - bx.front[0], bx.top[2] - bx.top[0], bx.side[2] - bx.side[0]) + 2 * M; let y = 34; const out = [];
  for (const v of ['front', 'top', 'side']) {
    const b = bx[v]; out.push(`<text class="h" x="${M}" y="${f(y - 3)}">${v.toUpperCase()} VIEW</text>`);
    for (const p of parts) if (p[v]) out.push(`<g data-part="${p.name}" data-material="${p.material}" data-build="${p.build}" data-view="${v}"${p.lean != null ? ` data-lean="${f(p.lean)}" data-pivot="${f(p.pivot[0])},${f(p.pivot[1])}"` : ''} transform="translate(${f(M - b[0])} ${f(y + b[3])})"><path class="ln ${p.name}" fill-rule="evenodd" d="${d(p[v])}"/></g>`);
    y += b[3] - b[1] + 16;
  }
  // details: drawn beside the side view; fit.mjs reads the coordinates only
  for (const p of parts) if (p.padprofile) out.push(`<text class="h" x="${f(M + 190)}" y="${f(y - 60)}">NOSE PAD PROFILE</text><g data-part="${p.name}" data-view="padprofile" transform="translate(${f(M + 200)} ${f(y - 30)})"><path class="ln" d="M${p.padprofile[0].map(([x, yy]) => `${f(x)} ${f(-yy)}`).join('L')}"/></g>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(wide)} ${f(y)}" width="${f(wide)}mm" height="${f(y)}mm" data-standard="acad-2" data-source="pdf">
<style>.ln{fill:none;stroke:#111;stroke-width:.24;stroke-linejoin:round} .lenses{stroke:#1a7f37} .left_temple,.right_temple{stroke:#0b62c4} .h{font:700 3.4px Helvetica,Arial,sans-serif;fill:#111} .big{font:700 7px Helvetica,Arial,sans-serif;fill:#111}</style>
<rect x="0" y="0" width="${f(wide)}" height="${f(y)}" fill="#fff"/>
<text class="big" x="${M}" y="18">${name} · read from the drawing PDF</text>
${out.join('\n')}
</svg>
`;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const [, , raw, out, name = 'FRAME', words] = process.argv, R = read(readFileSync(raw, 'utf8')), log = R.log.slice(), parts = toParts(R, log, words ? readLabels(readFileSync(words, 'utf8'), R) : []);
  log.forEach((l) => console.log(l)); writeFileSync(out, sheet(parts, name));
  for (const p of parts) console.log(p.name.padEnd(14), ['front', 'top', 'side'].map((v) => (p[v] ? `${v} ${box(p[v].flat()).map((n) => n.toFixed(1)).join(' ')}` : `${v} —`)).join(' | '));
}
