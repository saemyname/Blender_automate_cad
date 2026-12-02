// Runs one build off the page's thread. A fresh worker per build: the tools keep state between calls.
globalThis.process = { env: {}, argv: [] };
self.onmessage = async (e) => {
  try {
    const { build } = await import('../template_fit/tools/engine.mjs');
    const r = await build(e.data);
    const parts = r.parts.map((p) => ({ name: p.name, material: p.material, turns: !!p.tilt, cageVerts: p.cageVerts, cageFaces: p.cageFaces, pos: new Float32Array(p.pos), idx: new Uint32Array(p.idx), faces: p.faces }));
    self.postMessage({ ok: true, cage: r.cage, parts, tilt: r.tilt, shape: r.shape, edge: r.edge, folded: r.folded, log: r.log });
  } catch (err) { self.postMessage({ ok: false, error: String((err && err.message) || err) }); }
};
