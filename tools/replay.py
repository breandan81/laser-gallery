"""Replays a recording (rec/<time>/: masked red-channel camera crops, the rendered page frames and
meta.json) through the frame-matching detector, offline, to tune it. Pass 1 learns the camera's
response from the whole recording; pass 2 detects, printing every shot and saving a crop of camera
vs prediction around each into OUT/.
  python tools/replay.py rec/<time> [OUT] [--lag MS] [--margin N] [--jump N]"""
import argparse
import glob
import json
import pathlib
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from detector import Detector, viewport_mask  # noqa: E402
from predict import Predictor  # noqa: E402


def load(d):
    meta = json.loads((d / 'meta.json').read_text())
    pages = np.load(d / 'pages.npz')
    cams = sorted(((float(p.stem[4:]), p) for p in d.glob('cam_*.png')))
    return meta, pages['t'], pages['rgb'], cams


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('rec')
    ap.add_argument('out', nargs='?')
    ap.add_argument('--lag', type=float)
    ap.add_argument('--margin', type=int, default=60)
    ap.add_argument('--jump', type=int, default=35)
    a = ap.parse_args()
    d = pathlib.Path(a.rec)
    meta, pt, prgb, cams = load(d)
    H = np.array(meta['H'])
    x0, y0, w, h = meta['box']
    lag = a.lag if a.lag is not None else meta['lag_ms']
    shape = (y0 + h + 10, x0 + w + 10, 3)
    mask = viewport_mask(H, shape)
    P = Predictor()
    det = Detector(margin=a.margin, predicted_jump=a.jump)
    det.set_mask(mask)
    P.set_geometry(H, det.box)
    frames = []
    for t, path in cams:
        red = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
        frame = np.zeros(shape, np.uint8)
        frame[y0:y0 + h, x0:x0 + w, 2] = red
        frames.append((t, frame, red))
    def feed(upto):  # page frames in time order, as they arrived (it only keeps the last few seconds)
        while feed.i < len(pt) and pt[feed.i] <= upto:
            P.add_page(pt[feed.i], pt[feed.i], prgb[feed.i])  # (recorded times are on the server clock)
            feed.i += 1
    feed.i = 0
    for t, frame, red in frames:  # pass 1: learn
        feed(t)
        env = P.envelope(t, lag)
        if env is not None:
            P.learn(env, red, t / 1000)
    P.refresh()
    out = pathlib.Path(a.out) if a.out else None
    if out:
        out.mkdir(parents=True, exist_ok=True)
    shots = []
    P.pages.clear()
    feed.i = 0
    for t, frame, red in frames:  # pass 2: detect
        feed(t)
        env = P.envelope(t, lag)
        exp = P.expected(env) if env is not None else None
        if exp is None:
            continue
        hit = det.process(frame, exp)
        if hit:
            cx, cy = int(hit[0]) - x0, int(hit[1]) - y0
            peak = int(red[max(0, cy - 3):cy + 4, max(0, cx - 3):cx + 4].max())
            e = int(exp[min(h - 1, cy), min(w - 1, cx)])
            shots.append((t, cx, cy, peak, e, det.over_peak, det.area))
            if out:
                k = 40
                crop = lambda im: cv2.resize(im[max(0, cy - k):cy + k, max(0, cx - k):cx + k], (160, 160), interpolation=cv2.INTER_NEAREST)
                cv2.imwrite(str(out / f'shot_{t:.0f}.png'), np.hstack([crop(red), crop(np.clip(exp, 0, 255).astype(np.uint8))]))
    print(f'lag {lag} margin {a.margin} jump {a.jump}: {len(shots)} shots ({len(frames)} camera frames)')
    for t, cx, cy, peak, e, over, area in shots:
        print(f'  t {(t - frames[0][0]) / 1000:6.2f} s  at {cx},{cy}  camera {peak}  expected {e}  over {over}  area {area}')
    print('predictor', P.summary())


if __name__ == '__main__':
    main()
