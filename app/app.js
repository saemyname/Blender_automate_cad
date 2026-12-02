// The page: a sheet in, a frame out. The build itself is template_fit/tools/engine.mjs, run in a worker (app/worker.js).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { readSheet } from '../template_fit/tools/rebuild.mjs';
import { finish } from '../template_fit/tools/subdiv.mjs';

const TF = 'template_fit/', EXAMPLES = ['a', 'b', 'c', 'd'];
const $ = (id) => document.getElementById(id);
const WORDS = {"emptyViews": "", "front": "Front", "top": "Top", "side": "Side", "building": "Building", "loading": "Loading", "errRead": "Not a drawing sheet. See the sample for the format.", "errBuild": "Could not build", "rEdge": "Front, front view", "rFrontTop": "Front, top view", "rFrontSide": "Front, side view", "rLens": "Lenses, front view", "rTempleTop": "Temples, top view", "rTempleSide": "Temples, side view"}, t = (k) => WORDS[k];

// ---- state ----
const state = { cam: 'persp', draw: true, tilt: true, wire: false, cage: false, lens: true, example: 'a' };
let cur = null, sheetParts = null, sheetName = '', result = null, took = 0, template = null, worker = null;

// ---- the sheet, drawn ----
const box = (loops) => { const p = loops.flat(); return [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))]; };
function drawViews() {
  const el = $('views'); if (!sheetParts) { el.innerHTML = `<div class="empty">${t('emptyViews')}</div>`; return; }
  el.innerHTML = ['front', 'top', 'side'].map((v) => { const items = sheetParts.filter((p) => p[v]); if (!items.length) return `<figure><figcaption>${t(v)}</figcaption></figure>`;
    const b = box(items.flatMap((p) => p[v])), pad = 2;
    const d = (L) => 'M' + L.map(([x, y]) => `${x.toFixed(2)} ${(-y).toFixed(2)}`).join('L') + 'Z';
    return `<figure><figcaption>${t(v)}</figcaption><svg viewBox="${b[0] - pad} ${-b[3] - pad} ${b[2] - b[0] + 2 * pad} ${b[3] - b[1] + 2 * pad}" preserveAspectRatio="xMidYMid meet">${items.map((p) => `<path d="${p[v].map(d).join('')}"/>`).join('')}</svg></figure>`; }).join('');

}

// ---- 3D ----
const canvas = $('c'), stage = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-100, 100, 100, -100, -2000, 4000), controls = new OrbitControls(camera, canvas); controls.enableDamping = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9199, 1.5)); const sun = new THREE.DirectionalLight(0xffffff, 1.7); sun.position.set(120, 220, 260); scene.add(sun); const fill = new THREE.DirectionalLight(0xffffff, 0.7); fill.position.set(-200, 60, -260); scene.add(fill);
const css = (v) => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(v).trim());
const look = { acetate: () => new THREE.MeshStandardMaterial({ color: 0x74836f, roughness: 0.42 }), metal: () => new THREE.MeshStandardMaterial({ color: 0xb9a57a, roughness: 0.35, metalness: 0.7 }), lens: () => new THREE.MeshStandardMaterial({ color: 0xbfd2d6, roughness: 0.1, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }) };
// the acetate as the sheet describes it: colour, how clear, and a pattern laid flat on the part (the front as seen from ahead, a temple from the side)
const PATTERN_MM = 36, lin = (c) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace);
function pattern(fin, size = 512) {
  let seed = 7; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const layers = [[Math.max(2, Math.round(PATTERN_MM / (fin.scale || 6.5))), 0.7], [Math.max(4, Math.round((2.3 * PATTERN_MM) / (fin.scale || 6.5))), 0.3]].map(([n, w]) => ({ n, w, g: Float32Array.from({ length: n * n }, rnd) }));
  const cv = document.createElement('canvas'); cv.width = cv.height = size; const ctx = cv.getContext('2d'), im = ctx.createImageData(size, size), s = (v) => Math.round(255 * Math.pow(v, 1 / 2.2));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let t = 0;
    for (const { n, w, g } of layers) { const u = (x * n) / size, v = (y * n) / size, i = Math.floor(u), j = Math.floor(v), i1 = (i + 1) % n, j1 = (j + 1) % n; let f = u - i, h = v - j; f = f * f * (3 - 2 * f); h = h * h * (3 - 2 * h);
      t += w * ((g[j * n + i] * (1 - f) + g[j * n + i1] * f) * (1 - h) + (g[j1 * n + i] * (1 - f) + g[j1 * n + i1] * f) * h); }
    t = Math.min(1, Math.max(0, (t - 0.53) / 0.2)); t = t * t * (3 - 2 * t); const k = 4 * (y * size + x);
    for (let c = 0; c < 3; c++) im.data[k + c] = s(fin.dark[c] + (fin.color[c] - fin.dark[c]) * t); im.data[k + 3] = 255; }
  ctx.putImageData(im, 0, 0); const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
function acetate(fin, geo, name) {
  if (!fin) return look.acetate();
  const m = new THREE.MeshPhysicalMaterial({ color: lin(fin.color), roughness: Math.max(0.18, fin.roughness ?? 0.2), clearcoat: 1, clearcoatRoughness: 0.08 });
  if (fin.clear) { m.transparent = true; m.opacity = 1 - 0.55 * fin.clear; }
  if (fin.pattern) { const P = geo.getAttribute('position'), uv = new Float32Array(P.count * 2), side = /temple/.test(name);
    for (let i = 0; i < P.count; i++) { uv[2 * i] = (side ? P.getZ(i) : P.getX(i)) / PATTERN_MM; uv[2 * i + 1] = P.getY(i) / PATTERN_MM; }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); m.color.set(0xffffff); m.map = pattern(fin); }
  return m;
}
const edgesOf = (faces, V) => { const seen = new Set(), pts = []; for (const f of faces) for (let k = 0; k < f.length; k++) { const a = f[k], b = f[(k + 1) % f.length], key = a < b ? a * 1e7 + b : b * 1e7 + a; if (seen.has(key)) continue; seen.add(key); pts.push(...V(a), ...V(b)); } return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); };

function show(r, parts) {
  if (cur) { scene.remove(cur.all); cur.all.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); }
  const standing = new THREE.Group(), turned = new THREE.Group(), pivot = new THREE.Group(), all = new THREE.Group(); pivot.add(turned); all.add(standing, pivot);
  const wireMat = new THREE.LineBasicMaterial({ color: css('--ink'), transparent: true, opacity: 0.55 }), cageMat = new THREE.LineBasicMaterial({ color: css('--cage'), depthTest: false, transparent: true });
  for (const p of r.parts) { const g = new THREE.Group(); g.name = p.name; g.userData.kind = p.material;
    let geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p.pos, 3)); geo.setIndex(new THREE.BufferAttribute(p.idx, 1)); geo = toCreasedNormals(geo, Math.PI / 5);
    const mesh = new THREE.Mesh(geo, p.material === 'acetate' ? acetate((r.cage.find((q) => q.name === p.name) || {}).finish, geo, p.name) : look[p.material]()); mesh.userData.role = 'surface'; if (p.material !== 'lens') { mesh.material.polygonOffset = true; mesh.material.polygonOffsetFactor = 1; mesh.material.polygonOffsetUnits = 1; }
    const wire = new THREE.LineSegments(edgesOf(p.faces, (i) => [p.pos[3 * i], p.pos[3 * i + 1], p.pos[3 * i + 2]]), wireMat); wire.userData.role = 'wire';
    const c = r.cage.find((q) => q.name === p.name), cage = new THREE.LineSegments(edgesOf(c.faces, (i) => c.verts[i]), cageMat); cage.userData.role = 'cage'; cage.renderOrder = 9;
    g.add(mesh, wire, cage); (p.turns ? turned : standing).add(g); }
  // the drawing's lines: front view ahead of the frame, top view under it, side view beside it. Seen square on, each lies on the frame.
  const bb = new THREE.Box3().setFromObject(all), lines = new THREE.Group(), mat = new THREE.LineBasicMaterial({ color: css('--blue'), depthTest: false, transparent: true });
  const put = { front: ([x, y]) => [x, y, bb.max.z + 15], top: ([x, d]) => [x, bb.min.y - 25, -d], side: ([d, h]) => [bb.max.x + 25, h, -d] };
  for (const p of parts) for (const v of ['front', 'top', 'side']) if (p[v]) for (const L of p[v]) { const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([...L, L[0]].map((q) => new THREE.Vector3(...put[v](q)))), mat); ln.userData.view = v; ln.renderOrder = 10; lines.add(ln); }
  all.add(lines); cur = { all, pivot, turned, standing, lines, tilt: r.tilt || [0, 0, 0, 0, 0] }; scene.add(all); setCam();
}
function apply() {
  if (!cur) return; const [a, yh, dh, up, back] = cur.tilt, on = state.tilt;
  cur.pivot.position.set(0, yh + (on ? up : 0), -dh - (on ? back : 0)); cur.pivot.rotation.x = on ? a : 0; cur.turned.position.set(0, -yh, dh);
  for (const grp of [cur.standing, cur.turned]) for (const g of grp.children) { const lens = g.userData.kind === 'lens'; g.visible = state.lens || !lens;
    for (const o of g.children) o.visible = o.userData.role === 'surface' ? true : o.userData.role === 'wire' ? state.wire && !lens : state.cage; }
  cur.lines.visible = state.draw; for (const ln of cur.lines.children) ln.visible = !['front', 'top', 'side'].includes(state.cam) || ln.userData.view === state.cam;

}
const DIR = { persp: [150, 70, 330], front: [0, 0, 470], top: [0, 470, 0.01], side: [470, 0, 0], back: [-120, 90, -400] };
function setCam() { apply(); const c = new THREE.Vector3(0, -5, -60), p = DIR[state.cam]; controls.target.copy(c); camera.position.set(c.x + p[0], c.y + p[1], c.z + p[2]); camera.zoom = state.cam === 'front' ? 1.2 : 1; camera.updateProjectionMatrix(); controls.update(); }
function frame() { const w = stage.clientWidth, h = stage.clientHeight, pr = renderer.getPixelRatio(); if (canvas.width !== Math.floor(w * pr) || canvas.height !== Math.floor(h * pr)) renderer.setSize(w, h, false);
  const half = Math.max(230, 250 * (h / w) * 1.15) / 2; camera.left = (-half * w) / h; camera.right = (half * w) / h; camera.top = half; camera.bottom = -half; camera.updateProjectionMatrix(); controls.update(); renderer.render(scene, camera); requestAnimationFrame(frame); }

// ---- the check ----
function table() {
  const tb = document.querySelector('#table tbody'); if (!result) { tb.innerHTML = ''; return; }
  const row = (view, test) => { const r = result.shape.filter((x) => x.view === view && test(x.name)); return r.length ? { p90: Math.max(...r.map((x) => x.p90)), max: Math.max(...r.map((x) => x.max)) } : null; };
  const rows = [['rEdge', result.edge], ['rFrontTop', row('top', (n) => n === 'face_front')], ['rFrontSide', row('side', (n) => n === 'face_front')], ['rLens', row('front', (n) => n === 'lenses')], ['rTempleTop', row('top', (n) => /temple$/.test(n))], ['rTempleSide', row('side', (n) => /temple$/.test(n))]].filter(([, v]) => v);
  tb.innerHTML = rows.map(([k, v]) => `<tr><td>${t(k)}</td><td>${v.p90.toFixed(2)} mm</td><td>${v.max.toFixed(2)} mm</td></tr>`).join('');

}

// ---- build ----
const status = (msg, err) => { const el = $('status'); el.className = 'status' + (msg ? ' on' : '') + (err ? ' err' : ''); el.innerHTML = msg || ''; };
const text = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.text(); };
async function make(svg, name) {
  let parts; try { parts = readSheet(svg); if (!parts.some((p) => p.name === 'face_front' && p.front && p.top)) throw 0; } catch (e) { status(t('errRead'), true); return; }
  sheetParts = parts; sheetName = name; result = null; drawViews(); table(); $('dlCage').disabled = $('dlGlb').disabled = true; status(`${t('building')}…`);
  if (!template) { const [cage, sheet] = await Promise.all(['cage.json', 'sheet.svg'].map((f) => text(`${TF}data/template/${f}`))); template = { cage, sheet }; }
  if (worker) worker.terminate(); const w = (worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })), t0 = performance.now();
  w.onmessage = (e) => { if (w !== worker) return; w.terminate(); worker = null; if (!e.data.ok) { status(`${t('errBuild')}: ${e.data.error}`, true); return; }
    took = performance.now() - t0; result = e.data; show(result, parts); table(); status(''); $('dlCage').disabled = $('dlGlb').disabled = false; };
  w.onerror = (e) => { status(`${t('errBuild')}: ${e.message || ''}`, true); };
  w.postMessage({ sheet: svg, template });
}
// a sample is shown from its built cage (template_fit/data/results); only an uploaded drawing is built here
async function example(k) { state.example = k; document.querySelectorAll('#examples button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === k)));
  if (worker) { worker.terminate(); worker = null; } status('Loading…');
  try { const [svg, cage, check] = await Promise.all([text(`${TF}data/variants/frame-${k}-sheet.svg`), text(`${TF}data/results/frame-${k}.json`).then(JSON.parse), text(`${TF}data/results/frame-${k}-check.json`).then(JSON.parse)]); if (state.example !== k) return;
    const parts = cage.filter((p) => !p.reference).map((p) => { const m = finish(p); return { name: p.name, material: p.material, turns: !!p.tilt, pos: new Float32Array(m.pos), idx: new Uint32Array(m.idx), faces: m.faces }; });
    sheetParts = readSheet(svg); sheetName = `frame-${k}`; result = { cage, parts, tilt: (cage.find((p) => p.tilt) || {}).tilt || null, ...check }; drawViews(); show(result, sheetParts); table(); status(''); $('dlCage').disabled = $('dlGlb').disabled = false;
  } catch (e) { status(String(e.message || e), true); } }
async function upload(file) { if (!file) return; state.example = null; document.querySelectorAll('#examples button').forEach((b) => b.setAttribute('aria-pressed', 'false')); await make(await file.text(), file.name.replace(/(-sheet)?\.svg$/i, '')); }

// ---- downloads ----
const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
const slug = () => (sheetName || 'frame').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'frame';
$('dlCage').addEventListener('click', () => result && save(new Blob([JSON.stringify(result.cage)], { type: 'application/json' }), `${slug()}.json`));
$('dlGlb').addEventListener('click', () => { if (!cur) return; const was = { ...state }; Object.assign(state, { tilt: true, wire: false, cage: false, lens: true, draw: false }); apply(); cur.all.scale.setScalar(0.001); cur.all.updateMatrixWorld(true);
  new GLTFExporter().parse(cur.all, (buf) => { save(new Blob([buf], { type: 'model/gltf-binary' }), `${slug()}.glb`); cur.all.scale.setScalar(1); Object.assign(state, was); apply(); }, (e) => { cur.all.scale.setScalar(1); Object.assign(state, was); apply(); console.error(e); }, { binary: true, onlyVisible: true }); });

// ---- wiring ----
$('examples').innerHTML = EXAMPLES.map((k) => `<button type="button" data-v="${k}" aria-pressed="false">${k.toUpperCase()}</button>`).join('');
$('examples').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) example(b.dataset.v); });
$('cam').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; state.cam = b.dataset.v; $('cam').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); setCam(); });
for (const k of ['draw', 'tilt', 'wire', 'cage', 'lens']) $(k).addEventListener('change', (e) => { state[k] = e.target.checked; apply(); });
$('file').addEventListener('change', (e) => { upload(e.target.files[0]); e.target.value = ''; });
const drop = $('drop'); let depth = 0;
drop.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; drop.classList.add('over'); });
drop.addEventListener('dragover', (e) => e.preventDefault());
drop.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; drop.classList.remove('over'); } });
drop.addEventListener('drop', (e) => { e.preventDefault(); depth = 0; drop.classList.remove('over'); upload(e.dataTransfer.files[0]); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (result) show(result, sheetParts); });

drawViews(); frame(); example('a');
