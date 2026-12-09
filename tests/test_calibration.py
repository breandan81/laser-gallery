"""The shooting part of calibration, against a fake camera: the projected picture's brightness
follows the exposure, and a laser dot shows up on each target shortly after it's put up.
Checks the exposure pick, that the shot level lands between the picture and the laser, and that a
laser too close to the picture makes it shorten the exposure and ask again.
Run: python tests/test_calibration.py"""
import asyncio
import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import server  # noqa: E402
from detector import from_norm, viewport_mask  # noqa: E402
from test_detector import NORM_TO_CAM, SHAPE, add_dot, noisy, room, view  # noqa: E402

import cv2  # noqa: E402

H = np.linalg.inv(NORM_TO_CAM)  # camera -> normalised viewport


class FakeCam:
    """Frames of a bright game picture; brightness scales with exposure. After each 'shoot'
    message a dot appears on the target for a few frames (dimmer than saturated if `laser` < 255)."""

    def __init__(self, cfg, laser_at):
        self.cfg, self.laser_at = cfg, laser_at  # laser_at(exposure) -> how bright the dot's core reads
        self.count = 0
        self.dot = None  # (x, y, frames until it appears, frames it stays)
        self.controls_dirty = False

    def picture(self):
        scene = view((200, 210, 230))
        cv2.putText(scene, 'LASER GALLERY', (120, 120), cv2.FONT_HERSHEY_SIMPLEX, 3, (255, 255, 255), 8)
        h, w = scene.shape[:2]
        S = np.float64([[1 / w, 0, 0], [0, 1 / h, 0], [0, 0, 1]])
        warped = cv2.warpPerspective(scene, NORM_TO_CAM @ S, (SHAPE[1], SHAPE[0]))
        out = room().astype(np.float32)
        on = warped.any(axis=2)
        gain = self.cfg['exposure'] / 100  # white 255 reads ~255 * 0.85 * exposure / 100
        out[on] = np.clip(warped[on] * 0.85 * gain, 0, 255)
        return out.astype(np.uint8)

    def latest(self):
        self.count += 1
        frame = noisy(self.picture())
        if self.dot:
            x, y, wait, left = self.dot
            if wait > 0:
                self.dot = (x, y, wait - 1, left)
            else:
                dotted = add_dot(frame, x, y)
                core = self.laser_at(self.cfg['exposure'])
                frame = np.where(dotted > frame, np.minimum(dotted, core), frame).astype(np.uint8)
                self.dot = (x, y, 0, left - 1) if left > 1 else None
        if self.count % 12 == 0:  # the sky flickers: a dim sudden spot (what fooled the first version)
            fx, fy = from_norm(H, [(0.62, 0.42)])[0]
            frame = np.where(add_dot(frame, fx, fy) > frame, np.minimum(add_dot(frame, fx, fy), int(frame[..., 2].mean()) + 40),
                             frame).astype(np.uint8)
        return self.count, frame


async def run(laser_at):
    srv = object.__new__(server.Server)
    srv.cfg = {'exposure': 167, 'H': None, 'cal_view': None}
    srv.cam = FakeCam(srv.cfg, laser_at)
    srv.cal_skip = False
    srv.cal_shown = -1
    sent = []

    async def broadcast(msg):
        sent.append(msg)
        if msg.get('phase') == 'shoot':  # the page shows it; the player takes aim and fires a moment later
            srv.cal_shown = msg['n']
            cx, cy = from_norm(H, [msg['target']])[0]
            srv.cam.dot = (cx, cy, 40, 2)  # a moment to aim, then a 2-frame flash

    srv.broadcast = broadcast
    server.asyncio.sleep = fast_sleep
    mask = viewport_mask(H, SHAPE)
    picture, exposure = await srv.pick_exposure(mask)
    picture, exposure, shots = await srv.shoot_calibration(H, mask, picture, exposure)
    return picture, exposure, shots, sent


_real_sleep = asyncio.sleep


async def fast_sleep(t):
    await _real_sleep(0)


def check(name, laser_at, want_exposure):
    picture, exposure, shots, sent = asyncio.run(run(laser_at))
    laser = min(p for p, _ in shots)
    level = (picture + laser) // 2
    errs = [np.hypot(x - tx, y - ty) for (_, (x, y)), (tx, ty) in zip(shots, server.SHOT_TARGETS)]
    assert len(shots) == len(server.SHOT_TARGETS), shots
    assert max(errs) < 0.01, errs
    assert picture <= server.SCENE_TARGET and exposure == want_exposure, (picture, exposure)
    assert picture < level < laser and laser - picture >= server.SHOT_GAP, (picture, level, laser)
    print(f'{name}: exposure {exposure}, picture {picture}, laser {laser}, level {level}, '
          f'{len(shots)} shots, worst position error {max(errs):.4f}')


if __name__ == '__main__':
    # fake picture: white reads 255 * 0.85 * exposure / 100, so 56 (121) is the first that fits
    # a laser that blows the sensor out: the first exposure that fits the picture is fine
    check('saturating laser', lambda e: 255, 56)
    # a weak laser at 56: visible over the background (~109) but under the gap above the title's
    # white (~125): must step down to 42 and ask for the shots again
    check('weak laser', lambda e: 142 if e >= 56 else 255, 42)
