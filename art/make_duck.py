#!/usr/bin/env python3
"""Mallard sprites for Marsh Flight from the recoloured sheet (2 rows x 5, magenta background).
Each frame is keyed, then all frames are aligned on the duck's green head so the flap
animation doesn't wobble, and written to static/art/marsh/ with sprites.json.
  python art/make_duck.py [--preview PNG]"""
import argparse
import json
import pathlib
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from key import key  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / 'art/raw/mallard_sheet_edit.jpg'
OUT = ROOT / 'static/art/marsh'
ROWS, COLS = 2, 5
FLY = [0, 6, 1, 6]  # wings up, level, down, level (indices into the sheet, row-major)
HIT = 3             # wings flung up
HEIGHT = 220        # px of the tallest frame


def head_centre(rgba):
    b, g, r = [c.astype(int) for c in cv2.split(rgba[..., :3])]
    green = (g > r + 25) & (g > b + 10) & (rgba[..., 3] > 200)
    ys, xs = np.nonzero(green)
    return xs.mean(), ys.mean()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--preview')
    a = ap.parse_args()
    sheet = key(cv2.imread(str(SRC)))
    h, w = sheet.shape[0] // ROWS, sheet.shape[1] // COLS
    cells = [sheet[r * h:(r + 1) * h, c * w:(c + 1) * w] for r in range(ROWS) for c in range(COLS)]
    used = sorted(set(FLY + [HIT]))
    heads = {i: head_centre(cells[i]) for i in used}
    # bounding box of every used frame, relative to its head
    boxes = {}
    for i in used:
        ys, xs = np.nonzero(cells[i][..., 3] > 8)
        hx, hy = heads[i]
        boxes[i] = (xs.min() - hx, ys.min() - hy, xs.max() + 1 - hx, ys.max() + 1 - hy)
    x0, y0 = min(b[0] for b in boxes.values()), min(b[1] for b in boxes.values())
    x1, y1 = max(b[2] for b in boxes.values()), max(b[3] for b in boxes.values())
    cw, ch = int(np.ceil(x1 - x0)), int(np.ceil(y1 - y0))
    scale = HEIGHT / ch
    frames = {}
    for i in used:
        hx, hy = heads[i]
        M = np.float32([[1, 0, -(hx + x0)], [0, 1, -(hy + y0)]])  # head lands at the same spot in every frame
        canvas = cv2.warpAffine(cells[i], M, (cw, ch), flags=cv2.INTER_LINEAR, borderValue=(0, 0, 0, 0))
        frames[i] = cv2.resize(canvas, (round(cw * scale), HEIGHT), interpolation=cv2.INTER_AREA)
    for n, i in enumerate(FLY):
        cv2.imwrite(str(OUT / f'duck_fly-{n}.png'), frames[i])
    cv2.imwrite(str(OUT / 'duck_hit.png'), frames[HIT])
    (OUT / 'sprites.json').write_text(json.dumps({'duck_fly': len(FLY), 'duck_hit': True}) + '\n')
    print('frames', len(FLY), 'size', frames[FLY[0]].shape[1], 'x', HEIGHT)
    if a.preview:
        row = [cv2.cvtColor(frames[i], cv2.COLOR_BGRA2BGR) * (frames[i][..., 3:] / 255.0)
               + np.array([200, 150, 90]) * (1 - frames[i][..., 3:] / 255.0) for i in FLY + [HIT]]
        cv2.imwrite(a.preview, np.hstack(row).astype(np.uint8))


if __name__ == '__main__':
    main()
