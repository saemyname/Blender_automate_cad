import sys, bpy
argv = sys.argv[sys.argv.index('--') + 1:]
sys.path.insert(0, argv[0]); import cadcage as cc
print('BUILD', cc.build(argv[1]))
print('EXPORT', cc.export(argv[2], argv[3]))
# Self-check: a front whose flat sheet, once subdivided, has a face pointing the other way gets a spike when it is thickened.
o = bpy.data.objects.get('face_front')
if o and 'front' in o.data.attributes:                     # a cage in its final place: no face of its front may look backwards once subdivided
    shown = [m.show_viewport for m in o.modifiers]
    for m in o.modifiers: m.show_viewport = m.type == 'SUBSURF'
    me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); fr = me.attributes['front'].data; face = [p for p in me.polygons if fr[p.index].value]
    up = sum(1 for p in face if p.normal.y > 0) * 2 > len(face); bad = [p for p in face if (p.normal.y > 0) != up]
    print('CHECK front: %d of %d subdivided faces folded over%s' % (len(bad), len(face), ''.join(' (%.1f, %.1f)' % (p.center.x, p.center.z) for p in bad[:6])))
    # The outline of the front face on its own (the edges with a front face on one side only), for tools/frontedge.mjs. The whole solid's silhouette hides it wherever a wall
    # behind stands further out, so a front face that misses the drawing can still pass the silhouette check.
    import json, os
    cnt = {}
    for p in face:
        for k in p.edge_keys: cnt[k] = cnt.get(k, 0) + 1
    cf = o.data.attributes['front'].data; cc = set()
    for p in o.data.polygons:
        if cf[p.index].value: cc.update(p.edge_keys)
    json.dump({'edge': [[list(me.vertices[a].co), list(me.vertices[b].co)] for (a, b), n in cnt.items() if n == 1], 'cage': [[list(o.data.vertices[a].co), list(o.data.vertices[b].co)] for a, b in cc]}, open(os.path.join(argv[3], 'face_front_outline.json'), 'w'))
    for m, v in zip(o.modifiers, shown): m.show_viewport = v
    o = None

if o and o.modifiers and o.modifiers[0].type == 'SUBSURF':
    shown = [m.show_viewport for m in o.modifiers]
    for i, m in enumerate(o.modifiers): m.show_viewport = i == 0
    me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    face = [p for p in me.polygons if all(abs(me.vertices[i].co.y) < 1e-4 for i in p.vertices)]      # the front face of a closed cage lies on the origin plane; a sheet is all front face
    up = sum(1 for p in face if p.normal.y > 0) * 2 > len(face); bad = [p for p in face if (p.normal.y > 0) != up]; me = type('M', (), {'polygons': face})
    print('CHECK front: %d of %d subdivided faces folded over%s' % (len(bad), len(me.polygons), ''.join(' (%.1f, %.1f)' % (p.center.x, p.center.z) for p in bad[:6])))
    for m, v in zip(o.modifiers, shown): m.show_viewport = v
bpy.ops.wm.save_as_mainfile(filepath=argv[4])
