"""Turns the cages written by tools/cage.mjs into Blender objects with live modifiers.
Scene units are millimetres. The file's axes (x right, y up, z forward) become Blender's (x, -z, y).

    build(json_path)                 one object per part: cage + Mirror / Solidify / Subdivision, materials
    export(glb_path, objs_dir)       GLB in metres, and one OBJ per part (modifiers applied) for scoring
"""
import bpy, bmesh, json, os, math
SIGN_Z = -1.0

def _mat(kind):
    m = bpy.data.materials.get('cad_' + kind)
    if m: return m
    m = bpy.data.materials.new('cad_' + kind); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    def put(n, v):
        if n in b.inputs: b.inputs[n].default_value = v
    if kind == 'acetate': put('Base Color', (0.62, 0.70, 0.52, 1)); put('Roughness', 0.12); put('Coat Weight', 1.0); m.diffuse_color = (0.62, 0.70, 0.52, 1)
    elif kind == 'metal': put('Base Color', (0.83, 0.68, 0.36, 1)); put('Metallic', 1.0); put('Roughness', 0.22); m.diffuse_color = (0.83, 0.68, 0.36, 1)
    else:                                                            # a lens: clear (metallic 1, alpha 0.04, as the finished assets have it)
        put('Base Color', (0.9, 0.95, 1.0, 1)); put('Metallic', 1.0); put('Roughness', 0.0); put('Alpha', 0.04); m.diffuse_color = (0.85, 0.92, 1.0, 0.3)
        if hasattr(m, 'surface_render_method'): m.surface_render_method = 'BLENDED'
        elif hasattr(m, 'blend_method'): m.blend_method = 'BLEND'
    return m

PATTERN_MM = 36.0                                                # the pattern picture covers this many millimetres, then repeats

def _pattern(fin, size=512):
    """Tortoiseshell: soft dark blotches on amber. A picture that repeats without a seam, so it survives export (a node pattern would not)."""
    import numpy as np
    rng = np.random.default_rng(7); t = np.zeros((size, size))
    for cells, w in ((max(2, round(PATTERN_MM / fin.get('scale', 6.5))), 0.7), (max(4, round(2.3 * PATTERN_MM / fin.get('scale', 6.5))), 0.3)):
        g = rng.random((cells, cells)); u = np.arange(size) * cells / size; i = u.astype(int); f = u - i; f = f * f * (3 - 2 * f); j = (i + 1) % cells
        t += w * ((g[np.ix_(i, i)] * (1 - f)[None, :] + g[np.ix_(i, j)] * f[None, :]) * (1 - f)[:, None] + (g[np.ix_(j, i)] * (1 - f)[None, :] + g[np.ix_(j, j)] * f[None, :]) * f[:, None])
    t = np.clip((t - 0.53) / 0.20, 0, 1); t = t * t * (3 - 2 * t)
    c0, c1 = np.array(fin['dark']), np.array(fin['color']); px = np.ones((size, size, 4), dtype=np.float32); px[..., :3] = (c0 + (c1 - c0) * t[..., None]) ** (1 / 2.2)      # stored as an sRGB picture
    im = bpy.data.images.new('cad_pattern', size, size, alpha=False); im.pixels.foreach_set(px.ravel()); im.pack(); return im

def _finish(fin):
    """The acetate as the sheet describes it: its colour, how clear it is, and a pattern if it has one."""
    key = 'cad_finish_' + json.dumps(fin, sort_keys=True); m = bpy.data.materials.get(key[:60])
    if m: return m
    m = bpy.data.materials.new(key[:60]); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; col = tuple(fin['color']) + (1,)
    def put(n, v):
        if n in b.inputs: b.inputs[n].default_value = v
    put('Base Color', col); put('Roughness', fin.get('roughness', 0.12)); put('Coat Weight', 1.0); put('IOR', 1.49); m.diffuse_color = col
    if fin.get('clear'):
        put('Transmission Weight', fin['clear']); m.diffuse_color = tuple(fin['color']) + (1 - 0.6 * fin['clear'],)
        if hasattr(m, 'use_raytrace_refraction'): m.use_raytrace_refraction = True
    if fin.get('pattern'):
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.get('cad_pattern') or _pattern(fin); nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])
    return m

def build(path):
    bpy.ops.wm.read_homefile(use_empty=True)
    sc = bpy.context.scene; sc.unit_settings.system = 'METRIC'; sc.unit_settings.scale_length = 0.001; sc.unit_settings.length_unit = 'MILLIMETERS'
    out = add(path, 'Frame')
    sc['cad_parts'] = json.dumps(list(out)); sc['cad_tilt'] = json.dumps({p['name']: p['tilt'] for p in json.load(open(path)) if p.get('tilt')})
    return {'cage_vertices': out, 'total': sum(out.values())}

def add(path, collection, offset=(0, 0, 0), prefix='', skip_reference=False):
    """Loads a set of cages into its own collection, e.g. the template next to the fitted frame."""
    sc = bpy.context.scene; col = bpy.data.collections.new(collection); sc.collection.children.link(col); out = {}; dx, dy, dz = offset
    for p in json.load(open(path)):
        if p.get('reference') and skip_reference: continue
        if p.get('reference'):                                        # the drawing, as lines to model against: in a collection of its own, never rendered or exported
            me = bpy.data.meshes.new(prefix + p['name']); me.from_pydata([(v[0] + dx, -v[2] + dy, v[1] + dz) for v in p['verts']], p['edges'], []); me.update()
            rc = bpy.data.collections.get('Drawing') or bpy.data.collections.new('Drawing')
            if rc.name not in sc.collection.children: sc.collection.children.link(rc)
            o = bpy.data.objects.new(prefix + p['name'], me); rc.objects.link(o); o.hide_render = True; o.hide_select = True; o.show_in_front = True; o.color = (0.05, 0.05, 0.05, 1)
            continue
        me = bpy.data.meshes.new(prefix + p['name']); me.from_pydata([(v[0], -v[2], v[1]) if p.get('plate') else (v[0] + dx, -v[2] + dy, v[1] + dz) for v in p['verts']], [], p['faces']); me.update()
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(prefix + p['name'], me); col.objects.link(o); o['cad_part'] = p['name']
        if p.get('tilt'): o['cad_tilt'] = [float(t) for t in p['tilt']]           # the front's last stage, kept on the object (see lean())
        if p.get('baked'):                                            # a closed cage in its final place: its outlines and the edges of its end piece stay edges, the drawing's corners stay corners
            at = me.attributes.new('crease_vert', 'FLOAT', 'POINT'); ce = me.attributes.new('crease_edge', 'FLOAT', 'EDGE'); at_e = {tuple(sorted(e.vertices)): e.index for e in me.edges}
            for i, w in p.get('sharp') or []: at.data[i].value = w
            for a, b, w in p.get('creases') or []: ce.data[at_e[(min(a, b), max(a, b))]].value = w
            fr = me.attributes.new('front', 'BOOLEAN', 'FACE')        # which faces are the front face (for the self-check)
            for i in range(p.get('front', 0)): fr.data[i].value = True
        if p.get('mirror') and not p.get('curve'):
            m = o.modifiers.new('Mirror', 'MIRROR'); m.use_axis = (True, False, False); m.use_mirror_merge = True; m.merge_threshold = 0.01; m.use_clip = True
        if p.get('plate') and p.get('curve'):                         # the flat sheet is subdivided first, as an outline, and thickened afterwards: its cut walls then run straight through
            at = me.attributes.new('crease_vert', 'FLOAT', 'POINT')   # corners the drawing shows as corners (a window's) stay corners; so do the ends of the outline on the centre line, where Mirror joins the halves
            for v in me.vertices:
                if v.co.x < 0: at.data[v.index].value = 1.0
            for i, w in p.get('sharp') or []: at.data[i].value = w
            if p.get('creases'):                                      # a closed cage: its outlines (front and back) and the edges of its end piece stay edges
                ce = me.attributes.new('crease_edge', 'FLOAT', 'EDGE'); at_e = {tuple(sorted(e.vertices)): e.index for e in me.edges}
                for a, b, w in p['creases']: ce.data[at_e[(min(a, b), max(a, b))]].value = w
        if p.get('plate'):                                            # a front surface only: the drawing's thickness is given by Solidify, thicker where the drawing says so
            if not p.get('solid') and sum(f.normal.y for f in me.polygons) > 0: me.flip_normals()                      # facing the viewer
            def solidify():
                top = max(p['thickness']); g = o.vertex_groups.new(name='thickness')
                for i, t in enumerate(p['thickness']): g.add([i], t / top, 'REPLACE')
                m = o.modifiers.new('Solidify', 'SOLIDIFY'); m.thickness = top; m.offset = -1; m.use_even_offset = True; m.vertex_group = 'thickness'; m.thickness_vertex_group = 0.0
                m.edge_crease_inner = m.edge_crease_outer = 0.0 if p.get('round') else p.get('crease', 0.0)
            if p.get('curve'):
                # The flat half is thickened, bent along a curve drawn from the drawing's top view and leaned as in its side view, then mirrored.
                # Bending tilts the cut edges with the face; the two Square modifiers shear the back of the flat sheet beforehand by the same
                # angles, so that after the bend every edge runs straight back, as the drawing shows it.
                c = p['curve']
                m = o.modifiers.new('Subdivision', 'SUBSURF'); m.levels = p['subsurf']; m.render_levels = p['subsurf']
                if p.get('solid'): p = {**p, 'square': None}                # thickness and the Square shear are in the cage itself
                else: solidify()
                ramp = bpy.data.textures.get('cad_depth_ramp') or bpy.data.textures.new('cad_depth_ramp', 'BLEND'); ramp.progression = 'LINEAR'
                ax = bpy.data.objects.new(prefix + 'front_depth_axis', None); col.objects.link(ax); ax.parent = o; ax.rotation_euler = (0, 0, math.pi / 2); ax.scale = (20, 20, 20); ax.empty_display_size = 0.1    # its x runs along the sheet's depth: the ramp is 0.5 on the front face and rises 1/40 per mm behind it
                g = o.vertex_groups.new(name='square')
                for i, t in enumerate(p.get('square') or []): g.add([i], t, 'REPLACE')
                for name, direction, group, amount in ((('Square X', 'X', 'square', 1.0), ('Square Z', 'Z', '', SIGN_Z * math.tan(c['lean']) if p.get('squareZ', True) else 0.0)) if p.get('square') else ()):
                    m = o.modifiers.new(name, 'DISPLACE'); m.texture = ramp; m.texture_coords = 'OBJECT'; m.texture_coords_object = ax; m.direction = direction; m.space = 'LOCAL'; m.mid_level = 0.5; m.strength = 40 * amount; m.vertex_group = group
                cd = bpy.data.curves.new(prefix + 'front_bend', 'CURVE'); cd.dimensions = '2D'; sp = cd.splines.new('BEZIER'); sp.bezier_points.add(len(c['points']) - 1)
                for bp, (x, y) in zip(sp.bezier_points, c['points']): bp.co = (x, y, 0); bp.handle_left_type = bp.handle_right_type = 'AUTO'
                co = bpy.data.objects.new(prefix + 'front_bend', cd); col.objects.link(co); co.parent = o
                m = o.modifiers.new('Bend', 'CURVE'); m.object = co; m.deform_axis = 'POS_X'
                m = o.modifiers.new('Mirror', 'MIRROR'); m.use_axis = (True, False, False); m.use_bisect_axis = (True, False, False); m.use_mirror_merge = True; m.merge_threshold = 0.05
                if p.get('round'):                                    # a cut sheet is tumbled: the edges between its faces and its cut walls are rounded, by one small radius all round
                    m = o.modifiers.new('Round', 'BEVEL'); m.width = p['round']; m.segments = 2; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(60)
                o.rotation_euler = (c['lean'], 0, 0); o.location = (dx, dy + c['offset'], dz + c.get('rise', 0.0))
            else: solidify()
            if p.get('depth'):                                        # the flat, thickened sheet is pushed back, vertex by vertex, to the depth the drawing gives there (a Displace, not a true bend)
                lo, hi = min(p['depth']), max(p['depth']); g = o.vertex_groups.new(name='depth')
                for i, d in enumerate(p['depth']): g.add([i], (d - lo) / (hi - lo), 'REPLACE')
                m = o.modifiers.new('Depth', 'DISPLACE'); m.direction = 'Y'; m.space = 'LOCAL'; m.mid_level = 0.0; m.strength = hi - lo; m.vertex_group = 'depth'
                o.location = (dx, dy + lo, dz)
            if p.get('bend'):                                         # the flat, thickened sheet is wrapped to the drawing's radius. Its front face lies on the origin plane, so the face keeps its length and only the back shortens
                b = p['bend']; width = 2 * max(abs(v.co.x) for v in me.vertices)
                m = o.modifiers.new('Bend', 'SIMPLE_DEFORM'); m.deform_method = 'BEND'; m.deform_axis = 'Z'; m.angle = width / b['radius']
                o.rotation_euler = (b['lean'], 0, 0); o.location = (dx, dy + b['offset'], dz)
            p = {**p, 'solidify': 0, 'subsurf': 0 if p.get('curve') else p.get('subsurf')}
        late = 'solidify_offset' in p                                 # a template's own order: subdivide, then thicken
        if p.get('solidify') and not late:
            m = o.modifiers.new('Solidify', 'SOLIDIFY'); m.thickness = p['solidify']; m.offset = 0
        if p.get('subsurf'):
            m = o.modifiers.new('Subdivision', 'SUBSURF'); m.levels = p['subsurf']; m.render_levels = p['subsurf']
        if p.get('solidify') and late:
            m = o.modifiers.new('Solidify', 'SOLIDIFY'); m.thickness = p['solidify']; m.offset = p['solidify_offset']
        if p.get('bevel'):                                            # a plain block: its edges are eased a little, and it stays flat-faced
            m = o.modifiers.new('Ease', 'BEVEL'); m.width = p['bevel']; m.segments = 2; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(30)
        for f in me.polygons: f.use_smooth = not p.get('flat')
        me.materials.append(_finish(p['finish']) if p.get('finish') else _mat(p['material']))
        if p.get('finish', {}).get('pattern'):                        # a pattern is a picture laid flat on the part: the front as seen from ahead, a temple as seen from the side
            uv = me.uv_layers.new(name='UVMap'); k = 1.0 / PATTERN_MM; flat = (lambda c: (c.x * k, c.z * k)) if 'temple' not in p['name'] else (lambda c: (c.y * k, c.z * k))
            for l in me.loops: uv.data[l.index].uv = flat(me.vertices[l.vertex_index].co)
            for m in o.modifiers:
                if m.type == 'MIRROR': m.use_mirror_u = True              # the pattern runs on across the centre line instead of repeating as a mirror image
        out[p['name']] = len(me.vertices)
    return out

def fit(names=None, passes=2, gain=0.6):
    """Subdivision pulls a cage inward, most at corners. Every cage vertex was computed ON the real
    surface, so each one is moved until the subdivided surface, not the cage, passes through that point."""
    out = {}
    for o in bpy.data.collections['Frame'].objects:
        if names and o.name not in names: continue
        if not any(m.type == 'SUBSURF' for m in o.modifiers) or any(m.type == 'SOLIDIFY' for m in o.modifiers): continue
        me = o.data; n = len(me.vertices); target = [v.co.copy() for v in me.vertices]; err = 0.0
        for _ in range(passes):
            dg = bpy.context.evaluated_depsgraph_get(); ev = o.evaluated_get(dg); em = ev.to_mesh()
            lim = [em.vertices[i].co.copy() for i in range(n)]; ev.to_mesh_clear()          # the first n evaluated vertices are the cage's own
            err = max((target[i] - lim[i]).length for i in range(n))
            for i in range(n):
                me.vertices[i].co += (target[i] - lim[i]) * gain              # part of the gap per pass: closing all of it makes tight loops fight each other and crease
                if abs(target[i].x) < 1e-6: me.vertices[i].co.x = 0.0                          # stay on the mirror plane
            me.update(); bpy.context.view_layer.update()
        out[o.name] = round(err, 3)
    return out                                                   # largest remaining gap per part, mm

def stats():
    dg = bpy.context.evaluated_depsgraph_get(); out = {}
    for o in bpy.data.collections['Frame'].objects:
        m = o.evaluated_get(dg).to_mesh(); out[o.name] = (len(o.data.vertices), len(m.polygons), sum(1 for f in m.polygons if len(f.vertices) != 4)); o.evaluated_get(dg).to_mesh_clear()
    return out                                                   # name: (cage verts, final faces, final non-quads)

def tilt():
    """Turns the parts that carry a tilt (the front and its lenses) to the side view's lean, about the point where the temple meets the front. Object rotation only."""
    for n, (a, yh, dh, up, back) in json.loads(bpy.context.scene.get('cad_tilt', '{}')).items():
        o = bpy.data.objects.get(n)
        if o: c, s = math.cos(a), math.sin(a); o.rotation_euler = (a, 0, 0); o.location = (0, dh - dh * c + yh * s + back, yh - dh * s - yh * c + up)

def lean(objects, on=True):
    """The same turn as tilt(), for any objects that carry it (an imported cage may have had its objects renamed): on, or back to standing."""
    n = 0
    for o in objects:
        t = o.get('cad_tilt')
        if t is None: continue
        a, yh, dh, up, back = t; c, s = math.cos(a), math.sin(a); n += 1
        if on: o.rotation_euler = (a, 0, 0); o.location = (0, dh - dh * c + yh * s + back, yh - dh * s - yh * c + up)
        else: o.rotation_euler = (0, 0, 0); o.location = (0, 0, 0)
    return n

def export(glb, objs_dir):
    names = json.loads(bpy.context.scene['cad_parts']); os.makedirs(objs_dir, exist_ok=True)
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for n in names:
        o = bpy.data.objects[n]; o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.wm.obj_export(filepath=os.path.join(objs_dir, n + '.obj'), export_selected_objects=True, forward_axis='NEGATIVE_Z', up_axis='Y', export_materials=False, export_triangulated_mesh=True, apply_modifiers=True)
        o.select_set(False)
    tilt()                                                           # the .obj files (for the checks) are the parts as built; the .glb and the .blend have the front turned
    root = bpy.data.objects.new('frame', None); bpy.context.scene.collection.objects.link(root); root.scale = (0.001,) * 3
    for n in names: bpy.data.objects[n].parent = root; bpy.data.objects[n].select_set(True)
    root.select_set(True); bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(filepath=glb, use_selection=True, export_format='GLB', export_apply=True)
    for n in names: bpy.data.objects[n].parent = None
    bpy.data.objects.remove(root, do_unlink=True)
    return {'glb': glb, 'bytes': os.path.getsize(glb)}
