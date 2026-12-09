#!/usr/bin/env python3
"""Cut a sprite out of a flat magenta (or, with screen='green', green-screen) background (generated art) into a trimmed RGBA PNG.
  python art/key.py IN OUT.png [--height PX]                one sprite
  python art/key.py IN OUT.png --frames 4 [--height PX]     a 1-row sprite sheet ->
      OUT-0.png .. OUT-3.png, all on one shared canvas so the animation doesn't wobble
The background colour is measured from the image border, so off-magenta pinks work too."""
import argparse

import cv2
import numpy as np


def magentaness(img):
    b, g, r = [c.astype(np.float32) for c in cv2.split(img)]
    return np.minimum(r, b) - g


def greenness(img):
    b, g, r = [c.astype(np.float32) for c in cv2.split(img)]
    return g - np.maximum(r, b)


def key(img, screen='magenta'):
    m = greenness(img) if screen == 'green' else magentaness(img)
    border = np.concatenate([m[:4].ravel(), m[-4:].ravel(), m[:, :4].ravel(), m[:, -4:].ravel()])
    bg = float(np.median(border))
    if bg < 40:
        raise SystemExit(f'background does not look {screen} (border {screen}ness {bg:.0f})')
    lo, hi = 0.35 * bg, 0.75 * bg  # below lo: opaque subject; above hi: background
    alpha = np.clip((hi - m) / (hi - lo), 0, 1)
    # despill: edge pixels keep the screen's cast; pull it back toward the other channels
    out = img.astype(np.float32)
    spill = np.clip(m, 0, None) * (1 - alpha)
    if screen == 'green':
        out[..., 1] -= np.clip(m, 0, None)  # green never exceeds the larger of red/blue
    else:
        out[..., 0] -= spill
        out[..., 2] -= spill
    rgba = np.dstack([np.clip(out, 0, 255), alpha * 255]).astype(np.uint8)
    # drop specks: keep only reasonably large opaque regions
    solid = (alpha > 0.5).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(solid, connectivity=8)
    keep = np.zeros(n, bool)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] >= max(200, solid.sum() * 0.002)
    near = cv2.dilate(keep[labels].astype(np.uint8), np.ones((5, 5), np.uint8))
    rgba[..., 3] = (rgba[..., 3] * near).astype(np.uint8)
    return rgba


def key_chroma(img, keep_small=False):
    """Green screen, robust to an unevenly lit, darker or teal-tinted green and to green inside the
    subject. Background = green or teal by hue, or green dominating relative to brightness (so
    shadowed and vignetted green still counts). Pockets of backdrop between arms and legs go too,
    but one whose colour differs from the backdrop stays. keep_small: small enclosed patches stay
    whatever their colour (green leaves on a shirt as bright as the screen; costs specks of green
    in tight gaps, so only for subjects wearing green)."""
    b, g, r = [c.astype(np.float32) for c in cv2.split(img)]
    ratio = (g - np.maximum(r, b)) / (g + 8)
    border = np.concatenate([ratio[:4].ravel(), ratio[-4:].ravel(), ratio[:, :4].ravel(), ratio[:, -4:].ravel()])
    bg = float(np.median(border))
    if bg < 0.12:
        raise SystemExit(f'background does not look green (border ratio {bg:.2f})')
    lo, hi = 0.3 * bg, 0.6 * bg
    a_ratio = np.clip((hi - ratio) / (hi - lo), 0, 1)
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV).astype(np.float32)
    hue, sat, val = hsv[..., 0], hsv[..., 1] / 255, hsv[..., 2] / 255
    greenish = np.clip(np.minimum(hue - 33, 99 - hue) / 4, 0, 1) * np.clip((sat - 0.18) / 0.12, 0, 1) * (val > 0.12)
    alpha = np.minimum(a_ratio, 1 - greenish)
    # enclosed backdrop-coloured pockets stay background; other enclosed green is the subject's
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
    bgm = (alpha < 0.5).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(bgm, connectivity=4)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    ref_px = lab[(bgm > 0) & np.isin(labels, edge[edge > 0])]
    ref = np.median(ref_px, axis=0) if len(ref_px) else None
    h, w = bgm.shape
    for i in range(1, n):
        if i in edge or ref is None:
            continue
        comp = labels == i
        if (keep_small and stats[i, cv2.CC_STAT_AREA] < 0.004 * h * w) or np.linalg.norm(np.median(lab[comp], axis=0) - ref) > 35:
            alpha[comp] = 1
    return _finish(img, alpha)


def key_screen_colour(img):
    """Green screen behind a subject who wears green (the Hawaiian shirt is the screen's hue): only
    colours close to the screen's own, measured at the border, go. Distance is mostly in colour (Lab
    a/b), only a little in lightness, so the screen's shadows still key out; the shirt's green is far
    less saturated than the screen's and stays."""
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)
    border = np.concatenate([lab[:6].reshape(-1, 3), lab[-6:].reshape(-1, 3), lab[:, :6].reshape(-1, 3), lab[:, -6:].reshape(-1, 3)])
    ref = np.median(border, axis=0)
    d = np.sqrt(((lab[..., 0] - ref[0]) * 0.25) ** 2 + (lab[..., 1] - ref[1]) ** 2 + (lab[..., 2] - ref[2]) ** 2)
    alpha = np.clip((d - 16) / 18, 0, 1)
    return _finish(img, alpha)


def _finish(img, alpha):
    """Despill the see-through edges, and drop specks that aren't attached to the subject."""
    b, g, r = [c.astype(np.float32) for c in cv2.split(img)]
    out = img.astype(np.float32)
    soft = alpha < 0.98  # see-through edges and haze: no green cast, and mostly grey
    out[..., 1] = np.where(soft, np.minimum(g, np.maximum(r, b) + 4), g)
    grey = out.mean(axis=2, keepdims=True)
    mix = np.where(alpha < 0.9, 0.6, 0)[..., None]
    out = out * (1 - mix) + grey * mix
    rgba = np.dstack([np.clip(out, 0, 255), alpha * 255]).astype(np.uint8)
    solid = (alpha > 0.5).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(solid, connectivity=8)
    keep = np.zeros(n, bool)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] >= max(150, solid.sum() * 0.002)
    near = cv2.dilate(keep[labels].astype(np.uint8), np.ones((5, 5), np.uint8))
    rgba[..., 3] = (rgba[..., 3] * near).astype(np.uint8)
    return rgba


def trim_box(rgba):
    ys, xs = np.where(rgba[..., 3] > 8)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def scale(rgba, height):
    if not height:
        return rgba
    f = height / rgba.shape[0]
    return cv2.resize(rgba, (max(1, round(rgba.shape[1] * f)), height), interpolation=cv2.INTER_AREA)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('out')
    ap.add_argument('--frames', type=int, default=1)
    ap.add_argument('--height', type=int, default=0, help='output height in px (keeps aspect)')
    a = ap.parse_args()
    rgba = key(cv2.imread(a.src))
    if a.frames == 1:
        x0, y0, x1, y1 = trim_box(rgba)
        cv2.imwrite(a.out, scale(rgba[y0:y1, x0:x1], a.height))
        print(a.out)
        return
    # sheet: split into equal columns, then crop every frame to one shared box (union of
    # per-frame boxes, relative to each column) so frames line up when played back
    w = rgba.shape[1] // a.frames
    cols = [rgba[:, i * w:(i + 1) * w] for i in range(a.frames)]
    boxes = [trim_box(c) for c in cols]
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
    stem = a.out[:-4]
    for i, c in enumerate(cols):
        path = f'{stem}-{i}.png'
        cv2.imwrite(path, scale(c[y0:y1, x0:x1], a.height))
        print(path)


if __name__ == '__main__':
    main()
