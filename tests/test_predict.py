"""Frame matching (predict.py) against a fake camera whose red channel also picks up some green and
blue (the colour filters leak): a game picture with a moving white box, a full-screen red flash and
a cyan ring popping up must never fire, and a dim laser dot in a dark area (under the one-bar
detector's level) must.  Run: python tests/test_predict.py"""
import pathlib
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from detector import Detector, viewport_mask  # noqa: E402
from predict import GRID_H, GRID_W, Predictor  # noqa: E402
from test_detector import NORM_TO_CAM, SHAPE, add_dot, noisy, room  # noqa: E402

H = np.linalg.inv(NORM_TO_CAM)
FRAME_MS, LAG_MS = 1000 / 30, 120
VIEW = (562, 1000)


def page(k):
    """The game's frame k (BGR): a dark scene, a white box sliding across, a red flash, a cyan ring."""
    img = np.full(VIEW + (3,), (40, 50, 60), np.uint8)
    cv2.rectangle(img, (0, 380), (1000, 562), (70, 110, 150), -1)  # a brighter floor
    x = 50 + (k * 9) % 850
    cv2.rectangle(img, (x, 150), (x + 60, 300), (255, 255, 255), -1)
    if 100 <= k < 110:  # took a hit: the screen flashes red
        img = cv2.addWeighted(img, 0.6, np.full_like(img, (40, 30, 220)), 0.4, 0)
    if k >= 120:  # a lock-on ring appears
        cv2.circle(img, (700, 200), 40, (255, 229, 0), 5)
    return img


def camera(img):
    """Projected + photographed: the red channel reads mostly red, but some green and blue too."""
    h, w = img.shape[:2]
    S = np.float64([[1 / w, 0, 0], [0, 1 / h, 0], [0, 0, 1]])
    warped = cv2.warpPerspective(img, NORM_TO_CAM @ S, (SHAPE[1], SHAPE[0])).astype(np.float32)
    out = room().astype(np.float32)
    on = warped.any(axis=2)
    b, g, r = warped[..., 0], warped[..., 1], warped[..., 2]
    out[..., 2][on] = (0.55 * r + 0.25 * g + 0.1 * b + 30)[on]
    out[..., 1][on] = (0.2 * r + 0.6 * g + 0.15 * b + 25)[on]
    out[..., 0][on] = (0.05 * r + 0.2 * g + 0.6 * b + 25)[on]
    return np.clip(out, 0, 255).astype(np.uint8)


def feed(P, k):
    small = cv2.resize(page(k), (GRID_W * 3, GRID_H * 3), interpolation=cv2.INTER_AREA)
    pooled = small.reshape(GRID_H, 3, GRID_W, 3, 3).max(axis=(1, 3))  # max-pool 3x3, like the page
    rgb = np.stack([pooled[..., 2], pooled[..., 1], pooled[..., 0]])
    t = k * FRAME_MS
    P.add_page(t, t + 3, rgb)


def dim_dot(frame, x, y):  # the dot at a short exposure: ~120 over a dark picture, not blown out
    dotted = add_dot(frame, x, y).astype(np.int16)
    return np.where(dotted > frame, np.minimum(dotted, frame.astype(np.int16) + 120), frame).astype(np.uint8)


def main():
    P, mask = Predictor(), viewport_mask(H, SHAPE)
    classic, pdet = Detector(level=215), Detector(level=215)
    classic.set_mask(mask)
    pdet.set_mask(mask)
    P.set_geometry(H, pdet.box)
    shots = [(0.15, 0.2), (0.85, 0.15), (0.3, 0.55), (0.6, 0.85), (0.9, 0.9)]  # page fractions
    false, caught, classic_caught, k_page = 0, 0, 0, 0
    for j in range(260):
        cam_ms = j * FRAME_MS + LAG_MS
        while k_page * FRAME_MS <= cam_ms:  # the page runs ahead of the camera by the picture lag
            feed(P, k_page)
            k_page += 1
        shown = int((cam_ms - LAG_MS) / FRAME_MS)
        frame = noisy(camera(page(shown)))
        n = (j - 200) // 10
        laser = j >= 200 and (j - 200) % 10 == 0 and n < len(shots)
        if laser:
            nx, ny = shots[n]
            cx, cy = cv2.perspectiveTransform(np.float64([[[nx, ny]]]), NORM_TO_CAM)[0, 0]
            frame = dim_dot(frame, cx, cy)
        env = P.envelope(cam_ms, LAG_MS)
        expected = P.expected(env) if P.ready() else None
        chit = classic.process(frame)
        phit = pdet.process(frame, expected) if expected is not None else None
        if classic.area == 0 and pdet.area == 0:
            x, y, w, h = pdet.box
            P.learn(env, frame[y:y + h, x:x + w, 2], cam_ms / 1000)
        if laser:
            if phit is None and expected is not None:
                x0, y0 = pdet.box[:2]
                e = expected[int(cy) - y0, int(cx) - x0]
                print(f'missed shot {n} at {shots[n]}: camera {frame[int(cy), int(cx), 2]} expected {e:.0f} '
                      f'over {pdet.over_peak} area {pdet.area}')
            caught += phit is not None
            classic_caught += chit is not None
        elif phit is not None:
            false += 1
            print('false shot on frame', j, phit, 'over', pdet.over_peak)
    print('predictor', P.summary())
    print(f'predicted: {caught}/{len(shots)} dim shots, {false} false; classic: {classic_caught}/{len(shots)}')
    assert P.ready()
    assert false == 0 and caught == len(shots), (false, caught)
    print('predict ok')


if __name__ == '__main__':
    main()
