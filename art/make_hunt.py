#!/usr/bin/env python3
"""Cut the Deer Season sprites out of their magenta backgrounds (art/raw/hunt -> static/art/hunt).
  python art/make_hunt.py
Every pose keeps the same scale factor, so one buck is the same size in all of them. After changing
any of this, the pixel positions in static/hunt_model.js have to be redone (tests/hunt_rigs.cjs draws them)."""
import pathlib
import sys
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from key import key, trim_box  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW, OUT = ROOT / 'art/raw/hunt', ROOT / 'static/art/hunt'
SCALE = 0.72
SRC = {'deer_broadside': 'deer_broadside-1', 'hog_broadside': 'hog_broadside-2'}
DEER = 'broadside quarter_away quarter_to facing away graze alert walk bedded run down'.split()
HOG = 'broadside quarter_away quarter_to facing away root walk run down'.split()
SMALL = {'rabbit': 'sit feed stand run down'.split(), 'squirrel': 'sit ground climb run down'.split()}
KINDS = ['doe', 'button', 'shed', 'spike', 'fallow', 'axis']   # drawn from the buck, pose for pose


def one(name):
    rgba = key(cv2.imread(str(RAW / f'{SRC.get(name, name)}.jpg')))
    x0, y0, x1, y1 = trim_box(rgba)
    cut = rgba[y0:y1, x0:x1].copy()
    b, g, r = [cut[..., i].astype(np.int16) for i in range(3)]
    spill = np.clip(np.minimum(r, b) - g, 0, None)   # nothing on a deer or hog is pink: take it all out
    cut[..., 0], cut[..., 2] = b - spill, r - spill
    cut = cv2.resize(cut, None, fx=SCALE, fy=SCALE, interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(OUT / f'{name}.webp'), cut, [cv2.IMWRITE_WEBP_QUALITY, 88])
    return name, (cut[..., 3] > 128).astype(np.uint8)


def body(mask):
    """The silhouette without antlers, ears and tail wisps, which differ from animal to animal."""
    big = cv2.copyMakeBorder(mask, 40, 40, 40, 40, cv2.BORDER_CONSTANT)
    return cv2.morphologyEx(big, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21)))


def fit(buck, other):
    """(k, dx, dy, overlap): a point p on the buck's sprite is at p * k + d on the other animal's."""
    a, b = body(buck), body(other)
    ya, xa = np.nonzero(a)
    best = (0, 1, 0, 0)

    def score(k, dx, dy):
        M = np.float32([[k, 0, dx + 40 - 40 * k], [0, k, dy + 40 - 40 * k]])
        w = cv2.warpAffine(a, M, (b.shape[1], b.shape[0]), flags=cv2.INTER_NEAREST)
        # (union counts what falls outside the frame too)
        inter = int((w & b).sum())
        return inter / (len(xa) * k * k + int(b.sum()) - inter)
    # start with the centres of mass and sizes matched, then walk uphill in ever smaller steps
    yb, xb = np.nonzero(b)
    k0 = (len(xb) / len(xa)) ** 0.5
    c = [k0, xb.mean() - 40 - (xa.mean() - 40) * k0, yb.mean() - 40 - (ya.mean() - 40) * k0]
    s = score(*c)
    for step in (16, 8, 4, 2, 1):
        moved = True
        while moved:
            moved = False
            for d in ((step / 400, 0, 0), (-step / 400, 0, 0), (0, step, 0), (0, -step, 0), (0, 0, step), (0, 0, -step)):
                # (scaling about the body's middle, not the corner)
                t = [c[0] + d[0], c[1] + d[1] - d[0] * (xa.mean() - 40), c[2] + d[2] - d[0] * (ya.mean() - 40)]
                v = score(*t)
                if v > s + 1e-5:
                    c, s, moved = t, v, True
    return [round(c[0], 4), round(c[1], 1), round(c[2], 1)], s


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    names = [f'{a}_{p}' for a in ['deer'] + KINDS for p in DEER] + [f'hog_{p}' for p in HOG] + [f'{k}_{p}' for k, ps in SMALL.items() for p in ps]
    with ThreadPoolExecutor(6) as ex:
        masks = dict(ex.map(one, names))
        jobs = [(k, p) for k in KINDS for p in DEER]
        fits = list(ex.map(lambda j: fit(masks[f'deer_{j[1]}'], masks[f'{j[0]}_{j[1]}']), jobs))
    place = {}
    for (k, p), (f, overlap) in zip(jobs, fits):
        place.setdefault(k, {})[p] = f
        print(f'{k}_{p}: scale {f[0]:.3f}  overlap {overlap:.2f}' + ('   <-- CHECK' if overlap < 0.85 else ''))
    lines = [f"  {k}: {{ " + ', '.join(f'{p}: [{f[0]}, {f[1]}, {f[2]}]' for p, f in ps.items()) + ' },' for k, ps in place.items()]
    (ROOT / 'static/hunt_place.js').write_text(
        "// Written by art/make_hunt.py: where the buck's sprite sits on each other deer's, pose by pose.\n"
        "// A point p on the buck is at p * k + (dx, dy): [k, dx, dy].\n'use strict';\nconst HUNT_PLACE = {\n"
        + '\n'.join(lines) + "\n};\nif (typeof module !== 'undefined') module.exports = { HUNT_PLACE };\n")
    for out, src in (('bg_woods', 'bg_woods-2'), ('bg_field', 'bg_field-1'), ('bg_small', 'bg_small-1')):
        cv2.imwrite(str(OUT / f'{out}.jpg'), cv2.imread(str(RAW / f'{src}.jpg')), [cv2.IMWRITE_JPEG_QUALITY, 88])
