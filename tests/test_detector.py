"""Synthetic checks for calibration + laser detection. Run: python tests/test_detector.py"""
import pathlib
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from detector import CAL_INSET, Detector, find_screen, level_for, to_norm, viewport_mask, white_level  # noqa: E402

rng = np.random.default_rng(1)
SHAPE = (720, 1280, 3)
# where the viewport's corners land in the camera image (a skewed view, like the real one)
CAM_QUAD = np.float32([[495, 125], [1195, 112], [1225, 528], [512, 556]])
NORM_TO_CAM = cv2.getPerspectiveTransform(np.float32([[0, 0], [1, 0], [1, 1], [0, 1]]), CAM_QUAD)


def room(level=40):
    img = np.full(SHAPE, level, np.uint8)
    img[400:700, 100:300] = (40, 60, 160)  # a static red-ish thing in the room (the orange cable)
    return img


def noisy(img):
    return np.clip(img.astype(np.int16) + rng.integers(-4, 5, img.shape), 0, 255).astype(np.uint8)


def project(view_bgr):
    """Render a 1000x562 'viewport' image into camera space, dimmed like low exposure."""
    h, w = view_bgr.shape[:2]
    S = np.float64([[1 / w, 0, 0], [0, 1 / h, 0], [0, 0, 1]])
    warped = cv2.warpPerspective(view_bgr, NORM_TO_CAM @ S, (SHAPE[1], SHAPE[0]))
    out = room()
    on = warped.any(axis=2)
    out[on] = (warped[on] * 0.6 + 30).astype(np.uint8)
    return out


def view(color=(0, 0, 0)):
    return np.full((562, 1000, 3), color, np.uint8)


def add_dot(img, x, y):
    """A laser dot as the webcam sees it: blown-out near-white core, red halo."""
    out = img.astype(np.float32)
    yy, xx = np.mgrid[:SHAPE[0], :SHAPE[1]]
    g = np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * 3.0 ** 2))
    out[..., 2] += 400 * g
    out += (g > 0.5)[..., None] * 255
    return np.clip(out, 0, 255).astype(np.uint8)


def test_calibration():
    black = noisy(project(view()))
    white_view = view()
    h, w = white_view.shape[:2]
    cv2.rectangle(white_view, (int(CAL_INSET * w), int(CAL_INSET * h)),
                  (int((1 - CAL_INSET) * w), int((1 - CAL_INSET) * h)), (255, 255, 255), -1)
    white = noisy(project(white_view))
    H, quad, msg = find_screen(black, white)
    assert H is not None, msg
    wl = white_level(white, quad)
    assert 170 < wl < 200, wl  # project() maps white 255 -> 183
    for nx, ny in [(0.5, 0.5), (0.1, 0.2), (0.9, 0.85), (0.02, 0.98)]:
        cx, cy = cv2.perspectiveTransform(np.float64([[[nx, ny]]]), NORM_TO_CAM)[0, 0]
        gx, gy = to_norm(H, cx, cy)
        assert abs(gx - nx) < 0.01 and abs(gy - ny) < 0.01, (nx, ny, gx, gy)
    print('calibration ok, white level %.0f -> shot level %d' % (wl, level_for(wl)))
    return H, level_for(wl)


def test_detection(H, level):
    det = Detector(level=level)
    det.set_mask(viewport_mask(H, SHAPE))
    scene = view((90, 60, 20))  # navy game background
    cv2.circle(scene, (500, 280), 200, (240, 235, 230), -1)  # white target
    base = project(scene)

    for _ in range(5):
        assert det.process(noisy(base)) is None
    # whole screen flashes white (game content change, no red): no shot
    flash = project(view((255, 255, 255)))
    assert det.process(noisy(flash)) is None
    for _ in range(3):
        det.process(noisy(base))

    cx, cy = 850.0, 330.0
    hit = det.process(noisy(add_dot(base, cx, cy)))
    assert hit and abs(hit[0] - cx) < 2 and abs(hit[1] - cy) < 2, hit
    for _ in range(5):  # beam held on: no repeats
        assert det.process(noisy(add_dot(base, cx, cy))) is None
    for _ in range(3):
        det.process(noisy(base))
    # new white text popping up on screen: bright and sudden, but no brighter than projected white
    text = scene.copy()
    cv2.putText(text, '10', (650, 150), cv2.FONT_HERSHEY_SIMPLEX, 2, (255, 255, 255), 5)
    assert det.process(noisy(project(text))) is None
    for _ in range(3):
        det.process(noisy(base))
    hit = det.process(noisy(add_dot(base, 700, 250)))
    assert hit and abs(hit[0] - 700) < 2 and abs(hit[1] - 250) < 2, hit
    for _ in range(3):
        det.process(noisy(base))
    # dot outside the projected viewport (on the wall/room): ignored
    assert det.process(noisy(add_dot(base, 200, 300))) is None
    print('detection ok')


def test_brighter_than_calibrated(H):
    """The projector shows brighter than calibration measured (its lamp dims for a full-white
    screen), so the calibrated level sits below the game's own highlights: a title coming up must
    not fire, the detector must learn the picture's brightness, and a laser must still register."""
    def bright(view_bgr):  # like project(), but the picture comes out much brighter (white -> ~211)
        h, w = view_bgr.shape[:2]
        S = np.float64([[1 / w, 0, 0], [0, 1 / h, 0], [0, 0, 1]])
        warped = cv2.warpPerspective(view_bgr, NORM_TO_CAM @ S, (SHAPE[1], SHAPE[0]))
        out = room()
        on = warped.any(axis=2)
        out[on] = (warped[on] * 0.75 + 20).astype(np.uint8)
        return out

    det = Detector(level=150)  # a calibration that measured white too dim
    det.set_mask(viewport_mask(H, SHAPE))
    scene = view((90, 60, 20))
    base = bright(scene)
    for _ in range(5):
        assert det.process(noisy(base)) is None
    title = scene.copy()
    cv2.putText(title, 'LASER GALLERY', (120, 300), cv2.FONT_HERSHEY_SIMPLEX, 3, (255, 255, 255), 8)
    for i in range(40):  # the title comes up and stays: no shots, and the bar learns the picture
        assert det.process(noisy(bright(title))) is None, f'title fired on frame {i}'
    assert det.bar() > 220, det.bar()
    for _ in range(8):  # a few dim laser flashes that miss must NOT raise the bar (it used to ratchet)
        det.process(noisy(add_dot(bright(title), 400, 420)) // 2 + noisy(bright(title)) // 2)
        det.process(noisy(bright(title)))
    assert det.bar() < 240, det.bar()
    spot = title.copy()  # one small bright highlight appears on its own: as bright as the picture gets
    cv2.rectangle(spot, (800, 450), (812, 462), (255, 255, 255), -1)
    assert det.process(noisy(bright(spot))) is None, 'single highlight fired'
    for _ in range(3):
        det.process(noisy(bright(title)))
    hit = det.process(noisy(add_dot(bright(title), 900, 200)))
    assert hit and abs(hit[0] - 900) < 2 and abs(hit[1] - 200) < 2, hit
    print('brighter-than-calibrated ok, bar %d' % det.bar())


def test_tiny_dot(H):
    """At short exposures the dot shrinks to a pixel or two: one far over the bar still counts, a
    picture speck just over it doesn't."""
    det = Detector(level=193)
    det.set_mask(viewport_mask(H, SHAPE))
    base = project(view((90, 80, 70)))
    for _ in range(20):
        det.process(noisy(base))

    def speck(value, x, y):
        f = noisy(base)
        f[y:y + 1, x:x + 2] = value
        return f
    assert det.process(speck(205, 600, 300)) is None, 'a 2 px speck just over the bar fired'
    for _ in range(4):
        det.process(noisy(base))
    hit = det.process(speck(250, 700, 350))
    assert hit and abs(hit[0] - 700.5) < 1 and abs(hit[1] - 350) < 1, hit
    print('tiny dot ok')


def test_held_beam(H, level):
    """A beam held on and swept across the screen: one shot, then `held` follows it every frame
    (also across 60 frames, long enough for the background to have learned it if it could)."""
    det = Detector(level=level)
    det.set_mask(viewport_mask(H, SHAPE))
    base = project(view((90, 60, 20)))
    for _ in range(5):
        det.process(noisy(base))
    assert det.process(noisy(add_dot(base, 600, 300))) and det.held is None
    for i in range(60):
        x, y = 600 + i * 4, 300 + i
        assert det.process(noisy(add_dot(base, x, y))) is None, 'a held beam fired again'
        assert det.held and abs(det.held[0] - x) < 2 and abs(det.held[1] - y) < 2, (i, det.held)
    det.process(noisy(base))
    assert det.held is None, 'still held after the beam went off'
    print('held beam ok')


if __name__ == '__main__':
    H, level = test_calibration()
    test_detection(H, level)
    test_brighter_than_calibrated(H)
    test_tiny_dot(H)
    test_held_beam(H, level)
