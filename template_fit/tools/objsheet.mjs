// Draws the sheet of a finished frame.   node tools/objsheet.mjs <objDir> <NAME> <out.svg>
// One OBJ per part (millimetres; x right, y up, z forward). Same sheet the program reads back.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { partsSheet } from './sheet.mjs';

export function readObj(file) {
  const pos = [], idx = [];
  for (const l of readFileSync(file, 'utf8').split('\n')) {
    if (l.startsWith('v ')) { const [, x, y, z] = l.split(/\s+/); pos.push(+x, +y, +z); }
    else if (l.startsWith('f ')) { const v = l.split(/\s+/).slice(1).map((t) => parseInt(t) - 1); for (let k = 1; k + 1 < v.length; k++) idx.push(v[0], v[k], v[k + 1]); }
  }
  return { pos, idx };
}
const kind = (n) => (/lens/.test(n) ? 'lens' : /hinge|sub|screw/.test(n) ? 'metal' : 'acetate');

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const [, , dir, name, out] = process.argv;
  const parts = readdirSync(dir).filter((f) => f.endsWith('.obj')).sort().map((f) => { const n = f.slice(0, -4); return { name: n, solid: readObj(`${dir}/${f}`), material: kind(n), build: n === 'lenses' ? 'shell' : n === 'face_front' ? 'plate' : 'solid' }; });
  writeFileSync(out, partsSheet(parts, { name, rows: [['Style', name], ['Parts', String(parts.length)]] }));
  console.log(name, parts.length, 'parts');
}
