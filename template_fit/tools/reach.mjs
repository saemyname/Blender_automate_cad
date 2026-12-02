// How far short of the drawing the built front's end piece stops, seen from above, in mm.
//   node tools/reach.mjs <target-sheet.svg> <built face_front.obj>
// Subdivision rounds the end piece off; the fit is run once more with this much added to its thickness.
import { readFileSync } from 'node:fs';
import { readSheet } from './rebuild.mjs';
import { readObj } from './objsheet.mjs';
import { outline } from './outline.mjs';
import { VIEWS } from './sheet.mjs';
import { extents } from '../hull.js';
const [, , sheet, obj] = process.argv, D = readSheet(readFileSync(sheet, 'utf8')).find((p) => p.name === 'face_front');
const eD = extents(D.top, 0), eB = extents(outline(readObj(obj), VIEWS.top), 0), x1 = Math.max(...D.top.flat().map((q) => q[0])), gaps = [];
for (let x = x1 - 7; x <= x1 - 1; x += 0.5) gaps.push(eD.far(x) - eB.far(x));
console.log(gaps.sort((a, b) => a - b)[gaps.length >> 1].toFixed(2));
