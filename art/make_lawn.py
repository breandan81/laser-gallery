#!/usr/bin/env python3
"""Pea Brains' game art from art/raw/lawn (lawn_art.py) into static/art/lawn/: the zombies' frames
cut from their clips by make_photo_chars.py's machinery (same CHAR.json + N.webp layout, magenta
screen instead of green), the pea, splats, and the backyard.
The fall clips came with the video model's own pea bonking them: saturated yellow-green is cut out
and only the figure (the biggest blob) kept, as the game throws its own peas.
  python art/make_lawn.py [CHAR ...] [--preview DIR]"""
import argparse
import pathlib
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import make_photo_chars as mpc  # noqa: E402
from key import key, trim_box  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW, OUT = ROOT / 'art/raw/lawn', ROOT / 'static/art/lawn'
CHARS = {  # anim: (mode, clip, t0, t1, tall); the walks end before the feet stride out of frame
    'walker': {'walk': ('track', RAW / 'walker_walk.mp4', 0, 3.6, 1), 'fall': ('fixed', RAW / 'walker_fall.mp4', 0, 4, 1)},
    'runner': {'walk': ('track', RAW / 'runner_walk.mp4', 0, 5, 1), 'fall': ('fixed', RAW / 'runner_fall.mp4', 0, 4, 1)},
    'brute': {'walk': ('track', RAW / 'brute_walk.mp4', 0, 4.2, 1), 'fall': ('fixed', RAW / 'brute_fall.mp4', 0, 4, 1)},
}


def cut(f, name):
    k = key(f, 'magenta')
    hsv = cv2.cvtColor(f, cv2.COLOR_BGR2HSV)
    pea = (hsv[..., 0] > 25) & (hsv[..., 0] < 50) & (hsv[..., 1] > 110) & (hsv[..., 2] > 70)
    pea = cv2.dilate(pea.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    k[pea, 3] = 0
    b, g, r = [c.astype(int) for c in cv2.split(f)]
    k[np.minimum(r, b) - g > 45, 3] = 0  # magenta glow on the floor round the feet
    n, lab, stats, _ = cv2.connectedComponentsWithStats((k[..., 3] > 60).astype(np.uint8))
    if n > 2:  # keep the figure: the biggest blob, plus any blob nearly as big (a flung arm stays)
        areas = stats[1:, cv2.CC_STAT_AREA]
        keep = np.flatnonzero(areas >= 0.15 * areas.max()) + 1
        k[~np.isin(lab, keep) & (lab > 0), 3] = 0
    return k


def effects():
    """The pea, and a green splat (on a zombie, or squashed flat on the grass)."""
    rgba = key(cv2.imread(str(RAW / 'pea.jpg')))
    x0, y0, x1, y1 = trim_box(rgba)
    cv2.imwrite(str(OUT / 'pea.png'), cv2.resize(rgba[y0:y1, x0:x1], (96, 96), interpolation=cv2.INTER_AREA))
    n, rng = 256, np.random.default_rng(7)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    ang, r = np.arctan2(yy - n / 2, xx - n / 2), np.hypot(xx - n / 2, yy - n / 2) / (n / 2)
    edge = 0.55 + sum(rng.uniform(0.04, 0.12) * np.cos(k * ang + rng.uniform(0, 6.3)) for k in (3, 5, 7, 11))
    a = np.clip((edge - r) * 12, 0, 1)
    for _ in range(9):  # droplets flung out
        t, d, s = rng.uniform(0, 6.3), rng.uniform(0.7, 0.92), rng.uniform(0.04, 0.08)
        a = np.maximum(a, np.clip((s - np.hypot(xx / (n / 2) - 1 - d * np.cos(t), yy / (n / 2) - 1 - d * np.sin(t))) * 40, 0, 1))
    shade = np.clip(1 - r * 0.5, 0, 1)[..., None]
    col = np.array((40, 200, 120), np.float32) * shade + np.array((150, 255, 210), np.float32) * (1 - shade) * 0.3
    cv2.imwrite(str(OUT / 'splat.png'), np.dstack([col, a[..., None] * 255]).astype(np.uint8))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('chars', nargs='*')
    ap.add_argument('--preview')
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    mpc.OUT, mpc.CHARS, mpc.GUN, mpc.cut = OUT, CHARS, {}, cut  # (build() reads these module globals)
    if not a.chars:
        effects()
        bg = cv2.resize(cv2.imread(str(RAW / 'bg_lawn.jpg')), (1600, 900), interpolation=cv2.INTER_AREA)
        cv2.imwrite(str(OUT / 'bg.jpg'), bg, [cv2.IMWRITE_JPEG_QUALITY, 85])
    for name in a.chars or CHARS:
        mpc.build(name, a.preview)


if __name__ == '__main__':
    main()
