// Every line of a vector tech drawing, in millimetres.
//   pdftocairo -svg drawing.pdf raw.svg   then   lines(readFileSync('raw.svg', 'utf8'))
// Each stroke becomes a polyline (curves flattened) with its pen width; filled shapes (lettering, arrowheads, hatching) are
// kept apart. The page is turned upright if the sheet was drawn sideways. x runs right, y runs up, 1 unit = 1 mm at 1:1.
const PT = 25.4 / 72;
function flatten(d) {
  const t = d.match(/[MLCZHV]|-?[\d.]+(?:e-?\d+)?/gi), subs = []; let cur = null, i = 0, cmd = '', p = [0, 0];
  const num = () => parseFloat(t[i++]);
  while (i < t.length) {
    if (/[MLCZHV]/i.test(t[i])) cmd = t[i++];
    if (cmd === 'M') { p = [num(), num()]; cur = { pts: [p], closed: false }; subs.push(cur); cmd = 'L'; }
    else if (cmd === 'L') { p = [num(), num()]; cur.pts.push(p); }
    else if (cmd === 'H') { p = [num(), p[1]]; cur.pts.push(p); }
    else if (cmd === 'V') { p = [p[0], num()]; cur.pts.push(p); }
    else if (cmd === 'C') { const a = p, b = [num(), num()], c = [num(), num()], e = [num(), num()], n = Math.max(4, Math.min(24, Math.ceil((Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1]) + Math.hypot(e[0] - c[0], e[1] - c[1])) / 1.2)));
      for (let k = 1; k <= n; k++) { const u = k / n, v = 1 - u; cur.pts.push([v * v * v * a[0] + 3 * v * v * u * b[0] + 3 * v * u * u * c[0] + u * u * u * e[0], v * v * v * a[1] + 3 * v * v * u * b[1] + 3 * v * u * u * c[1] + u * u * u * e[1]]); } p = e; }
    else if (cmd === 'Z' || cmd === 'z') { if (cur) cur.closed = true; }
    else i++;
  }
  return subs;
}
export function lines(svg, turn) {
  const [, , , W, H] = svg.match(/viewBox="([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"/).map(Number), body = svg.slice(Math.max(0, svg.indexOf('</defs>'))), out = [];
  for (const m of body.matchAll(/<path ([^>]*?)\/>/g)) {
    const a = Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((q) => [q[1], q[2]])); if (!a.d) continue;
    const M = a.transform ? a.transform.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number) : [1, 0, 0, 1, 0, 0], filled = a.fill && a.fill !== 'none';
    const rgb = (a.stroke || a.fill || '').match(/[\d.]+/g) || [0, 0, 0], lo = Math.min(...rgb.map(Number)), hi = Math.max(...rgb.map(Number)), color = hi < 35 && hi - lo < 12 ? 'black' : 'colour';   // black or a dark grey draws the object; coloured lines are construction
    for (const s of flatten(a.d)) out.push({ pts: s.pts.map(([x, y]) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]]), closed: s.closed, filled, width: filled ? 0 : +a['stroke-width'], color });
  }
  const turned = turn ?? W < H;                                                  // a portrait page normally holds a landscape drawing turned on its side
  for (const l of out) l.pts = l.pts.map(([x, y]) => (turned ? [(H - y) * PT, -x * PT] : [x * PT, -y * PT]));
  return { lines: out, width: (turned ? H : W) * PT, height: (turned ? W : H) * PT, turned };
}
export const bounds = (pts) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
