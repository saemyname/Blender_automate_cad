"""Traces a front-view picture of a frame (white background) into outlines, in millimetres.

    python3 tools/trace.py <picture.png> <out.json> <width mm>

Writes the outer outline, the two lens openings and the two lenses (the openings, 0.6 mm larger all round: a lens sits in a groove).
The right half of the picture is used and mirrored, so the outlines are exactly symmetric. x = 0 is the centre line, y = 0 the middle
of the lens openings' height. Needs numpy, Pillow, scipy and scikit-image.
"""
import json, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage import measure

src, out, width = sys.argv[1], sys.argv[2], float(sys.argv[3])
a = np.asarray(Image.open(src).convert('RGB')).astype(int)
mask = (255 - a).max(axis=2) >= 24                                   # anything that is not the white background
mask = ndi.binary_closing(mask, iterations=2)                         # a highlight line on a glossy rim is not a gap
xs = np.where(mask.any(axis=0))[0]; cx = (xs[0] + xs[-1] + 1) / 2; half = int(min(cx, mask.shape[1] - cx))
right = mask[:, int(round(cx)):int(round(cx)) + half]; mask = np.concatenate([right[:, ::-1], right], axis=1)
# holes: the two lens openings stay, anything smaller (a reflection, a see-through hinge) is filled
lab, n = ndi.label(~mask); edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
inner = sorted(((lab == i).sum(), i) for i in range(1, n + 1) if i not in edge)
keep = [i for _, i in inner[-2:]]; holes = np.isin(lab, keep); solid = ~np.isin(lab, list(edge)); frame = solid & ~holes
mm = width / (np.ptp(np.where(solid.any(axis=0))[0]) + 1)
ys = np.where(holes.any(axis=1))[0]; cy = (ys[0] + ys[-1] + 1) / 2; cxs = solid.shape[1] / 2

def loops(m, count):
    f = ndi.gaussian_filter(np.pad(m, 4).astype(float), 1.6)         # sub-pixel, and free of pixel steps
    cs = sorted(measure.find_contours(f, 0.5), key=len, reverse=True)[:count]; res = []
    for c in cs:
        p = np.stack([(c[:, 1] - 4 + 0.5 - cxs) * mm, -(c[:, 0] - 4 + 0.5 - cy) * mm], axis=1)
        d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))]); t = np.arange(0, d[-1], 0.2)   # one point every 0.2 mm
        res.append([[round(float(np.interp(v, d, p[:, 0])), 3), round(float(np.interp(v, d, p[:, 1])), 3)] for v in t])
    return sorted(res, key=lambda L: sum(q[0] for q in L))

grow = ndi.distance_transform_edt(~holes) <= 0.6 / mm
data = {'width': width, 'outer': loops(solid, 1), 'holes': loops(holes, 2), 'lenses': loops(grow, 2)}
json.dump(data, open(out, 'w'))
b = np.array(data['outer'][0]); h = np.array(data['holes'][1])
print('%s: %.1f x %.1f mm; lens opening %.1f x %.1f, bridge %.1f; %d small holes filled' % (out, np.ptp(b[:, 0]), np.ptp(b[:, 1]), np.ptp(h[:, 0]), np.ptp(h[:, 1]), 2 * h[:, 0].min(), len(inner) - 2))
