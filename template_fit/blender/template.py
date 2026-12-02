"""Reads a hand-modelled frame out of a .blend so it can serve as a template.

    dump(blend, cage_json, obj_dir)   every subdivided part: its low-poly cage (millimetres, file axes) with its
                                      modifiers, and its finished surface as OBJ for drawing the template's own sheet
"""
import bpy, json, os

def _kind(n): return 'lens' if 'lens' in n else 'metal' if any(k in n for k in ('hinge', 'sub', 'screw')) else 'acetate'

def dump(blend, cage_json, obj_dir, only=None):
    bpy.ops.wm.read_homefile(use_empty=True)
    with bpy.data.libraries.load(blend) as (a, b): b.objects = list(a.objects)
    for o in b.objects:
        if o: bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); os.makedirs(obj_dir, exist_ok=True); out = []
    f = lambda p: (p.x * 1000, p.z * 1000, -p.y * 1000)                                   # Blender metres -> file millimetres (x right, y up, z forward)
    for o in b.objects:
        if not o or o.type != 'MESH': continue
        if only and o.name not in only: continue
        if not only and (len(o.data.polygons) < 8 or any(k in o.name for k in ('MOD', 'Guide', 'Dims', 'Drawing'))): continue      # the frame's parts only, not guides or working copies
        M = o.matrix_world; part = {'name': o.name, 'material': _kind(o.name), 'verts': [[round(c, 4) for c in f(M @ v.co)] for v in o.data.vertices], 'faces': [list(p.vertices) for p in o.data.polygons]}
        for m in o.modifiers:
            if m.type == 'SUBSURF': part['subsurf'] = m.levels
            if m.type == 'MIRROR': part['mirror'] = True
            if m.type == 'SOLIDIFY': part['solidify'] = round(abs(m.thickness) * M.to_scale().x * 1000, 3); part['solidify_offset'] = m.offset
        out.append(part)
        ev = o.evaluated_get(dg); me = ev.to_mesh(); me.calc_loop_triangles()
        with open(os.path.join(obj_dir, o.name + '.obj'), 'w') as fh:
            for v in me.vertices: fh.write('v %.4f %.4f %.4f\n' % f(M @ v.co))
            for t in me.loop_triangles: fh.write('f %d %d %d\n' % tuple(i + 1 for i in t.vertices))
        ev.to_mesh_clear()
    json.dump(out, open(cage_json, 'w'))
    return [(p['name'], len(p['verts']), p.get('subsurf'), p.get('solidify')) for p in out]
