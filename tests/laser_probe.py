"""Laser signal probe: cycles camera modes while someone squeezes the laser at the screen,
logging per-frame signal strength so we can pick the mode that sees short flashes best.
Run on tomservo with the service stopped:
  python tests/laser_probe.py SECONDS OUT.json   (also writes OUT-<mode>.jpg sample frames)"""
import json
import sys
import time

import cv2
import numpy as np

MODES = [  # name, fourcc, width, height, exposure
    ('mjpg720_e150', 'MJPG', 1280, 720, 150),
    ('mjpg720_e40', 'MJPG', 1280, 720, 40),
    ('yuyv480_e150', 'YUYV', 640, 480, 150),
    ('yuyv480_e40', 'YUYV', 640, 480, 40),
]
SEGMENT = 5.0
WARMUP = 12  # frames to let exposure + background settle after a switch


def open_mode(fourcc, w, h, exposure):
    cap = cv2.VideoCapture('/dev/video0', cv2.CAP_V4L2)
    cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*fourcc))
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, w)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, h)
    cap.set(cv2.CAP_PROP_FPS, 30)
    cap.set(cv2.CAP_PROP_AUTO_EXPOSURE, 1)
    cap.set(cv2.CAP_PROP_EXPOSURE, exposure)
    cap.set(cv2.CAP_PROP_AUTO_WB, 0)
    return cap


def peak(img):
    _, v, _, (x, y) = cv2.minMaxLoc(img)
    return v, x, y


def main():
    seconds, out = float(sys.argv[1]), sys.argv[2]
    rows, end, seg = [], time.monotonic() + seconds, 0
    saved = set()
    while time.monotonic() < end:
        mi = seg % len(MODES)
        name, fourcc, w, h, exp = MODES[mi]
        cap = open_mode(fourcc, w, h, exp)
        bg_red = bg_r = None
        n, seg_end = 0, min(end, time.monotonic() + SEGMENT)
        while time.monotonic() < seg_end:
            ok, frame = cap.read()
            if not ok:
                break
            n += 1
            b, g, r = [c.astype(np.float32) for c in cv2.split(frame)]
            red = r - np.maximum(g, b)
            if bg_red is None:
                bg_red, bg_r = red.copy(), r.copy()
            jr, jR = red - bg_red, r - bg_r
            cv2.accumulateWeighted(red, bg_red, 0.05)
            cv2.accumulateWeighted(r, bg_r, 0.05)
            if n <= WARMUP:
                continue
            if name not in saved and n == WARMUP + 1:
                cv2.imwrite(f'{out[:-5]}-{name}.jpg', frame)
                saved.add(name)
            v1, x1, y1 = peak(jr)
            v2, x2, y2 = peak(jR)
            px = frame[y2, x2]
            rows.append([round(time.monotonic() * 1000), mi, round(v1), x1, y1, round(v2), x2, y2,
                         int(px[2]), int(px[1]), int(px[0])])
        cap.release()
        seg += 1
    json.dump({'modes': [m[0] for m in MODES],
               'cols': ['ms', 'mode', 'redjump', 'rx', 'ry', 'Rjump', 'Rx', 'Ry', 'R', 'G', 'B'],
               'rows': rows}, open(out, 'w'))


if __name__ == '__main__':
    main()
