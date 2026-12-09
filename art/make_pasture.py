#!/usr/bin/env python3
"""Pasture Patrol's game art from art/raw/pasture (pasture_art.py): keys the sprites off magenta,
trims and sizes them, writes static/art/pasture/. Cows share one height so their poses line up
(feet at the bottom edge); the lifted cow keeps its size relative to the standing one."""
import pathlib
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from key import key, trim_box  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW, OUT = ROOT / 'art/raw/pasture', ROOT / 'static/art/pasture'
SPRITES = {  # name: (source, size: ('h', px) or ('w', px))
    'cow_stand': ('cow_stand', ('h', 240)),
    'cow_graze': ('cow_graze-1', ('h', 240)),
    'cow_lifted': ('cow_lifted-1', ('h', 270)),
    'bison_stand': ('bison_stand', ('h', 240)),
    'bison_graze': ('bison_graze-1', ('h', 240)),
    'bison_lifted': ('bison_lifted-1', ('h', 270)),
    'ufo_saucer': ('ufo_saucer', ('w', 420)),
    'ufo_scout': ('ufo_scout', ('w', 380)),
    'ufo_mother': ('ufo_mother', ('w', 760)),
}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (src, (side, px)) in SPRITES.items():
        rgba = key(cv2.imread(str(RAW / f'{src}.jpg')))
        x0, y0, x1, y1 = trim_box(rgba)
        rgba = rgba[y0:y1, x0:x1]
        f = px / (rgba.shape[0] if side == 'h' else rgba.shape[1])
        rgba = cv2.resize(rgba, (round(rgba.shape[1] * f), round(rgba.shape[0] * f)), interpolation=cv2.INTER_AREA)
        cv2.imwrite(str(OUT / f'{name}.png'), rgba)
        print(name, rgba.shape[1], 'x', rgba.shape[0])
    glows()
    bg = cv2.resize(cv2.imread(str(RAW / 'bg_meadow.jpg')), (1600, 900), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(OUT / 'bg.jpg'), bg, [cv2.IMWRITE_JPEG_QUALITY, 85])


def glows():
    """Drawn effects as images, so the server's copy of the picture (render.py) matches the page's
    exactly: the tractor beam (a soft cone, wide at the bottom), an explosion and a laser zap."""
    h, w = 512, 256
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    v = yy / (h - 1)
    half = 0.18 + 0.32 * v                                   # cone half-width, fraction of w
    edge = np.clip(1 - np.abs(xx / (w - 1) - 0.5) / half, 0, 1) ** 0.7
    a = edge * (0.35 + 0.65 * (1 - v) ** 0.5) * np.clip(v / 0.04, 0, 1)
    rgba = np.dstack([np.full((h, w), c, np.float32) for c in (170, 255, 150)] + [a * 255])  # BGR + alpha
    cv2.imwrite(str(OUT / 'beam.png'), rgba.astype(np.uint8))
    for name, inner, outer in (('boom', (190, 240, 255), (40, 120, 255)), ('zap', (255, 255, 200), (255, 200, 60))):
        n = 256
        yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
        r = np.hypot(xx - n / 2 + 0.5, yy - n / 2 + 0.5) / (n / 2)
        k = np.clip(1 - r, 0, 1)
        mix = np.clip(r * 1.6, 0, 1)[..., None]
        col = np.array(inner, np.float32) * (1 - mix) + np.array(outer, np.float32) * mix
        cv2.imwrite(str(OUT / f'{name}.png'), np.dstack([col, (k ** 1.6 * 255)[..., None]]).astype(np.uint8))


if __name__ == '__main__':
    main()
