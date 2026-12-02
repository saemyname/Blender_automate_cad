// Does the built frame have the shape the drawing shows? No reference asset is needed.
//   node tools/shapecheck.mjs <builtObjDir> <sheet.svg> [out.svg]
// Each built part is seen from the front, from above and from the side, and its outline is laid over the outline the
// drawing gives for that part and view. Reported per part and view: how far the two outlines are apart (mm), both ways.
// Each view may slide as a whole first (the build and the drawing need not share an origin); the slide is reported.
// A front that the sheet says leans (data-lean) is stood up again before it is seen from above, as the drawing does.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { readObj } from './objsheet.mjs';
import { readSheet } from './rebuild.mjs';
import { shapeCheck } from './check.mjs';

const [, , built, sheetFile, out] = process.argv, parts = readSheet(readFileSync(sheetFile, 'utf8'));
const cage = `${built}/../${built.split('/').pop().replace(/-final$/, '')}.json`, tilt = existsSync(cage) ? (JSON.parse(readFileSync(cage, 'utf8')).find((q) => q.tilt) || {}).tilt : null;
const { rows, drawn } = shapeCheck(parts, (n) => (existsSync(`${built}/${n}.obj`) ? readObj(`${built}/${n}.obj`) : null), tilt, process.env);
console.log('view   part            med    p90    max   (mm)   p90 as % of the part\'s size');
for (const r of rows) console.log(r.view.padEnd(6), r.name.padEnd(14), r.med.toFixed(2).padStart(5), r.p90.toFixed(2).padStart(6), r.max.toFixed(2).padStart(6), '        ', ((100 * r.p90) / r.size).toFixed(1).padStart(5) + '%', r === rows.find((q) => q.view === r.view) ? `   view slid ${r.slide[0].toFixed(1)}, ${r.slide[1].toFixed(1)}` : '');
const worst = rows.reduce((a, b) => (b.p90 > a.p90 ? b : a)), all = rows.map((r) => r.p90).sort((a, b) => a - b);
console.log(`shape: typical p90 ${all[all.length >> 1].toFixed(2)} mm; worst ${worst.name} seen from the ${worst.view === 'top' ? 'top' : worst.view}, p90 ${worst.p90.toFixed(2)} mm, max ${worst.max.toFixed(2)} mm`);

if (out) {                                                 // the picture: drawing in black, built frame in blue
  const pos = { front: [90, 50], top: [90, 262], side: [200, 320] }, f = (n) => n.toFixed(2);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 370 370" width="2000" height="2000"><rect width="370" height="370" fill="#fff"/><style>text{font:5px Helvetica,sans-serif}</style><text x="6" y="10" style="font-weight:700;font-size:7px">Shape check — drawing (black) vs built frame (blue)</text>`;
  for (const v of ['front', 'top', 'side']) { const [ox, oy] = pos[v]; s += `<text x="${v === 'side' ? 190 : 6}" y="${v === 'front' ? 18 : v === 'top' ? 100 : 290}">${v.toUpperCase()}</text>`;
    for (const d of drawn[v]) { s += `<path d="${d.want.map((l) => 'M' + l.map(([x, y]) => `${f(ox + x)} ${f(oy - y)}`).join('L') + 'Z').join('')}" fill="none" stroke="#111" stroke-width=".3"/>`;
      s += `<path d="M${d.got.map(([x, y]) => `${f(ox + x)} ${f(oy - y)}`).join('M')}" fill="none" stroke="#1668e3" stroke-width=".45" stroke-linecap="round"/>`; } }
  // the built outline is drawn as dots (its samples), which is enough to see where it leaves the drawing
  writeFileSync(out, s.replace(/M([\d.-]+ [\d.-]+)(?=M|")/g, 'M$1h0') + '</svg>');
}
