# Blender_automate_cad

Builds eyewear frames for Blender from three-view outline drawings.

![Four frames](template_fit/docs/frames.png)

- **Web app** (`index.html`, `app/`): drop a drawing sheet, get the 3D frame, its distance to the drawing, and a cage file. Runs entirely in the browser.
- **Blender add-on** (`template_fit/addon/frame_cage_import.zip`): opens the cage file as objects with Mirror and Subdivision modifiers.
- **Command line** (`template_fit/make.sh`): the same build, writing `.blend`, `.glb` and OBJ files.

## Run

```bash
python3 -m http.server 8791
```

Open http://localhost:8791/.

Details: [template_fit/README.md](template_fit/README.md).
