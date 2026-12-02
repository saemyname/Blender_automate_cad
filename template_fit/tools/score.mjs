// How close a built frame is to a reference.   node tools/score.mjs <builtObjDir> <referenceObjDir>
// Per part, in millimetres: every reference vertex to the built surface, and every built vertex to the reference.
import { existsSync, readdirSync } from 'node:fs';
import { triGrid, dists } from './measure.mjs';
import { readObj } from './objsheet.mjs';
const [, , built, ref] = process.argv, st = (d) => `med ${d[d.length >> 1].toFixed(2)} p90 ${d[Math.floor(d.length * 0.9)].toFixed(2)} max ${d[d.length - 1].toFixed(2)}`;
for (const f of readdirSync(ref).filter((n) => n.endsWith('.obj')).sort()) {
  if (!existsSync(`${built}/${f}`)) { console.log(f.slice(0, -4).padEnd(19), 'not built'); continue; }
  const a = readObj(`${ref}/${f}`), b = readObj(`${built}/${f}`);
  console.log(f.slice(0, -4).padEnd(19), `quads ${String(b.idx.length / 6).padStart(6)}`, '| ref→built', st(dists(a.pos, triGrid(b.pos, b.idx))), '| built→ref', st(dists(b.pos, triGrid(a.pos, a.idx))));
}
