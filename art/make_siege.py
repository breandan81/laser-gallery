#!/usr/bin/env python3
"""Key and size Siege Breaker's raw art (art/raw/siege) into static/art/siege.
  python art/make_siege.py [--preview PNG]"""
import argparse
import pathlib
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from key import key, trim_box  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW, OUT = ROOT / 'art/raw/siege', ROOT / 'static/art/siege'
SPRITES = {'thug_aim': 420, 'thug_aim2': 420, 'thug_hit': 420, 'boss': 520, 'hostage_f': 420, 'hostage_f2': 420,
           'hostage_m': 420, 'barrel': 260, 'crates': 320}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--preview')
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    for f in RAW.glob('bg_*.jpg'):
        cv2.imwrite(str(OUT / f.name), cv2.resize(cv2.imread(str(f)), (1600, 900), interpolation=cv2.INTER_AREA),
                    [cv2.IMWRITE_JPEG_QUALITY, 85])
    tiles = []
    for name, height in SPRITES.items():
        rgba = key(cv2.imread(str(RAW / f'{name}.jpg')))
        x0, y0, x1, y1 = trim_box(rgba)
        rgba = rgba[y0:y1, x0:x1]
        f = height / rgba.shape[0]
        rgba = cv2.resize(rgba, (round(rgba.shape[1] * f), height), interpolation=cv2.INTER_AREA)
        cv2.imwrite(str(OUT / f'{name}.png'), rgba)
        tiles.append(rgba)
    if a.preview:  # on a grey checker, to see the keying
        h = 300
        row = []
        for t in tiles:
            t = cv2.resize(t, (round(t.shape[1] * h / t.shape[0]), h))
            yy, xx = np.indices(t.shape[:2])
            bg = np.where(((yy // 16 + xx // 16) % 2)[..., None] == 0, 90, 140).astype(np.float32) * np.ones(3)
            al = t[..., 3:] / 255
            row.append((t[..., :3] * al + bg * (1 - al)).astype(np.uint8))
        cv2.imwrite(a.preview, np.hstack(row))
    print('ok')


if __name__ == '__main__':
    main()
