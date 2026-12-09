#!/usr/bin/env python3
"""Siege Breaker's photoreal characters: frames cut from green-screen clips, keyed, scaled so every
animation of a character matches (a standing figure is HEIGHT px, feet on one anchor point), and
written to static/art/siege/photo/CHAR/N.webp with CHAR.json (frame lists per animation, canvas
size, anchor, and each frame's box on that canvas: frames are cropped to the figure and stored at
STORE x scale, so the TV can keep them all decoded — 518 full-canvas frames came to 354 MB unpacked,
and the onn re-decoded them on every draw at ~6 fps). Frames with a muzzle flash are never used: a small bright flash in the art could pass
for the laser (the game draws its own big soft flash).

How each animation's frames line up:
  fixed  the camera is still: one scale + anchor from the clip's first (standing) frame
  track  scale and anchor follow the figure frame by frame (undoes a slow camera zoom)
  run    the camera tracks a runner: anchor follows the figure, scale is set once for the clip
  python art/make_photo_chars.py [CHAR ...] [--preview DIR]"""
import argparse
import json
import pathlib
import shutil
import subprocess
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from key import key_chroma, key_screen_colour, trim_box  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW, IN, OUT = ROOT / 'art/raw/photo', ROOT / 'art/incoming', ROOT / 'static/art/siege/photo'
FPS = 12
HEIGHT = 440  # px of a standing figure (the canvas units in CHAR.json)
STORE = 0.6   # frames are saved at this scale (a standing figure ~264 px: plenty for how big they're drawn)

GUN = {'thug1': 'thug_fire', 'thug2': 'thug2_fire', 'thug3': 'thug3_fire', 'boss': 'boss_fire'}
# anim: (mode, clip, t0, t1, tall) — tall: bbox height / standing height (raised hands add some)
CHARS = {
    'thug1': {'fall': ('fixed', RAW / 'thug_fall1.mp4', 0, 2.6, 1)},
    'thug2': {'fall': ('fixed', RAW / 'thug2_fall.mp4', 0, 2.4, 1)},
    'thug3': {'fall': ('fixed', RAW / 'thug3_fall.mp4', 0, 2.4, 1)},
    'boss': {'flinch': ('track', RAW / 'boss_flinch.mp4', 0, 1.6, 1), 'fall': ('fixed', RAW / 'boss_fall.mp4', 0, 3.4, 1)},
    'hostage_f': {'run': ('run', IN / 'hostage_f/run.mp4', 2.4, 6, 1.1), 'scared': ('track', IN / 'hostage_f/scared.mp4', 2.5, 6, 1.1)},
    'hostage_f2': {'run': ('run', IN / 'hostage_f2/run.mp4', 2.6, 6, 1.1), 'scared': ('track', IN / 'hostage_f2/scared.mp4', 2.0, 6, 1.1)},
    'hostage_m': {'run': ('run', RAW / 'hostage_m_run.mp4', 0.8, 4, 1.1), 'scared': ('track', RAW / 'hostage_m_scared.mp4', 0.5, 4, 1.1),
                  'hurt': ('fixed', RAW / 'hostage_m_hurt.mp4', 0, 6, 1.1)},   # shot: drops, clutches his shin, "ow... sss..."
}


def read(clip, t0, t1):
    w, h = map(int, subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                                    'stream=width,height', '-of', 'csv=p=0', str(clip)],
                                   capture_output=True, text=True).stdout.strip().split(','))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(t0), '-to', str(t1), '-i', str(clip), '-vf', f'fps={FPS}',
                          '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'], capture_output=True, check=True).stdout
    return list(np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3))


def flash(img):  # a muzzle flash: a patch of near-white yellow
    b, g, r = [c.astype(int) for c in cv2.split(img)]
    return int(((r > 235) & (g > 200) & (b < 200)).sum())


def gun_anims(name):
    """idle = the longest stretch without a flash (with a frame of margin); fire = the recoil frames
    just after the first flash, flashes left out."""
    clip = RAW / f'{GUN[name]}.mp4'
    fs = read(clip, 0, 6)
    counts = [flash(f) for f in fs]  # skin and highlights count a little in every frame; a flash is far more
    hot = [i for i, c in enumerate(counts) if c > max(500, 5 * np.median(counts))]
    if not hot:
        raise SystemExit(f'{name}: no muzzle flash found in {clip.name}')
    before, after = (0, hot[0] - 1), (hot[-1] + 2, len(fs))
    lo, hi = max(before, after, key=lambda r: r[1] - r[0])
    fire = [i for i in range(hot[0], min(len(fs), hot[0] + int(0.6 * FPS))) if i not in hot]
    anims = {'idle': ('track', [fs[i] for i in range(lo, hi)], 1)}
    if len(fire) >= 2:  # (the boss's burst is all flash and smoke: he keeps his aiming loop)
        anims['fire'] = ('track', [fs[i] for i in fire], 1)
    return anims


GREEN_CLOTHES = {'hostage_m'}
SHADOWED = {('hostage_m', 'hurt')}  # lying on the floor he casts a shadow the exact-colour key keeps


def drop_floor_shadow(f, k):
    """Green under the figure is floor shadow (green above it may be his shirt): in each column,
    clear green-hued pixels below the lowest solid non-green one."""
    hsv = cv2.cvtColor(f, cv2.COLOR_BGR2HSV)
    green = (hsv[..., 0] > 33) & (hsv[..., 0] < 99) & (hsv[..., 1] > 46)
    body = ((k[..., 3] > 128) & ~green).astype(np.uint8)
    body = cv2.morphologyEx(body, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))  # specks in the shadow aren't body
    rows = np.arange(body.shape[0])[:, None]
    low = np.where(body.any(0), (body * rows).max(0), -1)
    k = k.copy()
    k[..., 3][green & (rows > low[None, :] + 2)] = 0
    return k  # his shirt is the screen's green: keyed on the screen's exact colour


def cut(f, name, anim=None):  # key, then drop faint smoke and haze (it keys to a see-through tint)
    k = key_screen_colour(f) if name in GREEN_CLOTHES else key_chroma(f)
    if (name, anim) in SHADOWED:
        k = drop_floor_shadow(f, k)
    k[..., 3] = (np.clip((k[..., 3] / 255 - 0.3) / 0.5, 0, 1) * 255).astype(np.uint8)
    return k


def smooth(xs, n=5):
    xs = np.asarray(xs, np.float64)
    pad = np.pad(xs, n // 2, mode='edge')
    return np.array([np.median(pad[i:i + n]) for i in range(len(xs))])


def place(mode, keyed, tall):
    """Per frame: (scale, anchor x, anchor y) in source pixels; the anchor is the feet's centre."""
    boxes = [trim_box(k) for k in keyed]
    hs = np.array([b[3] - b[1] for b in boxes], np.float64)
    bottoms = np.array([b[3] for b in boxes], np.float64)
    cx = []
    for k in keyed:
        a = k[..., 3].astype(np.float64)
        cx.append((a.sum(0) * np.arange(a.shape[1])).sum() / max(1, a.sum()))
    cx = np.array(cx)
    target = HEIGHT * tall
    if mode == 'fixed':
        return [(target / hs[0], cx[0], bottoms[0])] * len(keyed)
    if mode == 'track':
        return list(zip(target / smooth(hs, 7), smooth(cx), smooth(bottoms)))
    s = target / np.median(hs)  # run
    return [(s, x, y) for x, y in zip(smooth(cx, 3), smooth(bottoms, 5))]


def build(name, preview):
    anims = gun_anims(name) if name in GUN else {}
    for anim, (mode, clip, t0, t1, tall) in CHARS[name].items():
        anims[anim] = (mode, read(clip, t0, t1), tall)
    placed = {}
    for anim, (mode, fs, tall) in anims.items():
        keyed = [cut(f, name, anim) for f in fs]
        placed[anim] = list(zip(keyed, place(mode, keyed, tall)))
    # the canvas: every frame's box, relative to its anchor, at its scale
    x0 = y0 = 1e9
    x1 = y1 = -1e9
    for frames in placed.values():
        for k, (s, ax, ay) in frames:
            bx0, by0, bx1, by1 = trim_box(k)
            x0, y0 = min(x0, (bx0 - ax) * s), min(y0, (by0 - ay) * s)
            x1, y1 = max(x1, (bx1 - ax) * s), max(y1, (by1 - ay) * s)
    w, h = int(np.ceil(x1 - x0)), int(np.ceil(y1 - y0))
    meta = {'fps': FPS, 'w': w, 'h': h, 'stand': HEIGHT, 'anchorX': round(-x0), 'feetY': round(-y0), 'frames': {}, 'boxes': []}
    d = OUT / name
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    n, tiles = 0, []
    for anim, frames in placed.items():
        meta['frames'][anim] = []
        for k, (s, ax, ay) in frames:
            M = np.float32([[s, 0, -ax * s - x0], [0, s, -ay * s - y0]])
            out = cv2.warpAffine(k, M, (w, h), flags=cv2.INTER_AREA, borderValue=(0, 0, 0, 0))
            bx0, by0, bx1, by1 = trim_box(out)  # crop to the figure (+ a pixel), then shrink for storage
            bx0, by0, bx1, by1 = max(0, bx0 - 1), max(0, by0 - 1), min(w, bx1 + 1), min(h, by1 + 1)
            crop = out[by0:by1, bx0:bx1]
            small = cv2.resize(crop, (max(1, round(crop.shape[1] * STORE)), max(1, round(crop.shape[0] * STORE))),
                               interpolation=cv2.INTER_AREA)
            cv2.imwrite(str(d / f'{n}.webp'), small, [cv2.IMWRITE_WEBP_QUALITY, 85])
            meta['boxes'].append([int(bx0), int(by0), int(bx1 - bx0), int(by1 - by0)])
            meta['frames'][anim].append(n)
            if len(meta['frames'][anim]) % 4 == 1:
                tiles.append(out)
            n += 1
    (OUT / f'{name}.json').write_text(json.dumps(meta))
    print(name, f'{w}x{h}', {a: len(f) for a, f in meta['frames'].items()}, flush=True)
    if preview:
        th = 220
        row = []
        for t in tiles:
            t = cv2.resize(t, (round(t.shape[1] * th / t.shape[0]), th))
            yy, xx = np.indices(t.shape[:2])
            bg = np.where(((yy // 12 + xx // 12) % 2)[..., None] == 0, 90, 140).astype(np.float32) * np.ones(3)
            al = t[..., 3:] / 255
            row.append((t[..., :3] * al + bg * (1 - al)).astype(np.uint8))
        cv2.imwrite(str(pathlib.Path(preview) / f'chars_{name}.jpg'), np.hstack(row))


def props():
    """The photo props and backgrounds."""
    from key import key
    for name, hgt in (('barrel', 260), ('crates', 320)):
        rgba = key(cv2.imread(str(RAW / f'{name}.jpg')), 'green')
        bx0, by0, bx1, by1 = trim_box(rgba)
        rgba = rgba[by0:by1, bx0:bx1]
        rgba = cv2.resize(rgba, (round(rgba.shape[1] * hgt / rgba.shape[0]), hgt), interpolation=cv2.INTER_AREA)
        cv2.imwrite(str(OUT / f'{name}.png'), rgba)
    for bg in ('bg_lobby', 'bg_pool', 'bg_roof', 'bg_beach', 'bg_kitchen', 'bg_garage', 'bg_marina'):
        cv2.imwrite(str(OUT / f'{bg}.jpg'), cv2.resize(cv2.imread(str(RAW / f'{bg}.jpg')), (1600, 900),
                                                        interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 85])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('chars', nargs='*')
    ap.add_argument('--preview')
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    for old in list(OUT.glob('thug-*.webp')) + list(OUT.glob('thug.json')):  # the first photo test's layout
        old.unlink()
    if not a.chars:
        props()
    for name in a.chars or CHARS:
        build(name, a.preview)


if __name__ == '__main__':
    main()
