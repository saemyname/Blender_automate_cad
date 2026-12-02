"""Eyewear Frame Cage importer.

Opens a cage file (.json) made by the web page or make.sh as editable objects:
one object per part, with the cage as its mesh and Mirror / Subdivision / Solidify as live modifiers.

    File > Import > Eyewear Frame Cage (.json)
    3D Viewport > Sidebar (N) > Frame Cage
"""

bl_info = {
    "name": "Eyewear Frame Cage Import",
    "author": "Saetbyeol Kwon",
    "version": (1, 0, 0),
    "blender": (4, 0, 0),
    "location": "File > Import > Eyewear Frame Cage (.json); View3D > Sidebar > Frame Cage",
    "description": "Open a frame cage made from a three-view drawing, with its modifiers in place",
    "category": "Import-Export",
}

import json
import os

import bpy
from bpy.props import BoolProperty, StringProperty
from bpy_extras.io_utils import ImportHelper

from . import cadcage


def _frame_objects(context):
    """The parts of the frame the active object belongs to, or of every imported frame if nothing is active."""
    act = context.active_object
    if act is not None and act.get("cad_part"):
        cols = [c for c in act.users_collection]
        return [o for c in cols for o in c.objects if o.get("cad_part")]
    return [o for o in context.scene.objects if o.get("cad_part")]


class IMPORT_OT_frame_cage(bpy.types.Operator, ImportHelper):
    bl_idname = "import_scene.frame_cage"
    bl_label = "Import Frame Cage"
    bl_description = "Open a frame cage (.json) as objects with Mirror and Subdivision modifiers"
    bl_options = {"REGISTER", "UNDO"}

    filename_ext = ".json"
    filter_glob: StringProperty(default="*.json", options={"HIDDEN"})
    lean: BoolProperty(name="Lean the front", default=True,
                       description="Turn the front to the lean the side view shows (an object rotation; off leaves it standing as the front view draws it)")
    drawing: BoolProperty(name="Drawing lines", default=True,
                          description="Bring in the drawing's outlines as lines to model against (their own collection, not rendered)")
    millimetres: BoolProperty(name="Scene in millimetres", default=True,
                              description="Set the scene's unit scale so that one unit is one millimetre, as the cage is")

    def execute(self, context):
        try:
            with open(self.filepath) as f:
                parts = json.load(f)
            if not isinstance(parts, list) or not all(isinstance(p, dict) and "name" in p and "verts" in p for p in parts):
                raise ValueError("not a frame cage file")
        except Exception as e:  # noqa: BLE001
            self.report({"ERROR"}, "Could not read %s: %s" % (os.path.basename(self.filepath), e))
            return {"CANCELLED"}
        if self.millimetres:
            u = context.scene.unit_settings
            u.system = "METRIC"; u.scale_length = 0.001; u.length_unit = "MILLIMETERS"
        name = os.path.splitext(os.path.basename(self.filepath))[0]
        before = set(bpy.data.objects)
        made = cadcage.add(self.filepath, name, skip_reference=not self.drawing)
        new = [o for o in bpy.data.objects if o not in before]
        cadcage.lean(new, self.lean)
        for o in context.selected_objects:
            o.select_set(False)
        front = next((o for o in new if o.get("cad_part") == "face_front"), None)
        for o in new:
            if o.get("cad_part"):
                o.select_set(True)
        if front is not None:
            context.view_layer.objects.active = front
        self.report({"INFO"}, "%s: %d parts, %d cage vertices" % (name, len(made), sum(made.values())))
        return {"FINISHED"}


class OBJECT_OT_frame_cage_lean(bpy.types.Operator):
    bl_idname = "object.frame_cage_lean"
    bl_label = "Lean the Front"
    bl_description = "Turn the front (and its lenses and hinges) to the side view's lean, or stand it up again"
    bl_options = {"REGISTER", "UNDO"}

    on: BoolProperty(default=True)

    def execute(self, context):
        n = cadcage.lean(_frame_objects(context), self.on)
        if not n:
            self.report({"WARNING"}, "No imported frame part carries a lean")
            return {"CANCELLED"}
        return {"FINISHED"}


class VIEW3D_PT_frame_cage(bpy.types.Panel):
    bl_label = "Frame Cage"
    bl_idname = "VIEW3D_PT_frame_cage"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Frame Cage"

    def draw(self, context):
        col = self.layout.column(align=True)
        col.operator(IMPORT_OT_frame_cage.bl_idname, text="Import Cage (.json)", icon="IMPORT")
        parts = _frame_objects(context)
        if not parts:
            self.layout.label(text="No frame imported yet")
            return
        box = self.layout.box()
        box.label(text="Front")
        row = box.row(align=True)
        row.operator(OBJECT_OT_frame_cage_lean.bl_idname, text="Lean").on = True
        row.operator(OBJECT_OT_frame_cage_lean.bl_idname, text="Stand").on = False
        t = next((o.get("cad_tilt") for o in parts if o.get("cad_tilt") is not None), None)
        if t is not None:
            box.label(text="Side view lean: %.1f°" % (t[0] * 57.29578))
        self.layout.label(text="%d parts · %d cage vertices" % (len(parts), sum(len(o.data.vertices) for o in parts if o.type == "MESH")))


def _menu(self, context):
    self.layout.operator(IMPORT_OT_frame_cage.bl_idname, text="Eyewear Frame Cage (.json)")


_classes = (IMPORT_OT_frame_cage, OBJECT_OT_frame_cage_lean, VIEW3D_PT_frame_cage)


def register():
    for c in _classes:
        bpy.utils.register_class(c)
    bpy.types.TOPBAR_MT_file_import.append(_menu)


def unregister():
    bpy.types.TOPBAR_MT_file_import.remove(_menu)
    for c in reversed(_classes):
        bpy.utils.unregister_class(c)
