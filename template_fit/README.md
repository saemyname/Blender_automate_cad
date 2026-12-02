# template_fit

Builds an eyewear frame from a three-view outline drawing (front, top, side). The front cage uses Mirror and Subdivision only, so it can be edited straight away. Acetate frames only.

## Use

Web app, from the repository root:

```bash
python3 -m http.server 8791
```

Command line (needs Blender; `pdftocairo` for PDF input):

```bash
sh make.sh data/variants/frame-a-sheet.svg frame-a
```

Writes `data/results/<name>.blend`, `.glb`, `<name>-final/*.obj` and `docs/shape-<name>.png`.

The web app shows the four samples from these files and builds only what is uploaded. After rebuilding a sample, run `node tools/samples.mjs` to refresh its check numbers (`data/results/<name>-check.json`).

Blender add-on: install `addon/frame_cage_import.zip`, then File → Import → Eyewear Frame Cage (.json). Rebuild the zip with `sh addon/pack.sh`.

## Results: Frame A to D

Distance between the built outline and the drawing, mm, 90th percentile / max.

| | A | B | C | D |
|---|---|---|---|---|
| Front, front view | 0.09 / 0.61 | 0.04 / 0.29 | 0.12 / 0.46 | 0.10 / 0.62 |
| Front, top view | 0.42 / 2.08 | 0.47 / 1.85 | 0.49 / 1.82 | 0.49 / 2.15 |
| Front, side view | 0.70 / 1.00 | 0.74 / 1.76 | 0.29 / 1.25 | 0.23 / 1.14 |
| Temples, top view | 0.12 / 0.62 | 0.14 / 0.40 | 0.13 / 0.44 | 0.12 / 0.26 |
| Temples, side view | 0.14 / 0.83 | 0.13 / 0.93 | 0.14 / 1.12 | 0.15 / 0.93 |

No folded faces after Subdivision on any of the four. The top view's max is at the end piece, which the drawing shows as a step and the build makes as a slope.

![Frames](docs/frames.png)

## Samples

The four samples start from front-view pictures (`data/designs/*.png`).

```bash
python3 tools/trace.py data/designs/square.png data/designs/square.json 142   # picture -> outlines, at this width in mm
node tools/designsheet.mjs                                                    # outlines + data/designs/designs.json -> data/variants/*-sheet.svg
```

`trace.py` reads the outer outline and the lens openings from the picture. `designsheet.mjs` draws the top view and the temples from the numbers in `designs.json` (bend, thickness, lean, temple size) and works out the side view of the front from the other two. `finish` in `designs.json` sets the acetate's colour, how clear it is, and a tortoiseshell pattern; it travels in the sheet and the cage file to Blender and the web app.

## How

- **Front**: vertices in loops along the front view's outline and lens openings; bend and thickness from the top view. Right half only, plus Mirror.
- **Lean**: read from the side view and applied last, as an object rotation.
- **End piece**: one mesh with the front.
- **Lenses**: from the drawn outline. Mirror and Solidify.
- **Temples, hinges**: a template cage warped onto the drawing. No vertex added or removed. The template holds only temples, core wires, hinges and screws, all made by `tools/maketemplate.mjs` from numbers.
- **Check**: the built model, seen from the three views, measured against the drawing.

The web app runs the same code as the command line (`tools/engine.mjs`) and produces the same cage file. Its 3D view computes Mirror and Subdivision itself (`tools/subdiv.mjs`); against Blender's output the front differs by at most 0.06 mm.

## Layout

```
make.sh        drawing -> .blend, .glb, check picture
tools/         fit.mjs (drawing -> cage), engine.mjs, subdiv.mjs, check.mjs, PDF reading, trace.py, designsheet.mjs
blender/       cage -> Blender objects with modifiers
addon/         Blender importer for cage files
data/          template, designs (pictures and numbers), drawings (variants/), results
```

## Limits

- Nose pads and hinges are basic forms.
- The front's outer corner is squarer than drawn.
- The front seen from the side fits least well.
- The web app reads sheet SVG only; PDF input is command line only.
