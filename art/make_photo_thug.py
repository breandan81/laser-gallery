#!/usr/bin/env python3
"""Photo-test thug for Siege Breaker: frames cut from two generated green-screen clips
(art/raw/photo/thug_fire.mp4, thug_fall1.mp4), keyed, put on one shared canvas so he stays
anchored, and written to static/art/siege/photo/ with thug.json (frame lists, anchor, sizes).
Frames with a muzzle flash in them are left out: a small bright flash in the art could pass for
the laser; the game draws its own big soft flash instead. Also keys the photo props + background.
  python art/make_photo_thug.py [--preview PNG]"""
import argparse
import json
import pathlib
import subprocess
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from key import key, trim_box  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW, OUT = ROOT / 'art/raw/photo', ROOT / 'static/art/siege/photo'
FPS = 15
HEIGHT = 380  # px of a standing figure in the output frames


def frames(clip, t0, t1):
    w, h = map(int, subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                                    'stream=width,height', '-of', 'csv=p=0', str(clip)],
                                   capture_output=True, text=True).stdout.strip().split(','))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(t0), '-to', str(t1), '-i', str(clip), '-vf', f'fps={FPS}',
                          '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'], capture_output=True, check=True).stdout
    return list(np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3))


def flash(img):  # a muzzle flash: a patch of near-white yellow
    b, g, r = [c.astype(int) for c in cv2.split(img)]
    return int(((r > 235) & (g > 200) & (b < 200)).sum())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--preview')
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    fire = frames(RAW / 'thug_fire.mp4', 0, 4)
    fall = frames(RAW / 'thug_fall1.mp4', 0, 2.6)
    flashes = [flash(f) for f in fire]
    hot = [i for i, n in enumerate(flashes) if n > 40]
    # idle: the steady aiming after the last flash; fire: the recoil frames between the first flashes
    idle = list(range(hot[-1] + 1, len(fire)))
    shot = [i for i in range(hot[0], hot[0] + int(0.6 * FPS)) if i not in hot]
    clips = [('idle', [fire[i] for i in idle]), ('fire', [fire[i] for i in shot]), ('fall', fall)]

    def cut(f):  # key, then drop the faint gun smoke (it keys to a see-through tint)
        k = key(f, 'green')
        k[..., 3] = (np.clip((k[..., 3] / 255 - 0.35) / 0.5, 0, 1) * 255).astype(np.uint8)
        return k
    keyed = {name: [cut(f) for f in fs] for name, fs in clips}
    every = [k for fs in keyed.values() for k in fs]
    boxes = [trim_box(k) for k in every]
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
    sx0, sy0, sx1, sy1 = trim_box(keyed['idle'][0])          # the standing figure
    k = HEIGHT / (sy1 - sy0)
    meta = {'fps': FPS, 'w': round((x1 - x0) * k), 'h': round((y1 - y0) * k), 'stand': HEIGHT,
            'anchorX': round(((sx0 + sx1) / 2 - x0) * k), 'feetY': round((sy1 - y0) * k), 'frames': {}}
    n = 0
    for name, fs in keyed.items():
        meta['frames'][name] = []
        for f in fs:
            crop = cv2.resize(f[y0:y1, x0:x1], (meta['w'], meta['h']), interpolation=cv2.INTER_AREA)
            cv2.imwrite(str(OUT / f'thug-{n}.webp'), crop, [cv2.IMWRITE_WEBP_QUALITY, 88])
            meta['frames'][name].append(n)
            n += 1
    (OUT / 'thug.json').write_text(json.dumps(meta))
    for name, h in (('barrel', 260), ('crates', 320)):
        rgba = key(cv2.imread(str(RAW / f'{name}.jpg')), 'green')
        bx0, by0, bx1, by1 = trim_box(rgba)
        rgba = rgba[by0:by1, bx0:bx1]
        rgba = cv2.resize(rgba, (round(rgba.shape[1] * h / rgba.shape[0]), h), interpolation=cv2.INTER_AREA)
        cv2.imwrite(str(OUT / f'{name}.png'), rgba)
    cv2.imwrite(str(OUT / 'bg_lobby.jpg'), cv2.resize(cv2.imread(str(RAW / 'bg_lobby.jpg')), (1600, 900),
                                                       interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 85])
    print(f'{n} frames {meta["w"]}x{meta["h"]}', {k: len(v) for k, v in meta['frames'].items()},
          'flash frames:', hot)
    if a.preview:
        pick = [meta['frames']['idle'][0], *meta['frames']['fire'][::2], *meta['frames']['fall'][::3]]
        tiles = []
        for i in pick:
            t = cv2.imread(str(OUT / f'thug-{i}.webp'), cv2.IMREAD_UNCHANGED)
            yy, xx = np.indices(t.shape[:2])
            bg = np.where(((yy // 16 + xx // 16) % 2)[..., None] == 0, 90, 140).astype(np.float32) * np.ones(3)
            al = t[..., 3:] / 255
            tiles.append((t[..., :3] * al + bg * (1 - al)).astype(np.uint8))
        cv2.imwrite(a.preview, np.hstack(tiles))


if __name__ == '__main__':
    main()
