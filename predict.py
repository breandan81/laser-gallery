"""Frame matching: predict what the camera should see from what the page drew, so a shot is only
what's brighter than the picture itself can be.

The page sends a display list of every other frame it draws (static/dlist.js) with its draw time;
render.py turns it into a GRID_W x GRID_H picture (red, green and blue, max-pooled from 3x that).
Nothing is read back on the TV, so it costs the game nothing. All three matter: the camera's colour filters
leak, so green and blue in the picture show up in the red channel the detector watches, and by
different amounts; the table below learns how much from the real camera and projector. For each camera frame we
take the page frames that were on screen when it was exposed (drawn `delay` ms earlier, with some
slack either side) and keep their per-cell maximum: an upper envelope that covers moving sprites,
screen shake and timing jitter. A learned table turns page values into the brightest the camera
reads for them (projector + camera response, room light), and that is spread a cell either way
(alignment slack) and mapped onto the camera's pixels. The detector then only counts spots well
above it, so the bar is low where the picture is dark and high only where it's bright.

The table is learned all the time from frames without a shot: per (page red, green, blue) bin, a decaying histogram of what the camera read in those cells; its high percentile is the
bin's ceiling. Bins with too little data read 255 (no shots there) until they fill in."""
import collections
import threading

import cv2
import numpy as np

GRID_W, GRID_H = 160, 90
R_BINS, G_BINS, B_BINS = 16, 8, 4
MIN_COUNT = 40        # samples before a bin's ceiling is trusted
PERCENTILE = 0.998    # of what the camera read in a bin
DECAY = 0.985         # per refresh (~1 s): old picture/lighting fades out over a minute or so
EARLY, LATE = 45, 25  # ms of slack around the frame on screen: page timing and exposure jitter


class Predictor:
    def __init__(self):
        self.lock = threading.Lock()
        self.pages = collections.deque(maxlen=90)  # (draw ms on the server clock, (3, h, w) rgb)
        self.offsets = collections.deque(maxlen=300)  # server arrival - page time, ms
        self.hist = np.zeros((R_BINS, G_BINS, B_BINS, 256), np.float32)
        self.ceiling = np.full((R_BINS, G_BINS, B_BINS), 255, np.float32)
        self.learned = 0
        self.box = None
        self.last_refresh = 0.0
        self.recording = None  # a list while the server records page frames

    def reset(self):
        """Forget what the camera read: after an exposure/gain change the old readings no longer apply
        (the ceiling is a high percentile of a slowly decaying histogram, so stale bright readings would
        otherwise keep blocking shots on bright colours for ~7 minutes)."""
        with self.lock:
            self.hist[:] = 0
            self.ceiling[:] = 255
            self.learned = 0

    # ---- page frames (the render thread)
    def add_page(self, page_t, arrival_ms, planes):
        """planes: (3, GRID_H, GRID_W) uint8 RGB of the frame the page drew at page_t (page clock),
        whose display list reached us at arrival_ms (our clock)."""
        with self.lock:
            self.offsets.append(arrival_ms - page_t)
            # the page clock to ours: the quickest delivery is closest to the true offset
            drawn = page_t + min(self.offsets)
            self.pages.append((drawn, planes))
            if self.recording is not None:
                self.recording.append((drawn, planes))

    def fresh(self, now_ms):
        with self.lock:
            return bool(self.pages) and now_ms - self.pages[-1][0] < 400

    # ---- geometry (camera thread)
    def set_geometry(self, H, box):
        """H: camera px -> normalised viewport; box: (x, y, w, h) of the camera region we look at."""
        self.box = box
        if H is None or box is None:
            self.map_x = self.map_y = None
            return
        x0, y0, w, h = box
        xs, ys = np.meshgrid(np.arange(x0, x0 + w, dtype=np.float64), np.arange(y0, y0 + h, dtype=np.float64))
        pts = np.stack([xs.ravel(), ys.ravel(), np.ones(xs.size)])
        n = H @ pts
        u, v = n[0] / n[2], n[1] / n[2]
        # camera pixel -> grid coordinates (cell centres at integers)
        self.map_x = (u * GRID_W - 0.5).reshape(h, w).astype(np.float32)
        self.map_y = (v * GRID_H - 0.5).reshape(h, w).astype(np.float32)
        # grid cell centre -> camera pixel (box coordinates), for learning
        Hi = np.linalg.inv(H)
        gx, gy = np.meshgrid((np.arange(GRID_W) + 0.5) / GRID_W, (np.arange(GRID_H) + 0.5) / GRID_H)
        c = Hi @ np.stack([gx.ravel(), gy.ravel(), np.ones(gx.size)])
        self.cell_x = (c[0] / c[2] - x0).reshape(GRID_H, GRID_W).astype(np.float32)
        self.cell_y = (c[1] / c[2] - y0).reshape(GRID_H, GRID_W).astype(np.float32)
        # how many camera px a cell spans: the window we take the camera's max over when learning
        self.cell_px = max(3, int(round(w / GRID_W)) | 1)

    # ---- the picture on screen for a camera frame
    def envelope(self, cam_ms, delay_ms):
        """Per-cell max of the page frames on screen while this camera frame was exposed, or None."""
        lo, hi = cam_ms - delay_ms - EARLY, cam_ms - delay_ms + LATE
        with self.lock:
            frames = [p for t, p in self.pages if lo <= t <= hi]
            if not frames:  # nothing drawn in the window (a hitch): the last frame drawn before it
                before = [(t, p) for t, p in self.pages if t < lo]
                if not before or lo - before[-1][0] > 150:
                    return None
                frames = [before[-1][1]]
        env = frames[0].copy()
        for p in frames[1:]:
            np.maximum(env, p, out=env)
        return env

    def expected(self, env):
        """The brightest the camera should read at each pixel of the box, given the page envelope."""
        if self.map_x is None:
            return None
        cells = self.ceiling[self.bins(env)]
        cells = cv2.dilate(cells, np.ones((3, 3), np.uint8))  # a cell of alignment slack each way
        return cv2.remap(cells, self.map_x, self.map_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

    def learn(self, env, red_box, now_s):
        """A frame without a shot: what the camera read in each cell, against what the page drew."""
        if self.map_x is None:
            return
        k = self.cell_px
        peak = cv2.dilate(red_box, np.ones((k, k), np.uint8))
        cam = cv2.remap(peak, self.cell_x, self.cell_y, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        inside = (self.cell_x >= 0) & (self.cell_y >= 0) & (self.cell_x < red_box.shape[1]) & (self.cell_y < red_box.shape[0])
        ri, gi, bi = self.bins(env)
        np.add.at(self.hist, (ri[inside], gi[inside], bi[inside], cam[inside]), 1)
        self.learned += 1
        if now_s - self.last_refresh > 1:
            self.last_refresh = now_s
            self.refresh()

    def refresh(self):
        self.hist *= DECAY
        counts = self.hist.sum(-1)
        cum = np.cumsum(self.hist, -1)
        top = (cum < counts[..., None] * PERCENTILE).sum(-1).astype(np.float32)
        # each bin stands on its own data: no smoothing across bins. (A cell half covered by something
        # white shows on the page copy as a mid grey but reads white on the camera, so mid-grey bins
        # can rightly learn 255; spreading that to every brighter bin blocked shots on plain floors.)
        self.ceiling = np.where(counts >= MIN_COUNT, top, 255).astype(np.float32)

    @staticmethod
    def bins(env):
        return env[0] >> 4, env[1] >> 5, env[2] >> 6

    def ready(self):
        return self.learned >= 60  # (bins still unknown read 255: no shots there yet)

    def summary(self):
        c = self.ceiling
        return {'learned': self.learned, 'black': int(c[0, 0, 0]), 'red': int(c[-1, 0, 0]), 'green': int(c[0, -1, 0]),
                'blue': int(c[0, 0, -1]), 'white': int(c[-1, -1, -1]), 'known_bins': int((self.hist.sum(-1) >= MIN_COUNT).sum())}
