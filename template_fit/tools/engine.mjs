// A drawing in, a frame out, with no files and no Blender: the same steps as make.sh, for the page in the browser (and for node).
//   build({ sheet, template: { cage, sheet }, env })   all of them texts
//   -> { cage, parts, tilt, shape, edge, folded, log }
// cage: what tools/fit.mjs writes (the file the Blender importer reads). parts: each part as Blender's modifiers leave it (tools/subdiv.mjs),
// standing as the front and top views draw it. tilt: the front's last stage. shape, edge, folded: the checks make.sh prints.
import { finish } from './subdiv.mjs';

export async function build({ sheet, template, env = {} }) {
  if (!globalThis.process) globalThis.process = { env: {}, argv: [] };          // the tools read their switches from process.env
  const keep = { ...globalThis.process.env }; Object.assign(globalThis.process.env, env);
  const log = [], say = console.log; console.log = (...a) => log.push(a.join(' '));
  try {
    const [{ fit }, { readSheet }, { shapeCheck, frontEdge }] = await Promise.all([import('./fit.mjs'), import('./rebuild.mjs'), import('./check.mjs')]);
    const drawn = readSheet(sheet); if (!drawn.find((p) => p.name === 'face_front' && p.front && p.top)) throw new Error('This sheet has no front (face_front) with a front view and a top view.');
    if (drawn.find((p) => p.name === 'face_front').lean == null) throw new Error('This sheet does not say how the front leans (data-lean on face_front).');
    const cage = fit(JSON.parse(template.cage), readSheet(template.sheet), drawn);
    const parts = cage.filter((p) => !p.reference).map((p) => ({ name: p.name, material: p.material, tilt: p.tilt || null, cageVerts: p.verts.length, cageFaces: p.faces.length, ...finish(p) }));
    const tilt = (cage.find((p) => p.tilt) || {}).tilt || null, byName = new Map(parts.map((p) => [p.name, p]));
    const shape = shapeCheck(drawn, (n) => byName.get(n) || null, tilt, globalThis.process.env).rows;
    // the front face on its own: its outline against the front view, and whether any of its faces looks backwards once subdivided
    const ff = byName.get('face_front'), fd = drawn.find((p) => p.name === 'face_front'); let edge = null, folded = null;
    if (ff && ff.front.some(Boolean)) { const cnt = new Map(), V = (i) => [ff.pos[3 * i], ff.pos[3 * i + 1], ff.pos[3 * i + 2]]; let up = 0, n = 0; const nz = [];
      ff.faces.forEach((f, fi) => { if (!ff.front[fi]) return; f.forEach((a, k) => { const b = f[(k + 1) % f.length], key = a < b ? `${a},${b}` : `${b},${a}`; cnt.set(key, (cnt.get(key) || 0) + 1); });
        const [a, b, c, d] = f.map(V), z = (c[0] - a[0]) * (d[1] - b[1]) - (c[1] - a[1]) * (d[0] - b[0]); nz.push(z); n++; if (z > 0) up++; });
      folded = { bad: nz.filter((z) => (z > 0) !== up * 2 > n).length / 2, of: n / 2 };
      edge = frontEdge([...cnt].filter(([, c]) => c === 1).map(([k]) => k.split(',').map((i) => V(+i).slice(0, 2))).filter(([a, b]) => a[0] > -0.02 && b[0] > -0.02), fd.front); }      // the half that was made; the other is its mirror image
    return { cage, parts, tilt, shape, edge, folded, log };
  } finally { console.log = say; for (const k of Object.keys(globalThis.process.env)) if (!(k in keep)) delete globalThis.process.env[k]; Object.assign(globalThis.process.env, keep); }
}
