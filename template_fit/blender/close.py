import bpy, math
from mathutils import Euler, Vector
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        sp = area.spaces[0]; sp.shading.type = 'SOLID'; sp.shading.color_type = 'MATERIAL'; sp.shading.light = 'STUDIO'; sp.overlay.show_wireframes = WIRE; sp.overlay.wireframe_threshold = 1.0; sp.overlay.wireframe_opacity = 0.8
        sp.overlay.show_floor = False; sp.overlay.show_axis_x = False; sp.overlay.show_axis_y = False; sp.overlay.show_cursor = False
        r3 = sp.region_3d; r3.view_perspective = 'PERSP'; r3.view_rotation = Euler((math.radians(ROTX), 0, math.radians(ROTZ)), 'XYZ').to_quaternion(); r3.view_location = Vector(AT); r3.view_distance = DIST
for o in bpy.context.view_layer.objects: o.select_set(False)
