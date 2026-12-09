"""Laser-dot detection and screen calibration (pure numpy/OpenCV, no camera I/O)."""
import collections
import cv2
import numpy as np

CAL_INSET = 0.05  # the white calibration rectangle is drawn this far in from each viewport edge


def order_corners(pts):
    """Sort 4 points into top-left, top-right, bottom-right, bottom-left."""
    s = pts.sum(axis=1)
    d = pts[:, 1] - pts[:, 0]
    return np.float32([pts[np.argmin(s)], pts[np.argmin(d)], pts[np.argmax(s)], pts[np.argmax(d)]])


def find_screen(black, white, inset=CAL_INSET):
    """Locate the calibration rectangle from a frame of the black screen and one of the
    white rectangle. Returns (H, quad, msg): H maps camera pixels -> normalised viewport
    coords (0..1), or None with msg saying what went wrong."""
    diff = cv2.subtract(cv2.cvtColor(white, cv2.COLOR_BGR2GRAY), cv2.cvtColor(black, cv2.COLOR_BGR2GRAY))
    diff = cv2.GaussianBlur(diff, (5, 5), 0)
    if diff.max() < 25:
        return None, None, 'The camera barely saw the screen change: raise the exposure on /debug'
    _, mask = cv2.threshold(diff, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None, None, "Couldn't find the white rectangle"
    c = max(contours, key=cv2.contourArea)
    if cv2.contourArea(c) < 0.01 * mask.size:
        return None, None, 'The white rectangle looks too small: is the whole screen in view?'
    peri = cv2.arcLength(c, True)
    quad = None
    for eps in (0.01, 0.02, 0.03, 0.05, 0.08):
        approx = cv2.approxPolyDP(c, eps * peri, True)
        if len(approx) == 4:
            quad = order_corners(approx.reshape(4, 2).astype(np.float32))
            break
    if quad is None:
        return None, None, "The bright area isn't a clean rectangle: something blocking the view?"
    lo, hi = inset, 1 - inset
    H = cv2.getPerspectiveTransform(quad, np.float32([[lo, lo], [hi, lo], [hi, hi], [lo, hi]]))
    return H, quad, 'ok'


def to_norm(H, x, y):
    p = cv2.perspectiveTransform(np.float64([[[x, y]]]), H)[0, 0]
    return float(p[0]), float(p[1])


def from_norm(H, pts):
    """Normalised viewport points -> camera pixels."""
    return cv2.perspectiveTransform(np.float64(pts).reshape(-1, 1, 2), np.linalg.inv(H)).reshape(-1, 2)


def viewport_mask(H, shape, grow=8):
    """Camera-space mask of the whole projected viewport, slightly enlarged."""
    poly = from_norm(H, [[0, 0], [1, 0], [1, 1], [0, 1]])
    mask = np.zeros(shape[:2], np.uint8)
    cv2.fillConvexPoly(mask, np.int32(np.round(poly)), 255)
    return cv2.dilate(mask, np.ones((grow * 2 + 1,) * 2, np.uint8))


def picture_top(frame, mask, k=3):
    """The k-th brightest red-channel pixel inside mask: how bright the projected picture gets,
    ignoring the odd hot pixel."""
    px = frame[..., 2][mask > 0]
    return int(np.partition(px, -k)[-k]) if px.size > k else 0


def white_level(white, quad):
    """Brightest the projector gets in the camera (red channel inside the calibration rectangle).
    Nothing projected can be brighter than this; the laser is. 99.9th percentile, not 99th:
    single pixels flicker well above the bulk of the white (DLP colour cycle, JPEG), and a
    shot level set between them fires on that flicker."""
    mask = np.zeros(white.shape[:2], np.uint8)
    cv2.fillConvexPoly(mask, np.int32(np.round(quad)), 255)
    mask = cv2.erode(mask, np.ones((9, 9), np.uint8))
    return float(np.percentile(white[..., 2][mask > 0], 99.9))


def level_for(white):
    """Brightness a laser dot must reach: halfway from projected white to sensor max."""
    return int(round(white + (255 - white) * 0.5))


class Detector:
    """Finds a laser dot that has just appeared. The dot blows the sensor out to near white,
    brighter than anything the projector can show, so a shot is a small spot in the red
    channel that is both above `level` and much brighter than its usual (slowly learned)
    background. Fires once per flash, re-arming after the dot is gone for a few frames,
    so a beam held on doesn't machine-gun; while it stays on, `held` follows it frame by frame
    (the machine gun: the background is never learned under a dot, so it stays visible).

    The projector can show brighter than the calibration measured (it dims its lamp for a
    full-white screen), so the detector also measures how bright the game's own picture gets:
    `content` = the 75th percentile, over the last few seconds, of each frame's 10th-brightest
    pixel. Persistent picture brightness counts; brief laser flashes don't (a shot that misses
    must not raise the bar, or it ratchets up until nothing hits). The bar is then halfway from
    that to sensor max, like the calibration's. The camera thread also shortens the exposure if
    `content` stays too bright. A frame with several separate bright spots at once is the picture
    changing (a title coming up), not a laser."""

    def __init__(self, level=215, jump=50, min_area=4, max_area=1500, rearm_frames=3, bg_alpha=0.05,
                 max_level=245, content_frames=90, max_spots=3, laser_cap=255, tiny_margin=25,
                 margin=60, predicted_jump=35, reject_big=False, stuck_frames=None):
        self.level = level
        self.laser_cap = laser_cap  # never raise the bar above what the laser was seen to reach
        self.max_level = max_level
        self.content_frames = content_frames  # ~3 s at 30 fps
        self.max_spots = max_spots
        self.jump = jump
        self.min_area = min_area
        # at short exposures the dot can shrink to 1-3 px: a spot that small still counts if it's
        # far brighter than the bar (the picture's own specks never get there)
        self.tiny_margin = tiny_margin
        # with a predicted picture (predict.py): how far over it a shot must read, and the smaller
        # jump over the learned background it then needs (the prediction does most of the work).
        # 60: in a replayed game every real dot read 65+ over, every false one (a hand the
        # prediction had a frame behind) 46-58
        self.margin = margin
        self.predicted_jump = predicted_jump
        self.max_area = max_area
        # reject_big: any spot over max_area means the whole scene changed (a lamp switched on), so no
        # shot that frame either: else the small bits left over (a marker's white squares) fire
        self.reject_big = reject_big
        # stuck_frames: a 'dot' still there after this many frames is the scene, not a laser (a lamp
        # switched on and left a brighter patch: the background never learns under a dot, so it stayed
        # 'held' for good and no shot fired again). Learn it into the background then. None: never.
        self.stuck_frames = stuck_frames
        self.stuck = 0
        self.rearm_frames = rearm_frames
        self.bg_alpha = bg_alpha
        self.set_mask(None)

    def reset(self):
        self.bg = None
        self.armed = True
        self.quiet = 0
        self.held = None   # where a dot that's been on since an earlier frame is now (or None)
        self.score = None  # last brightness-jump image (cropped) and its offset, for the debug view
        self.offset = (0, 0)
        self.peak = 0      # brightest red-channel pixel in the last frame, and the shot's blob size (tracing)
        self.area = 0
        self.shot_peak = 0  # brightest pixel of the last shot's spot
        self.over_peak = 0  # predicted mode: the most any pixel read over the predicted picture
        self.tops = collections.deque(maxlen=self.content_frames)  # per frame: 10th-brightest pixel
        self.content = 0.0  # how bright the projected picture itself gets (see class doc)

    def set_mask(self, mask):
        """Only look inside mask (the projected screen); work on its bounding box for speed."""
        self.mask = None
        self.box = None
        if mask is not None:
            x, y, w, h = cv2.boundingRect(mask)
            self.box = (x, y, w, h)
            self.mask = (mask[y:y + h, x:x + w] > 0).astype(np.uint8)
        self.reset()

    def bar(self):
        """The brightness a shot must reach now."""
        return int(round(max(self.level, min(self.max_level, self.laser_cap, level_for(self.content)))))

    def process(self, frame, expected=None):
        """Returns (cam_x, cam_y) on a new shot, else None. `expected`: the brightest the picture
        should read at each pixel of the box (predict.py); without it, one bar for the whole screen."""
        ox, oy = 0, 0
        if self.box is not None:
            ox, oy, w, h = self.box
            frame = frame[oy:oy + h, ox:ox + w]
        r8 = frame[..., 2]
        r = r8.astype(np.float32)
        if self.bg is None or self.bg.shape != r.shape:
            self.bg = r.copy()
            return None
        score = cv2.subtract(r, self.bg)
        self.score, self.offset = score, (ox, oy)
        if expected is not None and expected.shape == r.shape:
            over = cv2.subtract(r, expected)
            self.over_peak = int(cv2.minMaxLoc(over, self.mask)[1])
            bright = cv2.threshold(over, self.margin - 1, 1, cv2.THRESH_BINARY)[1].astype(np.uint8)
            jumped = cv2.threshold(score, self.predicted_jump, 1, cv2.THRESH_BINARY)[1].astype(np.uint8)
        else:
            over = None
            bright = cv2.threshold(r8, self.bar() - 1, 1, cv2.THRESH_BINARY)[1]
            jumped = cv2.threshold(score, self.jump, 1, cv2.THRESH_BINARY)[1].astype(np.uint8)
        blob = cv2.bitwise_and(bright, jumped)
        if self.mask is not None:
            blob = cv2.bitwise_and(blob, self.mask)
        cv2.accumulateWeighted(r, self.bg, self.bg_alpha, mask=1 - blob)

        self.peak = int(cv2.minMaxLoc(r8, self.mask)[1])
        self.area = 0
        best, spots, big = None, 0, False
        if cv2.countNonZero(blob):
            n, labels, stats, cents = cv2.connectedComponentsWithStats(blob, connectivity=8)
            tiny = min(255, self.bar() + self.tiny_margin)
            for i in range(1, n):
                area = stats[i, cv2.CC_STAT_AREA]
                if area < self.min_area:
                    x, y, w, h = stats[i, :4]
                    on = labels[y:y + h, x:x + w] == i
                    if over is not None:
                        if over[y:y + h, x:x + w][on].max() < self.margin + self.tiny_margin:
                            continue
                    elif r8[y:y + h, x:x + w][on].max() < tiny:
                        continue
                if area > self.max_area:
                    big = True
                else:
                    spots += 1
                    if best is None or area > best[0]:
                        best = (area, cents[i], i)
        if spots > self.max_spots or (big and self.reject_big):  # the picture changed (e.g. a title appeared), not a laser
            best = None
            if self.stuck_frames:
                # (walls) and learn the change straight away: the background never learns under a
                # blob, so a lamp left on kept every later frame 'changed' and no shot fired again
                self.bg[blob > 0] = r[blob > 0]
        if best is None:  # learn the picture's brightness (frames with a dot candidate are skipped)
            px = r8[::2, ::2][self.mask[::2, ::2] > 0] if self.mask is not None else r8[::2, ::2].ravel()
            if px.size > 10:
                self.tops.append(int(np.partition(px, -10)[-10]))
                if len(self.tops) >= 15:
                    self.content = float(np.percentile(self.tops, 75))
        self.held = None
        if best is None:
            self.quiet += 1
            if self.quiet >= self.rearm_frames:
                self.armed = True
            return None
        self.area = int(best[0])
        self.quiet = 0
        if not self.armed and self.stuck_frames:
            self.stuck += 1
            if self.stuck >= self.stuck_frames:
                self.bg[blob > 0] = r[blob > 0]
                self.stuck = 0
        if not self.armed:
            self.held = (float(best[1][0]) + ox, float(best[1][1]) + oy)
            return None
        self.armed = False
        self.stuck = 0
        self.shot_peak = int(r8[labels == best[2]].max())
        return float(best[1][0]) + ox, float(best[1][1]) + oy
