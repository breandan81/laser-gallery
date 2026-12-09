#!/usr/bin/env python3
"""Laser Gallery server: watches the projector screen with a webcam, spots laser shots,
and pushes them to the game page over a websocket. Also serves the game and a debug view."""
import asyncio
import collections
import json
import os
import pathlib
import queue
import threading
import time

import cv2
import numpy as np
from aiohttp import web

from detector import Detector, find_screen, from_norm, level_for, picture_top, to_norm, viewport_mask, white_level
from predict import Predictor
from render import Renderer
import walltargets

ROOT = pathlib.Path(__file__).resolve().parent
STATIC = ROOT / 'static'
# LG_CONFIG / LG_PORT let tests run a second, camera-less copy (tests/local_server.sh)
CONFIG_PATH = pathlib.Path(os.environ.get('LG_CONFIG', ROOT / 'config.json'))
PORT = int(os.environ.get('LG_PORT', 8452))
GUN_PORT = int(os.environ.get('LG_GUN_PORT', 8453))  # UDP: the trainer gun's broadcasts
DEFAULTS = {
    'device': '/dev/video0', 'width': 1280, 'height': 720, 'fps': 30,
    'exposure': 167,   # V4L2 exposure_absolute (100 us units): one 60 Hz period, so the DLP colour cycle averages out
    'gain': 0,
    'level': 215,      # red-channel brightness a laser dot must reach; set by calibration
    'H': None,         # camera px -> normalised viewport coords, from calibration
    'cal_view': None,  # [w, h] of the game viewport when calibrated
    'debug_view': False,  # serve /debug + /stream.mjpg (live camera video of the room) on the LAN
    # paper targets on the wall (walltargets.py): shoot one while no game is running to switch the
    # office light / projector through the LCARS server. The camera then stays on all the time.
    'walls': True,
    'walls_resume_at': None,     # (epoch s) the home page's timed pause ends
    'lcars_url': 'http://localhost:8080', 'lcars_plug': 'office',
    'wall_targets': [],   # last found: [{'id', 'action', 'marker', 'zone'}] in camera px
}
SETTINGS = ('exposure', 'gain', 'level')
# calibration tries these (longest first; 167 = one 60 Hz period, 83 = half) until the test picture
# is at or below SCENE_TARGET
EXPOSURES = (167, 125, 83, 56, 42, 28)
SCENE_TARGET = 170  # calibration: the test picture's highlights must stay at or below this
SHOT_TARGETS = [(0.5, 0.45), (0.22, 0.3), (0.78, 0.3), (0.22, 0.7), (0.78, 0.7)]  # calibration shots
SHOT_GAP = 30       # the laser must read at least this much brighter than the picture's highlights
SHOT_NEAR = 0.15    # a calibration shot must land this close to its target (fraction of the screen)
SHOT_WAIT = 20      # seconds to wait for a calibration shot before trying a shorter exposure
SHOT_MIN = 3        # calibration needs at least this many shots
SHOT_BAR = 25       # a calibration shot must read this much above the picture's highlights
CONTENT_MAX = 185  # in play, the picture's persistent highlights (Detector.content) above this -> shorter exposure
# shots: 'classic' (one bar for the whole screen), 'predict' (over the picture the page says it drew,
# predict.py; classic while no page frames are coming) or 'shadow' (classic decides, predict is logged)
DETECT_MODE = os.environ.get('LG_DETECT', 'predict')
PULL_KEEP = 200    # rec/pulls/: camera frames around each trainer-gun trigger pull (newest kept)
PULL_WINDOW = (-0.3, 0.5)  # s around the pull's arrival (the UDP can arrive ~140 ms after the camera saw the dot)
RECORD_S = 45      # a recording of matched camera + page frames, for tuning the prediction offline
IDLE_AFTER = 60  # s with no game page open before the camera is switched off
WALL_SCAN_EVERY = 300   # s between marker scans while idle (auto exposure for a moment)
WALL_SCAN_SETTLE = 2.5  # s for auto exposure to settle before reading the markers
WALL_SHEET_RISE_MAX = 8   # a shot's sheet as a whole may not have brightened more than this (see sheet_rise)
WALL_MIN_AREA = 4         # a shot on a sheet covers at least this many pixels
WALL_MIN_REDNESS = -0.15  # what a shot adds to a sheet must be red (see Camera.laser_like), and
WALL_MAX_RING = 0.45      # small: see Camera.laser_like
WALL_STIR_DIFF = 12       # a sheet pixel 'moved' if its red changed this much frame to frame
WALL_ROOM_STIR_MAX = 200  # ...and a hit needs fewer moved pixels than this in the room the camera sees
                          # (quarter-res, less the screen; see Camera.wall_stir)
WALL_STILL_S = 0.35       # ...in its own frame and this long before it
WALL_CONFIRM = ('projector_on', 'projector_off')   # these need two shots...
WALL_CONFIRM_S = 3.0                               # ...this close together
WALL_COOLDOWN = {'light': 1.5, 'projector_on': 3, 'projector_off': 3}  # s of ignoring shots after one fires (the detector already
# ignores a whole-picture brightness change: a shot must be a small spot brighter than the picture gets)


def filter_stderr(noise=b'Corrupt JPEG data'):
    """The webcam's MJPEG frames trip a harmless libjpeg warning on nearly every frame,
    which would flood the journal; drop those lines and pass everything else through."""
    r, w = os.pipe()
    real = os.dup(2)
    os.dup2(w, 2)

    def pump():
        with os.fdopen(r, 'rb') as f:
            for line in f:
                if noise not in line:
                    os.write(real, line)
    threading.Thread(target=pump, daemon=True).start()


def load_config():
    cfg = dict(DEFAULTS)
    if CONFIG_PATH.exists():
        cfg.update(json.loads(CONFIG_PATH.read_text()))
    cfg.pop('threshold', None)  # from the old redness detector
    return cfg


def save_config(cfg):
    CONFIG_PATH.write_text(json.dumps(cfg, indent=1))


class Camera(threading.Thread):
    """Grabs frames and runs the detector on every one; hands hits to the asyncio loop."""

    def __init__(self, cfg, on_hit, on_wall=None):
        super().__init__(daemon=True)
        self.cfg = cfg
        self.on_hit = on_hit
        self.on_wall = on_wall
        # wall targets: their own detector, over the sheets only (never the screen)
        # measured: dots on the sheets' black print read 36-63 in a dark room (white paper: 250+), so
        # on the sheets a shot is a small spot that JUMPS >= wall_jump over what it usually reads,
        # with only a token brightness floor
        self.wall_det = Detector(level=cfg.get('wall_level', 25), max_level=cfg.get('wall_level', 25),
                                 jump=cfg.get('wall_jump', 25), max_area=600, reject_big=True,
                                 stuck_frames=60)   # (~2 s)
        self.wall_quiet_until = time.monotonic() + 5.0   # ignore the sheets while starting up, and briefly after camera setting changes
        self.wall_prev_r = None
        self.wall_pending = (None, 0.0)   # (action, when): a first shot awaiting its confirming second
        self.wall_spot_j = self.wall_sheet_rise = 0.0
        self.on_wall_arm = None
        self.wall_prev_room = None
        self.room_mask = self.room_mask_src = None
        self.wall_sheet_stir = 0
        self.wall_bg_col = None
        self.wall_bright_t = 0.0
        self.wall_stirs = collections.deque(maxlen=30)   # (when, changed px) per frame
        self.wall_log_t = 0.0
        self.walls_armed = False       # set by the server: nothing running, so shots on the wall count
        self.walls_dirty = True
        self.walls_live = False        # there's a zone to watch
        self.wall_cool_until = 0.0
        self.scanning = False          # auto exposure for a moment, to read the markers
        self.scan_t0 = 0.0
        self.scan_due = time.monotonic() + 10
        self.wall_seen = (0.0, [])     # (when, targets) of the last marker read, for the aim screen
        self.aruco = walltargets.detector()
        self.mask_full = None
        self.detector = Detector(level=cfg['level'])
        self.pdet = Detector(level=cfg['level'])   # the same, judged against the predicted picture
        self.predictor = Predictor()
        self.mode = DETECT_MODE
        self.record_until = 0.0  # monotonic s; while recording, camera frames go to self.rec_queue
        self.rec_queue = queue.Queue(maxsize=120)
        self.rec_dir = None
        self.render_queue = queue.Queue(maxsize=8)  # (arrival ms, display list) from the page
        self.render_dropped = 0
        threading.Thread(target=self.render_pages, daemon=True).start()
        self.ring = collections.deque(maxlen=30)  # (now s, frame, trace row): ~1 s, for the pull clips
        self.pulls = collections.deque()           # trigger pulls (monotonic s) waiting for their frames
        self.last_pull = 0.0
        self.expected = None                       # the predicted picture for this frame (box coords)
        self.lock = threading.Lock()
        self.frame = None
        self.count = 0
        self.fps = 0.0
        self.ok = False
        self.active = threading.Event()  # set while someone is playing; the camera is off otherwise
        self.aim = False                 # aim screen open: auto exposure so the room is visible, no shots
        self.detect = True
        self.controls_dirty = True
        self.H = None
        self.new_H = cfg['H']
        self.H_dirty = True
        self.recent = []  # (time, cam_x, cam_y) for the debug overlay
        # per frame: (ms now, ms the driver captured it, brightest red pixel, shot blob area, fired, shot bar,
        #   predicted: picture known, brightest over the prediction, its blob area, it fired)
        self.trace = collections.deque(maxlen=9000)  # ~5 min

    def set_homography(self, H):
        self.new_H = H
        self.H_dirty = True

    def open(self):
        c = self.cfg
        cap = cv2.VideoCapture(c['device'], cv2.CAP_V4L2)
        if not cap.isOpened():
            return None
        cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*'MJPG'))
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, c['width'])
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, c['height'])
        cap.set(cv2.CAP_PROP_FPS, c['fps'])
        return cap

    def apply_controls(self, cap):
        c = self.cfg
        if self.aim or self.scanning:
            cap.set(cv2.CAP_PROP_AUTO_EXPOSURE, 3)  # V4L2: 3 = auto (aperture priority)
        else:
            cap.set(cv2.CAP_PROP_AUTO_EXPOSURE, 1)  # V4L2: 1 = manual
            cap.set(cv2.CAP_PROP_EXPOSURE, c['exposure'])
        cap.set(cv2.CAP_PROP_GAIN, c['gain'])
        # fixed white balance, set explicitly: with auto WB off the C310 keeps whatever temperature it
        # last had, and it has been seen holding a corrupt one (30229, range 0..10000) that wrecks the
        # colours and blows out the red channel the detector and calibration measure
        cap.set(cv2.CAP_PROP_AUTO_WB, 0)
        cap.set(cv2.CAP_PROP_WB_TEMPERATURE, c.get('wb_temperature', 4000))
        self.detector.level = c['level']
        self.detector.laser_cap = c.get('laser', 263) - 8
        self.detector.reset()
        self.pdet.level, self.pdet.laser_cap = self.detector.level, self.detector.laser_cap
        self.pdet.reset()
        settings = (self.aim or self.scanning, c['exposure'], c['gain'])
        if settings != getattr(self, 'learned_at', None):  # the camera reads differently now: relearn
            if getattr(self, 'learned_at', None) is not None:
                print(f'camera settings {self.learned_at} -> {settings}: predictor relearns', flush=True)
            self.learned_at = settings
            self.predictor.reset()
        # the sheets get their own, fixed bar: paper doesn't glow like the projected picture, and on a
        # sheet's black print the dot reads far dimmer than the screen's bar (a shot still has to be a
        # small spot that jumps well above what that spot usually reads)
        self.wall_det.level = self.wall_det.max_level = c.get('wall_level', 25)
        self.wall_det.jump = c.get('wall_jump', 25)
        self.wall_quiet_until = time.monotonic() + 1.0   # (the first frames after an exposure change jump)
        self.wall_det.reset()

    # ---- wall targets
    def read_markers(self, frame):
        """Find the target sheets and merge them in: a sheet read replaces its old zone (moved), a
        sheet not read keeps it. Never forgotten: small sheets read on some frames and not others,
        and in a dark room none read at all, but the sheets are still there and the laser still
        shows on them."""
        found = walltargets.find_targets(frame, self.aruco)
        self.wall_seen = (time.monotonic(), found)
        old = self.cfg.get('wall_targets') or []
        got = {t['action'] for t in found}
        new = found + [t for t in old if t['action'] not in got]
        def same(a, b):   # (camera jitter moves the corners a pixel or two: not worth a save)
            za = {t['action']: np.float32(t['zone']) for t in a}
            zb = {t['action']: np.float32(t['zone']) for t in b}
            return za.keys() == zb.keys() and all(np.abs(za[k] - zb[k]).max() < 3 for k in za)
        if not same(new, old):
            self.cfg['wall_targets'] = new
            save_config(self.cfg)
            self.walls_dirty = True
            print('wall targets:', ', '.join(t['action'] for t in new) or 'none', flush=True)

    def save_wall_hit(self, frame, hit, action):
        """Evidence for every wall shot, to tell real hits from misfires (screen spill on the sheets in
        a dark room): rec/wall/<time>_<action>.png = the camera at the hit | what that area usually
        reads (the learned background), 120 px around the spot, enlarged 3x, + the log line."""
        try:
            d = ROOT / 'rec' / 'wall'
            d.mkdir(parents=True, exist_ok=True)
            x, y = int(hit[0]), int(hit[1])
            x0, y0 = max(0, x - 60), max(0, y - 60)
            crop = frame[y0:y + 60, x0:x + 60]
            det = self.wall_det
            bg = np.zeros_like(crop)
            if det.bg is not None and det.box is not None:
                ox, oy = det.box[:2]
                by0, bx0 = max(0, y0 - oy), max(0, x0 - ox)
                b = det.bg[by0:max(0, y + 60 - oy), bx0:max(0, x + 60 - ox)]
                py, px = by0 + oy - y0, bx0 + ox - x0          # where the box's part lands in the crop
                b = b[:crop.shape[0] - py, :crop.shape[1] - px]
                bg[py:py + b.shape[0], px:px + b.shape[1]] = np.clip(b, 0, 255).astype(np.uint8)[..., None]   # (red, shown grey)
            pair = np.hstack([crop, bg]).astype(np.float32)
            pair = pair * (255.0 / max(16.0, float(pair.max())))   # dark rooms read near 0: stretch to see anything
            img = cv2.resize(pair.astype(np.uint8), None, fx=3, fy=3, interpolation=cv2.INTER_NEAREST)
            name = time.strftime('%Y%m%d-%H%M%S') + f'.{int(time.time() * 1000) % 1000:03d}_{action}'
            cv2.imwrite(str(d / f'{name}.png'), img)
            with open(d / 'hits.log', 'a') as f:
                f.write(f'{name} at {x},{y} brightest {det.shot_peak} area {det.area} bar {det.bar()} jump {det.jump}'
                        f' spot_jump {self.wall_spot_j:.0f} sheet_rise {self.wall_sheet_rise:.1f}\n')
        except Exception as e:
            print('wall hit not saved:', e, flush=True)

    def wall_stir(self, frame, now, hit):
        """How many sheet pixels changed since the last frame (red, by > WALL_STIR_DIFF), leaving
        out the shot itself. A laser shot comes out of a still scene; a hand waving in front of the
        camera (2026-11-10: fired the light), a lamp, or a movie's cut stirs hundreds-thousands."""
        d = self.wall_det
        if d.box is None:
            self.wall_prev_r = None
            return 0
        ox, oy, w, h = d.box
        red = frame[oy:oy + h, ox:ox + w, 2]
        prev, self.wall_prev_r = self.wall_prev_r, red.copy()
        if prev is None or prev.shape != red.shape:
            return 0
        moved = (cv2.absdiff(red, prev) > WALL_STIR_DIFF).astype(np.uint8)
        if d.mask is not None:
            moved &= d.mask
        if hit is not None:
            cv2.circle(moved, (int(hit[0]) - ox, int(hit[1]) - oy), 12, 0, -1)
        n = int(cv2.countNonZero(moved))
        # a slow colour picture of the sheets as they usually read: what a shot ADDS is the test of
        # its colour (laser_like); and a sheet brightness report now and then (saturated paper can't
        # show a dot)
        box = frame[oy:oy + h, ox:ox + w].astype(np.float32)
        if self.wall_bg_col is None or self.wall_bg_col.shape != box.shape:
            self.wall_bg_col = box.copy()
        elif hit is None:
            cv2.accumulateWeighted(box, self.wall_bg_col, 0.1)
        if now - self.wall_bright_t > 60 and d.mask is not None:
            self.wall_bright_t = now
            rr = red[d.mask > 0]
            print(f'wall sheets read: red median {int(np.median(rr))}, 99th {int(np.percentile(rr, 99))}, '
                  f'saturated {100 * float(np.mean(rr >= 250)):.1f}%', flush=True)
        # and the whole room the camera sees, less the projected screen (video): someone standing up
        # (2026-11-10: fired it twice) may hardly touch the sheets but moves a lot elsewhere
        small = cv2.resize(frame[..., 2], None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
        if self.room_mask is None or self.room_mask.shape != small.shape or self.room_mask_src is not self.mask_full:
            self.room_mask_src = self.mask_full
            if self.mask_full is not None:
                scr = cv2.resize(self.mask_full, (small.shape[1], small.shape[0]), interpolation=cv2.INTER_NEAREST)
                scr = cv2.dilate((scr > 0).astype(np.uint8), np.ones((9, 9), np.uint8))   # + its glowing rim
                self.room_mask = (1 - scr).astype(np.uint8)
            else:
                self.room_mask = np.ones(small.shape, np.uint8)
        rprev, self.wall_prev_room = self.wall_prev_room, small
        room = 0
        if rprev is not None and rprev.shape == small.shape:
            rm = (cv2.absdiff(small, rprev) > WALL_STIR_DIFF).astype(np.uint8) & self.room_mask
            if hit is not None:
                cv2.circle(rm, (int(hit[0]) // 4, int(hit[1]) // 4), 4, 0, -1)
            room = int(cv2.countNonZero(rm))
        # (the sheets' own full-res count `n` is logged only: on 2026-11-10 real shots read 180-550
        # there, the dot's own trail and glow; the room count at quarter-res barely sees a dot (67-96
        # while shooting) but a hand or a body covers hundreds)
        self.wall_sheet_stir = n
        self.wall_stirs.append((now, room))
        return room

    def sheet_rise(self, t):
        """How much the shot's own sheet as a whole brightened this frame (median jump over it).
        2026-11-11: screen light brightening a whole sheet left a coloured icon on it (the yellow bulb,
        the red/green power symbols) 25 over its background and red enough: 5 false light toggles in
        an afternoon. A laser dot stands out from a steady sheet; it hardly moves the median."""
        d = self.wall_det
        if d.score is None or d.box is None:
            return 0.0
        ox, oy, w, h = d.box
        m = np.zeros((h, w), np.uint8)
        cv2.fillConvexPoly(m, np.int32(np.round(np.float32(t['zone']) - [ox, oy])), 1)
        if d.mask is not None:
            m &= d.mask
        v = d.score[m > 0]
        return float(np.median(v)) if v.size else 0.0

    def laser_like(self, frame, hit):
        """Screen spill vs the laser, on a sheet (measured 2026-11-10 on 171 real hits and 2 misfires
        in a dark room with the projector on): the laser is a RED spot on a quiet sheet; spill is
        the picture's colour (the misfires: cyan) brightening a broad patch.
          redness = mean(R - max(G, B)) / mean(max(R, G, B)) over the spot: real >= -0.24, spill -0.40, -0.49
          ring    = 90th pct jump 8-20 px around / the spot's jump:     real <= 0.39, spill 0.46, 0.50
        -> (ok, why)"""
        x, y = int(hit[0]), int(hit[1])
        H, W = frame.shape[:2]
        x0, y0, x1, y1 = max(0, x - 3), max(0, y - 3), min(W, x + 4), min(H, y + 4)
        sp = frame[y0:y1, x0:x1].astype(np.float32)
        d0 = self.wall_det
        if self.wall_bg_col is not None and d0.box is not None:
            ox, oy = d0.box[:2]
            bgc = self.wall_bg_col[y0 - oy:y1 - oy, x0 - ox:x1 - ox]
            if bgc.shape == sp.shape:
                sp = np.clip(sp - bgc, 0, None)   # what the shot added (2026-11-10: at exposure 83 the dot
                # itself read cyan-white on screen-lit paper, -0.37..-0.47, like spill)
        b, g, r = sp[..., 0], sp[..., 1], sp[..., 2]
        top = np.maximum(np.maximum(r, g), b)
        lit = top > 8
        if not lit.any():
            lit = top >= 0
        redness = float(np.mean((r - np.maximum(g, b))[lit]) / max(1.0, float(np.mean(top[lit]))))
        ring = 0.0
        d = self.wall_det
        if d.score is not None:
            ox, oy = d.offset
            sc = d.score
            cx, cy = x - ox, y - oy
            yy, xx = np.ogrid[:sc.shape[0], :sc.shape[1]]
            dist = np.hypot(xx - cx, yy - cy)
            spot_j = float(sc[dist <= 3].max()) if (dist <= 3).any() else 0.0
            self.wall_spot_j = spot_j
            ann = (dist >= 8) & (dist <= 20)
            if ann.any() and spot_j > 0:
                ring = float(np.percentile(sc[ann], 90)) / spot_j
        if redness < WALL_MIN_REDNESS:
            return False, f'not red (redness {redness:.2f}, ring {ring:.2f}): screen light'
        if ring > WALL_MAX_RING:
            return False, f'broad (ring {ring:.2f}, redness {redness:.2f}): screen light'
        return True, ''

    def walls_step(self, frame, now):
        """Per frame while the walls are armed (idle): scan now and then, else watch the sheets."""
        if self.scanning:
            if now - self.scan_t0 >= WALL_SCAN_SETTLE:
                self.read_markers(frame)
                self.scanning = False
                self.controls_dirty = True
            return
        if now >= self.scan_due:
            self.scan_due = now + WALL_SCAN_EVERY
            self.scanning, self.scan_t0 = True, now
            self.controls_dirty = True
            return
        if not self.walls_live:
            return
        hit = self.wall_det.process(frame)   # (always: keeps its background learned through a light change)
        d = self.wall_det
        stir_now = self.wall_stir(frame, now, hit)
        if d.score is not None and now - self.wall_log_t > 0.3:   # what a dot reads on the sheets, for tuning wall_level
            jump = float(cv2.minMaxLoc(d.score, d.mask)[1])
            if jump > 30:
                self.wall_log_t = now
                print(f'wall spot: brightest {d.peak}, jump {jump:.0f} (bar {d.bar()}){" -> HIT" if hit else ""}', flush=True)
        if hit and now >= max(self.wall_cool_until, self.wall_quiet_until):
            t = walltargets.target_at(self.cfg.get('wall_targets') or [], *hit)
            self.wall_spot_j = 0.0
            ok, why = self.laser_like(frame, hit) if t else (False, '')
            self.wall_sheet_rise = self.sheet_rise(t) if t else 0.0
            if t and ok and (self.wall_sheet_rise > WALL_SHEET_RISE_MAX
                             or self.wall_spot_j - max(0.0, self.wall_sheet_rise) < self.wall_det.jump):
                ok, why = False, (f'the whole sheet brightened (by {self.wall_sheet_rise:.0f}; spot {self.wall_spot_j:.0f}):'
                                  ' screen light, not the laser')
            if t and ok and self.wall_det.area < WALL_MIN_AREA:
                # (2026-11-10: every false trigger that day was 1-2 px, a glint on something shiny
                # flickering in the lamp light; real shots, even on black print, are 4+)
                ok, why = False, f'too small ({self.wall_det.area} px): a glint, not the laser'
            before = max((n for w, n in self.wall_stirs if now - WALL_STILL_S <= w < now), default=0)
            if t:
                print(f'wall spot on {t["action"]}: room stir {stir_now} now, {before} before (limit {WALL_ROOM_STIR_MAX}; sheet {self.wall_sheet_stir}; sheet rise {self.wall_sheet_rise:.1f}, spot {self.wall_spot_j:.0f})', flush=True)
            if t and ok and max(stir_now, before) > WALL_ROOM_STIR_MAX:
                ok, why = False, f'the scene was moving (stir {stir_now} now, {before} before): something moved (a person?), not the laser'
            if t and not ok:
                print(f'wall spot on {t["action"]} ignored: {why}', flush=True)
                self.save_wall_hit(frame, hit, t['action'] + '_IGNORED')
                t = None
            if t and self.on_wall:
                a = t['action']
                self.save_wall_hit(frame, hit, a)
                self.recent = self.recent[-9:] + [(now, *hit)]
                pa, pt = self.wall_pending
                if a in WALL_CONFIRM and not (pa == a and now - pt <= WALL_CONFIRM_S):
                    # the projector: a first shot only arms it; a second on the same sheet within
                    # WALL_CONFIRM_S switches it (a stray glint can't power-cycle the projector)
                    self.wall_pending = (a, now)
                    self.wall_cool_until = now + 0.3
                    print(f'wall target armed: {a} (shoot again within {WALL_CONFIRM_S:g} s)', flush=True)
                    if self.on_wall_arm:
                        self.on_wall_arm(a)
                    return
                self.wall_pending = (None, 0.0)
                self.wall_cool_until = now + WALL_COOLDOWN.get(a, 6)
                self.on_wall(a)

    def check_exposure(self):
        """If the game picture itself stays brighter than calibration allows (the projector can show
        brighter than the full-white calibration screen), step to the next shorter exposure so the
        laser keeps its headroom."""
        # only well past what calibration measured: its test picture and a game's menu read a bit
        # differently, and stepping straight after a good calibration undid it
        limit = max(CONTENT_MAX, self.cfg.get('white', 0) * 1.3)
        if self.detector.content > limit and len(self.detector.tops) == self.detector.tops.maxlen:
            shorter = [e for e in EXPOSURES if e < self.cfg['exposure']]
            if shorter:
                print(f'picture brightness {self.detector.content:.0f} > {limit:.0f}: exposure '
                      f'{self.cfg["exposure"]} -> {shorter[0]}', flush=True)
                self.cfg['exposure'] = shorter[0]
                # the calibrated levels stay put: the camera doesn't dim linearly (the picture's
                # highlights still read high), and scaling the shot level down with the exposure
                # let the picture fire phantom shots. Worst case now is a missed shot; recalibrate.
                save_config(self.cfg)
                print('  (shot level kept at', self.cfg.get('level'), '- recalibrate to re-measure)', flush=True)
                self.controls_dirty = True  # applying resets the detector (and its brightness window)

    def predicted(self, frame, now):
        """The shot detector against the picture the page drew. Returns (shot or None, picture known)."""
        P, now_ms = self.predictor, now * 1000
        self.expected = None
        if not P.fresh(now_ms):
            return None, False
        env = P.envelope(now_ms, self.cfg.get('lag_ms') or 120)
        if env is None:
            return None, False
        expected = P.expected(env) if P.ready() else None
        if expected is None:
            self.pdet.over_peak = 0
            self.pdet.area = 0
            phit = None
        else:
            phit = self.pdet.process(frame, expected)
        self.expected = expected
        x, y, w, h = self.detector.box
        red = frame[y:y + h, x:x + w, 2]
        if self.detector.area == 0 and self.pdet.area == 0 and self.count % 2 == 0:  # no shot: learn
            P.learn(env, red, now)
        if now < self.record_until:
            try:
                self.rec_queue.put_nowait((now_ms, np.where(self.detector.mask > 0, red, 0).astype(np.uint8)))
            except queue.Full:
                pass
        return phit, expected is not None

    def render_pages(self):
        """Display lists from the page -> pictures for the predictor (its own thread: ~ms each)."""
        renderer = Renderer(STATIC)
        times, since = [], time.monotonic()
        while True:
            arrival, dl = self.render_queue.get()
            t = time.perf_counter()
            try:
                self.predictor.add_page(float(dl['t']), arrival, renderer.render(dl))
            except (KeyError, TypeError, ValueError) as e:
                print('display list skipped:', e, flush=True)
            times.append((time.perf_counter() - t) * 1000)
            if time.monotonic() - since > 10:  # how the renderer keeps up
                print(f'display lists: rendered {len(times)} in {time.monotonic() - since:.0f} s, dropped '
                      f'{self.render_dropped}, render ms median {np.median(times):.1f} max {max(times):.0f}, '
                      f'{len(renderer.images)} images loaded', flush=True)
                times, since, self.render_dropped = [], time.monotonic(), 0

    def start_recording(self, seconds=RECORD_S):
        if self.H is None or self.detector.box is None or time.monotonic() < self.record_until:
            return None
        d = ROOT / 'rec' / time.strftime('%Y%m%d-%H%M%S')
        d.mkdir(parents=True, exist_ok=True)
        self.rec_dir = d
        (d / 'meta.json').write_text(json.dumps({'H': self.H.tolist(), 'box': list(map(int, self.detector.box)),
                                                 'lag_ms': self.cfg.get('lag_ms'), 'exposure': self.cfg['exposure'],
                                                 'level': self.cfg['level'], 'laser': self.cfg.get('laser')}))
        self.predictor.recording = []
        self.record_until = time.monotonic() + seconds
        threading.Thread(target=self.write_recording, args=(d, self.record_until), daemon=True).start()
        print(f'recording {seconds} s of camera + page frames to {d}', flush=True)
        return d

    def write_recording(self, d, until):
        while time.monotonic() < until + 1 or not self.rec_queue.empty():
            try:
                t, red = self.rec_queue.get(timeout=0.5)
            except queue.Empty:
                continue
            cv2.imwrite(str(d / f'cam_{t:.1f}.png'), red, [cv2.IMWRITE_PNG_COMPRESSION, 1])
        pages, self.predictor.recording = self.predictor.recording, None
        if pages:
            np.savez_compressed(d / 'pages.npz', t=np.array([t for t, _ in pages]), rgb=np.stack([p for _, p in pages]))
        (d / 'trace.json').write_text(json.dumps([f for f in self.trace if f[0] >= (until - RECORD_S - 1) * 1000]))
        print(f'recording done: {d} ({len(pages or [])} page frames)', flush=True)

    def run(self):
        while True:
            self.active.wait()
            cap = self.open()
            if cap is None:
                self.ok = False
                time.sleep(2)
                continue
            self.controls_dirty = True
            t0, n = time.monotonic(), 0
            while self.active.is_set():
                if self.controls_dirty:
                    self.controls_dirty = False
                    self.apply_controls(cap)
                good, frame = cap.read()
                if not good:
                    break
                self.ok = True
                now = time.monotonic()
                n += 1
                if now - t0 >= 1:
                    self.fps, t0, n = n / (now - t0), now, 0
                if self.H_dirty:
                    self.H_dirty = False
                    self.H = None if self.new_H is None else np.array(self.new_H, dtype=np.float64)
                    self.mask_full = None if self.H is None else viewport_mask(self.H, frame.shape)
                    self.detector.set_mask(self.mask_full)
                    self.pdet.set_mask(self.mask_full)
                    self.predictor.set_geometry(self.H, self.detector.box)
                    self.walls_dirty = True
                if self.walls_dirty:
                    self.walls_dirty = False
                    wm = walltargets.zone_mask(self.cfg.get('wall_targets') or [], frame.shape, self.mask_full)
                    self.walls_live = bool(wm.any())
                    self.wall_det.set_mask(wm if self.walls_live else None)
                if self.aim:   # the aim screen: auto exposure already, so read the markers twice a second
                    if now - self.wall_seen[0] >= 0.5:
                        self.read_markers(frame)
                if not self.aim and (self.walls_armed or self.scanning):
                    self.walls_step(frame, now)
                if self.scanning:   # the picture's exposure is all wrong for shots meanwhile
                    with self.lock:
                        self.frame = frame
                        self.count += 1
                    continue
                hit = chit = self.detector.process(frame) if self.detect and not self.aim else None
                phit, known = None, False
                if self.detect and not self.aim and self.H is not None:
                    phit, known = self.predicted(frame, now)
                    if self.mode == 'predict' and known:
                        hit = phit
                        if chit and not phit and self.unlearned_at(chit):
                            hit = chit  # the predictor hasn't learned that colour yet: the classic bar decides
                            print('shot: classic HIT counted (predictor has not learned that colour yet)', flush=True)
                if self.detect and not self.aim:
                    self.check_exposure()
                self.trace.append((round(now * 1000, 1), round(cap.get(cv2.CAP_PROP_POS_MSEC), 1),
                                   round(self.detector.peak), self.detector.area, hit is not None,
                                   self.detector.bar(), known, self.pdet.over_peak if known else 0,
                                   self.pdet.area if known else 0, phit is not None))
                self.ring.append((now, frame, self.trace[-1]))
                if self.pulls and now - self.pulls[0] > PULL_WINDOW[1]:
                    self.report_pull(self.pulls.popleft())
                if known and (chit or phit):  # the two detectors side by side, for tuning
                    print(f'shot: classic {"HIT " if chit else "-   "} predicted {"HIT " if phit else "-   "}'
                          f'peak {self.detector.peak} bar {self.detector.bar()} over {self.pdet.over_peak}', flush=True)
                with self.lock:
                    self.frame = frame
                    self.count += 1
                if hit:
                    self.recent = self.recent[-9:] + [(now, *hit)]
                    if self.H is not None:
                        self.on_hit(*to_norm(self.H, *hit))
                elif self.detect and not self.aim and self.H is not None:
                    # a beam held on (the machine gun): where the dot is now, every frame
                    held = self.pdet.held if (self.mode == 'predict' and known) else self.detector.held
                    if held is not None:
                        self.on_hit(*to_norm(self.H, *held), kind='beam')
            self.ok = False
            self.fps = 0.0
            with self.lock:
                self.frame = None
            cap.release()
            if self.active.is_set():
                time.sleep(1)  # read failed; retry

    def latest(self):
        with self.lock:
            return self.count, self.frame

    def unlearned_at(self, pt):
        """Is the predicted picture at this camera point a colour the predictor hasn't learned (reads 255)?"""
        e = self.expected
        if e is None:
            return False
        ox, oy = self.pdet.offset
        x, y = int(round(pt[0] - ox)), int(round(pt[1] - oy))
        return 0 <= y < e.shape[0] and 0 <= x < e.shape[1] and e[y, x] >= 250

    def note_pull(self):
        """The trainer gun says its trigger was pulled (UDP, any thread). Duplicates (two interfaces) dropped."""
        now = time.monotonic()
        if now - self.last_pull > 0.03:
            self.last_pull = now
            self.pulls.append(now)

    def report_pull(self, t):
        """Half a second after a pull: did the camera see a dot, and did it count? Log it, save the frames."""
        rows = [(n, f, r) for n, f, r in self.ring if t + PULL_WINDOW[0] <= n <= t + PULL_WINDOW[1]]
        if not rows:
            return
        # trace row: now_ms, cam_ms, peak, area, hit, bar, known, over, parea, phit
        peak = max(r[2] for _, _, r in rows)
        over = max(r[7] for _, _, r in rows)
        counted = any(r[4] for _, _, r in rows)
        bar = rows[0][2][5]
        seen = counted or over >= 40 or peak >= bar
        verdict = 'dot COUNTED' if counted else 'dot SEEN, not counted' if seen else 'NO DOT'
        first = next(((n - t) * 1000 for n, _, r in rows if r[4] or r[7] >= 40 or r[2] >= bar), None)
        self.pull_n = getattr(self, 'pull_n', 0) + 1
        stamp = time.strftime('%Y%m%d-%H%M%S') + f'-{self.pull_n:04d}'
        print(f'pull: {verdict}  peak {peak} bar {bar} over {over}'
              + (f' first seen {first:+.0f} ms' if first is not None else '') + f'  -> rec/pulls/{stamp}', flush=True)
        box = self.detector.box
        threading.Thread(target=self.write_pull, args=(stamp, t, rows, box, verdict), daemon=True).start()

    @staticmethod
    def write_pull(stamp, t, rows, box, verdict):
        root = ROOT / 'rec' / 'pulls'
        d = root / stamp
        d.mkdir(parents=True, exist_ok=True)
        x, y, w, h = box if box is not None else (0, 0, rows[0][1].shape[1], rows[0][1].shape[0])
        for n, f, r in rows:
            cv2.imwrite(str(d / f'{(n - t) * 1000:+05.0f}ms.jpg'), f[y:y + h, x:x + w], [cv2.IMWRITE_JPEG_QUALITY, 90])
        (d / 'pull.json').write_text(json.dumps({'verdict': verdict, 'box': list(map(int, box)) if box else None,
                                                 'frames': [[round((n - t) * 1000, 1)] + list(r) for n, _, r in rows]}))
        old = sorted(p for p in root.iterdir() if p.is_dir())[:-PULL_KEEP]
        for p in old:
            for q in p.iterdir():
                q.unlink()
            p.rmdir()


def picture_level(frames, mask):
    """How bright the projected picture's highlights read, as the detector sees them: the 4th-
    brightest pixel (the smallest spot it accepts is 4 pixels), 90th percentile over frames. A
    median of the 20th-brightest read ~150 while the picture's specks reached 220-240 in play, and
    those specks fired as shots; a single-pixel max over frames was needlessly strict."""
    return int(np.percentile([picture_top(f, mask, 4) for f in frames], 90))


class GunListener(asyncio.DatagramProtocol):
    """The trainer gun broadcasts one-line JSON: {"gun": "reload"|"mode"|"shot", "mode": ...}.
    Pass it on to the pages as {'type': 'gun', 'ev': ..., 'mode': ...}."""
    def __init__(self, server):
        self.server = server

    def datagram_received(self, data, addr):
        try:
            m = json.loads(data.decode()[:200])
            ev = str(m.get('gun', ''))
        except (ValueError, AttributeError):
            return
        if ev in ('reload', 'mode', 'shot'):
            if ev == 'shot':
                self.server.cam.note_pull()
            mode = m.get('mode')
            msg = {'type': 'gun', 'ev': ev, 'mode': mode if mode in ('safe', 'semi', 'auto') else None}
            asyncio.ensure_future(self.server.broadcast(msg))


class Server:
    def __init__(self):
        self.cfg = load_config()
        self.clients = {}  # ws -> {'role': 'game'|'debug', 'view': [w, h]}
        self.walls_resume_at = self.cfg.get('walls_resume_at')   # (epoch s) a timed pause's end
        self.cam = Camera(self.cfg, self.hit_from_thread, self.wall_from_thread)
        self.cam.on_wall_arm = lambda a: self.loop.call_soon_threadsafe(lambda: asyncio.ensure_future(self.broadcast(
            {'type': 'wall', 'action': a, 'phase': 'arm', 'text': walltargets.LABELS[a].title() + ': shoot again to confirm'})))
        self.loop = None
        self.calibrating = False
        self.lag_samples = []
        self.cal_skip = False  # the player skipped the calibration shots
        self.cal_shown = -1    # the last calibration target the page says is on screen
        self.last_game = 0.0

    # ---- messaging ----
    def status(self):
        c = self.cfg
        return {'type': 'status', 'camera': self.cam.ok, 'fps': round(self.cam.fps, 1),
                'calibrated': c['H'] is not None, 'cal_view': c['cal_view'], 'lag_ms': c.get('lag_ms'),
                'calibrating': self.calibrating, 'feed': c['H'] is not None and self.cam.mode != 'classic',
                'walls': [t['action'] for t in c.get('wall_targets') or []] if c.get('walls') else None,
                'walls_armed': self.cam.walls_armed,
                **{k: c[k] for k in SETTINGS}}

    async def broadcast(self, msg):
        data = json.dumps(msg)
        for ws in list(self.clients):
            try:
                await ws.send_str(data)
            except ConnectionError:
                self.clients.pop(ws, None)

    def hit_from_thread(self, x, y, kind='hit'):
        msg = {'type': kind, 'x': round(x, 4), 'y': round(y, 4)}
        self.loop.call_soon_threadsafe(lambda: asyncio.ensure_future(self.broadcast(msg)))

    def wall_from_thread(self, action):
        self.loop.call_soon_threadsafe(lambda: asyncio.ensure_future(self.wall_action(action)))

    async def wall_action(self, action):
        print('wall target hit:', action, flush=True)
        await self.broadcast({'type': 'wall', 'action': action, 'phase': 'hit', 'text': walltargets.LABELS[action].title() + '...'})
        ok, text = await asyncio.get_running_loop().run_in_executor(
            None, walltargets.run_action, action, self.cfg['lcars_url'], self.cfg['lcars_plug'])
        print('wall target:', text, flush=True)
        await self.broadcast({'type': 'wall', 'action': action, 'phase': 'done', 'ok': ok, 'text': text})

    async def walls_api(self, request):
        """The home page's switch for the wall targets (e.g. off while a VR headset's tracking lights
        are in the room). GET: state. POST ?on=0|1 [&minutes=N: off for N minutes, then back on].
        Open to any page (the portal is on port 80)."""
        if request.method == 'POST':
            on = request.query.get('on', '1') not in ('0', 'false', 'off')
            mins = float(request.query.get('minutes', 0) or 0)
            self.walls_resume_at = time.time() + mins * 60 if (not on and mins > 0) else None
            self.cfg['walls'] = on
            self.cfg['walls_resume_at'] = self.walls_resume_at
            save_config(self.cfg)
            print(f'wall targets switched {"on" if on else "off"}'
                  f'{f" for {mins:g} min" if self.walls_resume_at else ""} from the home page', flush=True)
        left = max(0, self.walls_resume_at - time.time()) if self.walls_resume_at else None
        return web.json_response({'on': bool(self.cfg.get('walls')), 'resume_in_s': left,
                                  'targets': [t['action'] for t in self.cfg.get('wall_targets') or []]},
                                 headers={'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store'})

    def walls_armed(self):
        """Wall targets only count while nothing's running: no game in progress (paused counts as
        running), not calibrating, aim screen closed."""
        if not self.cfg.get('walls') or self.calibrating or self.aiming():
            return False
        return not any(c.get('in_game') for c in self.clients.values())

    def wake_camera(self):
        self.last_game = time.monotonic()
        self.cam.active.set()

    async def status_ticker(self):
        while True:
            await asyncio.sleep(1)
            if self.walls_resume_at and time.time() >= self.walls_resume_at:
                self.walls_resume_at = self.cfg['walls_resume_at'] = None
                self.cfg['walls'] = True
                save_config(self.cfg)
                print('wall targets back on (timed pause over)', flush=True)
            self.cam.walls_armed = self.walls_armed()
            if any(c['role'] == 'game' for c in self.clients.values()) or self.cfg.get('walls'):
                self.wake_camera()
            elif self.cam.active.is_set() and time.monotonic() - self.last_game > IDLE_AFTER:
                self.cam.active.clear()
            await self.broadcast(self.status())

    # ---- calibration ----
    async def grab_frames(self, n):
        frames = []
        last = self.cam.latest()[0]
        deadline = time.monotonic() + 5
        while len(frames) < n:
            if time.monotonic() > deadline:
                raise RuntimeError('The camera stopped sending frames')
            count, frame = self.cam.latest()
            if count != last and frame is not None:
                last = count
                frames.append(frame)
            else:
                await asyncio.sleep(0.005)
        return frames

    async def average_frames(self, n):
        frames = await self.grab_frames(n)
        return (sum(f.astype(np.float32) for f in frames) / n).astype(np.uint8)

    async def set_exposure(self, exposure):
        self.cfg['exposure'] = exposure
        self.cam.controls_dirty = True
        await asyncio.sleep(0.4)
        await self.grab_frames(4)  # let the new exposure take effect

    async def measure_lag(self, quad, white_frames):
        """Flash the screen a few times; the page times each flash from drawing it to hearing that
        we saw it. That round trip equals how stale the picture is when a shot reaches the page
        (display lag + camera + network), so moving targets are judged that far back in time."""
        x, y, w, h = cv2.boundingRect(np.int32(np.round(quad)))
        x, y, w, h = x + w // 5, y + h // 5, w * 3 // 5, h * 3 // 5  # well inside the white rectangle

        def level(frame):
            return float(frame[y:y + h:4, x:x + w:4, 2].mean())

        white = np.mean([level(f) for f in white_frames])
        self.lag_samples = []
        for _ in range(5):
            await self.broadcast({'type': 'cal', 'phase': 'black'})
            await asyncio.sleep(0.5)
            base = np.mean([level(f) for f in await self.grab_frames(3)])
            if white - base < 20:
                return None
            trip = base + 0.4 * (white - base)
            await self.broadcast({'type': 'cal', 'phase': 'flash'})
            last, deadline = self.cam.latest()[0], time.monotonic() + 2
            while time.monotonic() < deadline:
                count, frame = self.cam.latest()
                if count != last:
                    last = count
                    if level(frame) > trip:
                        await self.broadcast({'type': 'cal', 'phase': 'flash_seen'})
                        break
                else:
                    await asyncio.sleep(0.002)
        await asyncio.sleep(0.3)  # let the last sample arrive
        return round(float(np.median(self.lag_samples))) if self.lag_samples else None

    async def pick_exposure(self, mask):
        """With the test picture up, the longest exposure that keeps its highlights at or below
        SCENE_TARGET. Returns (picture brightness, exposure)."""
        for exposure in EXPOSURES:
            await self.set_exposure(exposure)
            picture = picture_level(await self.grab_frames(30), mask)
            if picture <= SCENE_TARGET:
                break
        return picture, exposure

    async def shoot_calibration(self, H, mask, picture, exposure):
        """Have the player shoot the targets; if the laser isn't seen, or reads too close to the
        picture, go to a shorter exposure and ask again. Returns (picture, exposure, shots)."""
        while True:
            shots = await self.learn_shots(H, mask, picture)
            shorter = [e for e in EXPOSURES if e < exposure]
            if shots == []:  # skipped
                return picture, exposure, shots
            if shots is None and not shorter:
                raise RuntimeError('Didn\'t see your shots. Is the laser landing on the screen? '
                                   '(Skip calibrates without them.)')
            if shots is not None and (min(p for p, _ in shots) - picture >= SHOT_GAP or not shorter):
                return picture, exposure, shots
            exposure = shorter[0]  # not seen, or too close to the picture: shorter exposure, shoot again
            await self.set_exposure(exposure)
            picture = picture_level(await self.grab_frames(30), mask)

    async def learn_shots(self, H, mask, picture):
        """Show targets one at a time and wait for a shot at each: a sudden compact spot brighter
        than the picture's highlights, near the target (the sky's flicker and the screen redrawing
        don't count). Returns [(laser peak, (x, y))] (empty if the player skipped), or None if no
        shot was seen within SHOT_WAIT seconds."""
        bar = min(254, picture + SHOT_BAR)
        det = Detector(level=bar, max_level=bar, jump=30)
        det.set_mask(mask)
        self.cal_skip = False
        self.cal_shown = -1
        shots = []
        for i, target in enumerate(SHOT_TARGETS):
            await self.broadcast({'type': 'cal', 'phase': 'shoot', 'n': i, 'total': len(SHOT_TARGETS),
                                  'target': target})
            shown_by = time.monotonic() + 5  # the page says when the target (and the prompt) is up
            while self.cal_shown < i and time.monotonic() < shown_by:
                await asyncio.sleep(0.02)
            if self.cal_shown < i:
                raise RuntimeError('The game page didn\'t show the targets: it\'s an old copy. '
                                   'Reload the page, then Recalibrate.')
            await asyncio.sleep(0.5)  # the new target reaches the screen
            det.reset()               # and the detector's background starts from that picture
            last, deadline = self.cam.latest()[0], time.monotonic() + SHOT_WAIT
            hit = None
            while hit is None and not self.cal_skip and time.monotonic() < deadline:
                count, frame = self.cam.latest()
                if count == last:
                    await asyncio.sleep(0.005)
                    continue
                last = count
                hit = det.process(frame)
                if hit is not None:
                    x, y = to_norm(H, *hit)
                    if np.hypot(x - target[0], y - target[1]) > SHOT_NEAR:
                        hit = None
            if hit is None:
                if self.cal_skip:
                    return []
                return shots if len(shots) >= SHOT_MIN else None  # gave up waiting
            shots.append((det.shot_peak, (x, y)))
            await self.broadcast({'type': 'cal', 'phase': 'shot_seen', 'n': i, 'x': round(x, 4), 'y': round(y, 4),
                                  'peak': det.shot_peak})
            print(f'calibration shot {i + 1}: peak {det.shot_peak} at {x:.3f},{y:.3f}', flush=True)
            await asyncio.sleep(0.6)
        return shots

    async def calibrate(self):
        games = [c for c in self.clients.values() if c['role'] == 'game']
        if not games:
            await self.broadcast({'type': 'cal', 'phase': 'done', 'ok': False,
                                  'msg': 'No game screen is connected'})
            return
        self.calibrating = True
        self.cam.detect = False
        ok, msg = False, ''
        try:
            frames = {}
            for phase in ('black', 'white'):
                await self.broadcast({'type': 'cal', 'phase': phase})
                await asyncio.sleep(1.2)  # display lag + exposure settling
                frames[phase] = await self.average_frames(8)
            cv2.imwrite(str(ROOT / 'cal_black.jpg'), frames['black'])
            cv2.imwrite(str(ROOT / 'cal_white.jpg'), frames['white'])
            H, quad, msg = find_screen(frames['black'], frames['white'])
            if H is not None:
                # picture lag, timed with white flashes at whatever exposure we're on
                lag = await self.measure_lag(quad, await self.grab_frames(8))
                mask = viewport_mask(H, frames['white'].shape)
                # exposure from a realistic picture, not the full-white screen (the projector
                # dims its lamp for that, so it read dimmer than the game really gets)
                await self.broadcast({'type': 'cal', 'phase': 'scene'})
                await asyncio.sleep(1.2)
                picture, exposure = await self.pick_exposure(mask)
                laser = None
                if picture > SCENE_TARGET + 30:
                    msg = (f'The picture is too bright for the camera ({picture}/255) even at the '
                           'shortest exposure, so a laser dot can\'t stand out')
                else:
                    # shoot a few targets: see how bright the laser really reads against the picture
                    picture, exposure, shots = await self.shoot_calibration(H, mask, picture, exposure)
                    if shots:
                        laser = min(p for p, _ in shots)
                    if laser is not None and laser - picture < 8:
                        msg = (f'Your laser reads {laser}/255, no brighter than the picture ({picture}) '
                               'even at the shortest exposure. A 650 nm filter over the camera would fix it.')
                    else:
                        ok = True
                        level = (picture + laser) // 2 if laser is not None else level_for(picture)
                        if lag is not None:
                            self.cfg['lag_ms'] = lag
                        msg = (f'exposure {exposure}, picture {picture}, laser '
                               f'{laser if laser is not None else "not tested"}, shot level {level}, lag {lag} ms')
                        print('calibrated:', msg, flush=True)
                        self.cfg['H'] = H.tolist()
                        self.cfg['cal_view'] = games[0].get('view')
                        self.cfg['white'] = picture
                        self.cfg['level'] = level
                        if laser is not None:
                            self.cfg['laser'] = laser
                        else:
                            self.cfg.pop('laser', None)
                        save_config(self.cfg)
                        self.cam.set_homography(self.cfg['H'])
                        self.cam.controls_dirty = True
        except RuntimeError as e:
            msg = str(e)
        finally:
            self.cam.detect = True
            self.calibrating = False
        await self.broadcast({'type': 'cal', 'phase': 'done', 'ok': ok, 'msg': msg})
        await self.broadcast(self.status())

    # ---- http ----
    async def ws_handler(self, request):
        ws = web.WebSocketResponse(heartbeat=20)
        await ws.prepare(request)
        self.clients[ws] = {'role': 'debug', 'view': None}
        await ws.send_str(json.dumps(self.status()))
        try:
            async for msg in ws:
                if msg.type != web.WSMsgType.TEXT:
                    continue
                m = json.loads(msg.data)
                kind = m.get('type')
                if kind == 'dl':  # what the page just drew (static/dlist.js): render it for the predictor
                    if self.clients[ws].get('role') == 'game':
                        try:
                            self.cam.render_queue.put_nowait((time.monotonic() * 1000, m))
                        except queue.Full:
                            self.cam.render_dropped += 1
                elif kind == 'fps':
                    print('page frame rate:', json.dumps({k: v for k, v in m.items() if k != 'type'}), flush=True)
                elif kind == 'hello':
                    self.clients[ws] = {'role': m.get('role', 'debug'), 'view': m.get('view'), 'aiming': False}
                    if self.clients[ws]['role'] == 'game':
                        self.wake_camera()
                elif kind == 'aim':
                    self.clients[ws]['aiming'] = bool(m.get('on'))
                    self.update_aim()
                elif kind == 'calibrate' and not self.calibrating:
                    asyncio.ensure_future(self.calibrate())
                elif kind == 'scene':  # the first games after a start get recorded, for tuning
                    self.clients[ws]['in_game'] = bool(m.get('game'))
                    self.cam.walls_armed = self.walls_armed()
                    if m.get('game') and getattr(self, 'recordings', 0) < 2 and self.cam.mode != 'classic':
                        if self.cam.start_recording():
                            self.recordings = getattr(self, 'recordings', 0) + 1
                elif kind == 'cal_shown' and self.calibrating:
                    self.cal_shown = int(m.get('n', -1))
                elif kind == 'cal_skip' and self.calibrating:
                    self.cal_skip = True
                elif kind == 'lag_sample' and self.calibrating:
                    self.lag_samples.append(float(m['ms']))
                elif kind == 'settings':
                    for k in SETTINGS:
                        if k in m:
                            self.cfg[k] = int(m[k])
                    save_config(self.cfg)
                    self.cam.controls_dirty = True
        finally:
            self.clients.pop(ws, None)
            self.update_aim()
        return ws

    # ---- aim screen: the camera's view, shown on the projector only while that screen is open
    def aiming(self):
        return any(c.get('aiming') for c in self.clients.values())

    def update_aim(self):
        on = self.aiming()
        if on != self.cam.aim:
            self.cam.aim = on
            self.cam.controls_dirty = True

    def render_aim(self, frame):
        img = cv2.resize(frame, (640, 360), interpolation=cv2.INTER_AREA)
        k = 640 / frame.shape[1]
        if self.cam.H is not None:
            quad = from_norm(self.cam.H, [[0, 0], [1, 0], [1, 1], [0, 1]]) * k
            cv2.polylines(img, [np.int32(np.round(quad))], True, (0, 255, 0), 2)
        self.draw_walls(img, k)
        return cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, 75])[1].tobytes()

    def draw_walls(self, img, k):
        """Wall targets: the sheets just read (solid, labelled) and the remembered ones (thin)."""
        t_seen, seen = self.cam.wall_seen
        fresh = time.monotonic() - t_seen < 2
        for t in self.cfg.get('wall_targets') or []:
            z = np.int32(np.round(np.float32(t['zone']) * k))
            on = fresh and any(s['action'] == t['action'] for s in seen)
            cv2.polylines(img, [z], True, (0, 220, 255) if on else (0, 140, 200), 2 if on else 1)
            cv2.putText(img, walltargets.LABELS[t['action']], (int(z[:, 0].min()), int(z[:, 1].min()) - 6),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 220, 255), 1, cv2.LINE_AA)

    async def aim_stream(self, request):
        if not self.aiming():
            raise web.HTTPNotFound()
        resp = web.StreamResponse(headers={
            'Content-Type': 'multipart/x-mixed-replace; boundary=frame', 'Cache-Control': 'no-cache'})
        await resp.prepare(request)
        loop = asyncio.get_running_loop()
        try:
            while self.aiming():
                _, frame = self.cam.latest()
                if frame is not None:
                    jpg = await loop.run_in_executor(None, self.render_aim, frame)
                    await resp.write(b'--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n'
                                     % len(jpg) + jpg + b'\r\n')
                await asyncio.sleep(0.1)
        except ConnectionError:
            pass
        return resp

    def render_debug(self, frame, view):
        det = self.cam.detector
        if view == 'detector' and det.score is not None:
            img = np.zeros_like(frame)
            s = np.clip(det.score * 2, 0, 255).astype(np.uint8)
            (ox, oy), (h, w) = det.offset, s.shape
            img[oy:oy + h, ox:ox + w] = cv2.cvtColor(s, cv2.COLOR_GRAY2BGR)
        else:
            img = frame.copy()
        H = self.cam.H
        if H is not None:
            quad = from_norm(H, [[0, 0], [1, 0], [1, 1], [0, 1]])
            cv2.polylines(img, [np.int32(np.round(quad))], True, (0, 255, 0), 2)
        self.draw_walls(img, 1.0)
        now = time.monotonic()
        for t, x, y in self.cam.recent:
            if now - t < 5:
                cv2.circle(img, (int(x), int(y)), 14, (255, 255, 0), 2)
        cv2.putText(img, f'{self.cam.fps:.0f} fps', (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 255, 0), 2)
        return cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, 70])[1].tobytes()

    async def stream(self, request):
        view = request.query.get('view', 'cam')
        resp = web.StreamResponse(headers={
            'Content-Type': 'multipart/x-mixed-replace; boundary=frame', 'Cache-Control': 'no-cache'})
        await resp.prepare(request)
        loop = asyncio.get_running_loop()
        try:
            while True:
                _, frame = self.cam.latest()
                if frame is not None:
                    jpg = await loop.run_in_executor(None, self.render_debug, frame, view)
                    await resp.write(b'--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n'
                                     % len(jpg) + jpg + b'\r\n')
                await asyncio.sleep(0.1)
        except ConnectionError:
            pass
        return resp

    async def trace(self, request):
        return web.json_response({'level': self.cfg['level'], 'exposure': self.cfg['exposure'],
                                  'mode': self.cam.mode, 'predictor': self.cam.predictor.summary(),
                                  'frames': list(self.cam.trace)})

    async def on_startup(self, app):
        self.loop = asyncio.get_running_loop()
        self.cam.start()
        asyncio.ensure_future(self.status_ticker())
        try:
            await self.loop.create_datagram_endpoint(lambda: GunListener(self), local_addr=('0.0.0.0', GUN_PORT), allow_broadcast=True)
        except OSError as e:
            print(f'gun listener: UDP :{GUN_PORT} unavailable ({e})', flush=True)

    def app(self):
        @web.middleware
        async def no_stale(request, handler):  # the TV's browser kept running old scripts after deploys
            resp = await handler(request)
            if request.path.startswith('/static/'):
                resp.headers['Cache-Control'] = 'no-cache'
            return resp

        app = web.Application(middlewares=[no_stale])
        page = lambda path: (lambda r: web.FileResponse(path, headers={'Cache-Control': 'no-cache'}))
        app.router.add_get('/', page(STATIC / 'index.html'))
        app.router.add_get('/sounds', page(STATIC / 'sounds.html'))
        app.router.add_get('/ws', self.ws_handler)
        app.router.add_get('/aim.mjpg', self.aim_stream)
        if self.cfg['debug_view']:
            app.router.add_get('/debug', page(ROOT / 'debug' / 'debug.html'))
            app.router.add_get('/stream.mjpg', self.stream)
        app.router.add_get('/api/trace', self.trace)
        app.router.add_get('/api/walls', self.walls_api)
        app.router.add_post('/api/walls', self.walls_api)
        app.router.add_static('/static', STATIC)
        app.on_startup.append(self.on_startup)
        return app


if __name__ == '__main__':
    filter_stderr()
    web.run_app(Server().app(), port=PORT, print=lambda *a: print(f'Laser Gallery on :{PORT}', flush=True))
