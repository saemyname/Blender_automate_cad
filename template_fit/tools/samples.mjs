// The checks of the built samples, written once so the page can show a sample without building it.
//   node tools/samples.mjs        data/variants/<name>-sheet.svg + data/results/<name>.json  ->  data/results/<name>-check.json
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { build } from './engine.mjs';
const r = (f) => readFileSync(f, 'utf8'), template = { cage: r('data/template/cage.json'), sheet: r('data/template/sheet.svg') };
for (const f of readdirSync('data/variants').filter((n) => n.endsWith('-sheet.svg')).sort()) { const name = f.replace('-sheet.svg', ''), o = await build({ sheet: r(`data/variants/${f}`), template });
  if (JSON.stringify(o.cage) !== r(`data/results/${name}.json`)) { console.log(`${name}: data/results/${name}.json is not what this drawing builds now; run make.sh first`); process.exitCode = 1; continue; }
  writeFileSync(`data/results/${name}-check.json`, JSON.stringify({ shape: o.shape.map(({ view, name: n, p90, max }) => ({ view, name: n, p90: +p90.toFixed(3), max: +max.toFixed(3) })), edge: { p90: +o.edge.p90.toFixed(3), max: +o.edge.max.toFixed(3) } })); console.log(`${name}: data/results/${name}-check.json`); }
