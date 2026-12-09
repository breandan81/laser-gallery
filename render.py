"""Renders a page's display list (static/dlist.js) into a small picture of what the screen shows, for
predict.py. The images are the same files the page draws (served from static/), so sprites come out
as they really look; shapes the list only gives as boxes or circles are drawn as such (a little bigger
and brighter than the page drew them, which is the safe side for shot detection).

Rendered at 3x the prediction grid and max-pooled down to it, so small bright things keep their
brightness instead of being averaged away."""
import collections
import pathlib
import re

import cv2
import numpy as np

from predict import GRID_H, GRID_W

POOL = 3
RW, RH = GRID_W * POOL, GRID_H * POOL
NAMED = {'white': (255, 255, 255, 1), 'black': (0, 0, 0, 1), 'transparent': (0, 0, 0, 0), 'red': (255, 0, 0, 1)}


def parse_color(c):
    """CSS colour (or a gradient's list of stops: its brightest) -> (r, g, b, alpha 0..1)."""
    if isinstance(c, list):
        cols = [parse_color(x) for x in c] or [(255, 255, 255, 1)]
        best = max(cols, key=lambda x: x[0] + x[1] + x[2])
        return best[:3] + (max(x[3] for x in cols),)
    c = (c or '').strip().lower()
    if c.startswith('#'):
        h = c[1:]
        if len(h) in (3, 4):
            h = ''.join(ch * 2 for ch in h)
        v = [int(h[i:i + 2], 16) for i in range(0, len(h), 2)]
        return (v[0], v[1], v[2], v[3] / 255 if len(v) > 3 else 1.0)
    m = re.match(r'rgba?\(([^)]*)\)', c)
    if m:
        parts = [p.strip() for p in re.split(r'[,/ ]+', m.group(1)) if p.strip()]
        rgb = [float(p) for p in parts[:3]]
        a = float(parts[3]) if len(parts) > 3 else 1.0
        return (rgb[0], rgb[1], rgb[2], a)
    return NAMED.get(c, (255, 255, 255, 1))  # unknown: assume bright (the safe side)


class Renderer:
    def __init__(self, static_dir):
        self.static = pathlib.Path(static_dir)
        self.images = {}  # src -> list of mip levels (float32 RGB, float32 alpha), level 0 = full size
        # warped images by (src, where, source rect, clip): the background and still sprites are the
        # same from frame to frame, and warping is most of the work
        self.warps = collections.OrderedDict()

    def image(self, src):
        if src in self.images:
            return self.images[src]
        levels = None
        path = src.split('?')[0]
        if path.startswith('/static/'):
            im = cv2.imread(str(self.static / path[len('/static/'):]), cv2.IMREAD_UNCHANGED)
            if im is not None:
                if im.ndim == 2:
                    im = cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)
                rgb = cv2.cvtColor(im[..., :3], cv2.COLOR_BGR2RGB).astype(np.float32)
                alpha = im[..., 3].astype(np.float32) / 255 if im.shape[2] == 4 else np.ones(im.shape[:2], np.float32)
                levels = [(rgb, alpha)]
                while min(levels[-1][1].shape) > 8:
                    r, a = levels[-1]
                    size = (max(1, r.shape[1] // 2), max(1, r.shape[0] // 2))
                    levels.append((cv2.resize(r, size, interpolation=cv2.INTER_AREA), cv2.resize(a, size, interpolation=cv2.INTER_AREA)))
        self.images[src] = levels
        return levels

    def render(self, dl):
        """dl: {'w', 'h', 'ops'} -> (3, GRID_H, GRID_W) uint8 RGB planes."""
        s = RW / dl['w'], RH / dl['h']
        canvas = np.zeros((RH, RW, 3), np.float32)
        for op in dl['ops']:
            try:
                kind = op[0]
                if kind == 'i':
                    self.draw_image(canvas, op, s)
                elif kind == 'c':
                    self.draw_circle(canvas, op, s)
                elif kind == 'r':
                    self.draw_rect(canvas, op, s)
            except (ValueError, TypeError, IndexError, cv2.error):
                continue  # a malformed op: skip it
        small = np.clip(canvas, 0, 255).astype(np.uint8).reshape(GRID_H, POOL, GRID_W, POOL, 3).max(axis=(1, 3))
        return np.ascontiguousarray(small.transpose(2, 0, 1))

    @staticmethod
    def region(x0, y0, x1, y1, clip, s):
        """Integer canvas region for a box in page px, cut to the clip box and the canvas."""
        if clip:
            x0, y0, x1, y1 = max(x0, clip[0]), max(y0, clip[1]), min(x1, clip[2]), min(y1, clip[3])
        X0, Y0 = max(0, int(np.floor(x0 * s[0]))), max(0, int(np.floor(y0 * s[1])))
        X1, Y1 = min(RW, int(np.ceil(x1 * s[0]))), min(RH, int(np.ceil(y1 * s[1])))
        return (X0, Y0, X1, Y1) if X1 > X0 and Y1 > Y0 else None

    @staticmethod
    def blend(canvas, reg, rgb, alpha):
        X0, Y0, X1, Y1 = reg
        sub = canvas[Y0:Y1, X0:X1]
        a = alpha[..., None] if np.ndim(alpha) == 2 else alpha
        sub *= 1 - a
        sub += np.asarray(rgb, np.float32) * a

    def draw_rect(self, canvas, op, s):
        _, x0, y0, x1, y1, color, galpha, clip = op[:8]
        r, g, b, a = parse_color(color)
        reg = self.region(x0, y0, x1, y1, clip, s)
        if reg and a * galpha > 0:
            self.blend(canvas, reg, (r, g, b), np.float32(a * galpha))

    def draw_circle(self, canvas, op, s):
        _, cx, cy, rad, color, galpha, clip, lw = op[:8]
        r, g, b, a = parse_color(color)
        pad = lw / 2 + 1
        reg = self.region(cx - rad - pad, cy - rad - pad, cx + rad + pad, cy + rad + pad, clip, s)
        if not reg or a * galpha <= 0:
            return
        X0, Y0, X1, Y1 = reg
        mask = np.zeros((Y1 - Y0, X1 - X0), np.uint8)
        sc = (s[0] + s[1]) / 2
        center = (int(round((cx * s[0] - X0) * 4)), int(round((cy * s[1] - Y0) * 4)))
        thick = -1 if not lw else max(1, int(round(lw * sc)))
        cv2.circle(mask, center, int(round(rad * sc * 4)), 255, thick, cv2.LINE_AA, shift=2)
        self.blend(canvas, reg, (r, g, b), mask.astype(np.float32) / 255 * a * galpha)

    def draw_image(self, canvas, op, s):
        _, src, galpha, q, sr, clip = op[:6]
        key = (src, tuple(q), tuple(sr) if sr else None, tuple(clip) if clip else None)
        hit = self.warps.get(key)
        if hit is None:
            hit = self.warp(src, q, sr, clip, s)
            self.warps[key] = hit
            if len(self.warps) > 96:
                self.warps.popitem(last=False)
        else:
            self.warps.move_to_end(key)
        if hit is None:
            return
        (X0, Y0, X1, Y1), img, a = hit
        sub = canvas[Y0:Y1, X0:X1]
        a = a * galpha
        sub *= 1 - a
        sub += img * a

    def warp(self, src, q, sr, clip, s):
        """The image placed on the canvas: (region, rgb, alpha (h, w, 1)), or None."""
        levels = self.image(src)
        if not levels:
            return None
        full_h, full_w = levels[0][1].shape
        sx, sy, sw, sh = sr if sr else (0, 0, full_w, full_h)
        d = np.float32([[q[0] * s[0], q[1] * s[1]], [q[2] * s[0], q[3] * s[1]], [q[4] * s[0], q[5] * s[1]]])
        dest_w = np.hypot(*(d[1] - d[0]))
        # the mip level just bigger than what's drawn (warping straight from a big image aliases)
        lvl = 0
        while lvl + 1 < len(levels) and sw / 2 ** (lvl + 1) >= dest_w:
            lvl += 1
        rgb, alpha = levels[lvl]
        k = 1 / 2 ** lvl
        src_pts = np.float32([[sx * k, sy * k], [(sx + sw) * k, sy * k], [sx * k, (sy + sh) * k]])
        p3 = d[1] + d[2] - d[0]
        xs, ys = [d[0][0], d[1][0], d[2][0], p3[0]], [d[0][1], d[1][1], d[2][1], p3[1]]
        reg = self.region(min(xs) / s[0], min(ys) / s[1], max(xs) / s[0], max(ys) / s[1], clip, s)
        if not reg:
            return None
        X0, Y0, X1, Y1 = reg
        M = cv2.getAffineTransform(src_pts, d - np.float32([X0, Y0]))
        size = (X1 - X0, Y1 - Y0)
        img = cv2.warpAffine(rgb, M, size, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        a = cv2.warpAffine(alpha, M, size, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        return reg, img, a[..., None]
