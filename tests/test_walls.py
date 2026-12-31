"""Wall targets (walltargets.py + the server's camera loop), with synthetic frames and a fake LCARS
server: a printed sheet is found and outlined, a laser dot on it fires its action once (then the
cooldown), a dot elsewhere does nothing, targets only arm with no game running, and the actions
make the right LCARS calls (the light toggles from its current state).
  .venv-laser-gallery/bin/python tests/test_walls.py"""
import http.server
import json
import os
import pathlib
import sys
import tempfile
import threading
import time

import cv2
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'tools')]
os.environ['LG_CONFIG'] = tempfile.mktemp(suffix='.json')
import server as S          # noqa: E402
import walltargets as W     # noqa: E402
import wall_targets as WT   # noqa: E402

fails = []


def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name + (f'  {info}' if info else ''))
    if not ok:
        fails.append(name)


# a camera frame: grey wall, the light sheet up on the right, tilted a little
page = WT.page(0, 'light')
h, w = page.shape[:2]
SHEET_AT = np.float32([[1000, 120], [1180, 135], [1185, 360], [995, 350]])
Hc = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), SHEET_AT)
wall = np.full((720, 1280, 3), 95, np.uint8)
bright = cv2.warpPerspective(page, Hc, (1280, 720), borderValue=(95, 95, 95))
# the shot exposure: everything dim (markers unreadable), the laser saturates
dim = (bright.astype(np.float32) * 0.35).astype(np.uint8)


def dot(frame, x, y):
    f = frame.copy()
    cv2.circle(f, (x, y), 3, (255, 255, 255), -1)
    return f


S.ROOT = pathlib.Path(tempfile.mkdtemp())   # (wall hit pictures go to ROOT/rec/wall)
cfg = dict(S.DEFAULTS)
fired = []
cam = S.Camera(cfg, lambda *a, **k: None, fired.append)
check('the sheets are ignored for a moment after starting', cam.wall_quiet_until > time.monotonic() + 4)
cam.wall_quiet_until = 0
cam.read_markers(bright)
check('the sheet is found from its marker', [t['action'] for t in cfg['wall_targets']] == ['light'])
zone = np.float32(cfg['wall_targets'][0]['zone'])
check('its zone is the whole sheet', np.abs(zone - SHEET_AT).max() < 3, f'max err {np.abs(zone - SHEET_AT).max():.1f} px')
cam.read_markers(dim)
check('a dark read (nothing found) keeps it', len(cfg['wall_targets']) == 1)
# the bug seen on the wall: a read that finds only the projector sheet must not forget the light
proj = cv2.warpPerspective(WT.page(2, 'projector_off'), cv2.getPerspectiveTransform(
    np.float32([[0, 0], [w, 0], [w, h], [0, h]]), np.float32(SHEET_AT - [700, 0])), (1280, 720), borderValue=(95, 95, 95))
cam.read_markers(proj)
check('a read that misses one sheet keeps it', sorted(t['action'] for t in cfg['wall_targets']) == ['light', 'projector_off'])
for _ in range(20):
    cam.read_markers(dim)
check('never forgotten', len(cfg['wall_targets']) == 2)
moved = cv2.warpPerspective(page, cv2.getPerspectiveTransform(
    np.float32([[0, 0], [w, 0], [w, h], [0, h]]), np.float32(SHEET_AT - [0, 100])), (1280, 720), borderValue=(95, 95, 95))
cam.read_markers(moved)
lz = np.float32(next(t['zone'] for t in cfg['wall_targets'] if t['action'] == 'light'))
check('a moved sheet gets its new zone', np.abs(lz - (SHEET_AT - [0, 100])).max() < 3)
cam.read_markers(bright)
cfg['wall_targets'] = [t for t in cfg['wall_targets'] if t['action'] == 'light']


def setup():
    wm = W.zone_mask(cfg['wall_targets'], dim.shape, None)
    cam.walls_live = bool(wm.any())
    cam.wall_det.set_mask(wm)
    cam.walls_armed, cam.scan_due, cam.wall_cool_until = True, time.monotonic() + 999, 0
    for _ in range(10):
        cam.walls_step(dim, time.monotonic())


setup()
cam.walls_step(dot(dim, 1090, 300), time.monotonic())
check('a dot on the sheet fires its action', fired == ['light'], str(fired))
for _ in range(5):
    cam.walls_step(dim, time.monotonic())
cam.walls_step(dot(dim, 1090, 250), time.monotonic())
check('a second shot in the cooldown does nothing', fired == ['light'], str(fired))
setup()
fired.clear()
cam.walls_step(dot(dim, 600, 300), time.monotonic())
check('a dot off the sheet does nothing', fired == [])

def settle(frame):
    """A still scene: feed it, wait out WALL_STILL_S, feed it again."""
    for _ in range(10):
        cam.walls_step(frame, time.monotonic())
    time.sleep(S.WALL_STILL_S + 0.05)
    cam.walls_step(frame, time.monotonic())


# black print: the dot reads far dimmer there (absorbed), but still jumps well above the paper
setup()
fired.clear()
f = dim.copy()
cv2.circle(f, (1090, 200), 3, (150, 150, 150), -1)
cam.walls_step(f, time.monotonic())
check('a dim dot (150) on the black print still fires', fired == ['light'], f'bar {cam.wall_det.bar()}')
setup()
fired.clear()
dark = (dim * 0.1).astype(np.uint8)   # the light off: the sheet reads near 0
settle(dark)
f = dark.copy()
cv2.circle(f, (1090, 200), 3, (40, 40, 40), -1)
cam.walls_step(f, time.monotonic())
check('a dot reading only 40 on black print in the dark fires (as measured: 36-63)', fired == ['light'])
cam.wall_quiet_until = time.monotonic() + 1
fired.clear()
for _ in range(5):
    cam.walls_step(dark, time.monotonic())
cam.walls_step(f, time.monotonic())
check('nothing fires just after a camera setting change', fired == [])
cam.wall_quiet_until = 0
# the light coming on: the whole sheet brightens at once; that's not a shot
setup()
fired.clear()
for k in range(1, 8):
    cam.walls_step(np.clip(dim.astype(np.int16) + 25 * k, 0, 255).astype(np.uint8), time.monotonic())
check('the whole sheet brightening (a lamp) does not fire', fired == [], str(fired))

# screen spill (the 2026-11-10 misfires): the sheet washed in the picture's colour, one edge brighter
setup()
fired.clear()
dark = (dim * 0.15).astype(np.uint8)
settle(dark)
f = dark.copy()
cv2.rectangle(f, (1060, 170), (1120, 260), (140, 120, 40), -1)     # cyan wash (BGR)
cv2.line(f, (1090, 170), (1090, 260), (230, 210, 90), 2)          # its bright edge
cam.walls_step(f, time.monotonic())
check('cyan screen spill on a sheet does not fire', fired == [], str(fired))
setup()
fired.clear()
settle(dark)
f = dark.copy()
cv2.circle(f, (1090, 220), 22, (30, 30, 110), -1)                  # a red scene's broad glow
cv2.circle(f, (1090, 220), 3, (60, 60, 160), -1)
cam.walls_step(f, time.monotonic())
check('a broad red glow does not fire', fired == [], str(fired))
setup()
fired.clear()
settle(dark)
f = dark.copy()
cv2.circle(f, (1090, 220), 4, (40, 30, 90), -1)                    # the laser: a red halo...
cv2.circle(f, (1090, 220), 2, (200, 200, 255), -1)                 # ...round a near-white core
cam.walls_step(f, time.monotonic())
check('a red laser dot in the dark still fires', fired == ['light'], str(fired))
fired.clear()

# a hand waved in front of the camera (2026-11-10: fired the light): skin lit reddish, moving,
# with a small bright highlight that passes the jump and colour tests on its own
setup()
fired.clear()
dark = (dim * 0.15).astype(np.uint8)
settle(dark)
for k in range(6):
    f = dark.copy()
    hx = 1040 + 12 * k
    cv2.ellipse(f, (hx, 230), (30, 45), 0, 0, 360, (40, 55, 95), -1)     # the hand
    if k == 5:
        cv2.circle(f, (hx, 215), 2, (90, 110, 200), -1)               # its highlight
    cam.walls_step(f, time.monotonic())
check('a hand waved over a sheet does not fire', fired == [], str(fired))
time.sleep(S.WALL_STILL_S + 0.05)

# someone standing up across the room (2026-11-10: fired it twice): big movement away from the
# sheets, and only a small glint on one
setup()
fired.clear()
settle(dark)
for k in range(6):
    f = dark.copy()
    cv2.rectangle(f, (300, 250 - 30 * k), (480, 720), (35, 45, 70), -1)   # a body rising, far left
    if k == 5:
        cv2.circle(f, (1090, 215), 2, (90, 110, 200), -1)                # a glint on the sheet
    cam.walls_step(f, time.monotonic())
check('someone standing up elsewhere in view does not fire', fired == [], str(fired))
time.sleep(S.WALL_STILL_S + 0.05)

# the light switched on and left a brighter patch on a sheet for good (2026-11-10: no shot fired after)
setup()
fired.clear()
settle(dark)
lit = dark.copy()
cv2.circle(lit, (1075, 300), 4, (60, 60, 90), -1)          # a patch that stays brighter
for _ in range(70):
    cam.walls_step(lit, time.monotonic())
time.sleep(S.WALL_STILL_S + 0.05)
cam.walls_step(lit, time.monotonic())
fired.clear()
cam.wall_cool_until = 0     # (the patch's own first frame looked like a shot: its cooldown isn't the point here)
f = lit.copy()
cv2.circle(f, (1100, 215), 4, (40, 30, 90), -1)
cv2.circle(f, (1100, 215), 2, (200, 200, 255), -1)
cam.walls_step(f, time.monotonic())
check('after a lasting bright patch appears, shots fire again', fired == ['light'], str(fired))
fired.clear()
time.sleep(S.WALL_STILL_S + 0.05)

# the room light switched on (a big area brightens and stays): shots must work again right after
setup()
fired.clear()
settle(dark)
lamp = dark.copy()
cv2.rectangle(lamp, (1000, 120), (1200, 420), (70, 70, 70), -1)   # a big patch of the wall, brighter
lamp = cv2.add(lamp, dark)
for _ in range(10):
    cam.walls_step(lamp, time.monotonic())
check('the light coming on does not fire', fired == [], str(fired))
time.sleep(S.WALL_STILL_S + 0.05)
cam.walls_step(lamp, time.monotonic())
f = lamp.copy()
cv2.circle(f, (1100, 215), 4, (60, 50, 140), -1)
cv2.circle(f, (1100, 215), 2, (210, 210, 255), -1)
cam.walls_step(f, time.monotonic())
check('after the light comes on, a shot fires', fired == ['light'], str(fired))
fired.clear()
time.sleep(S.WALL_STILL_S + 0.05)

# a glint: one or two pixels flickering on something shiny (2026-11-10: all that day's false triggers)
setup()
fired.clear()
settle(dark)
f = dark.copy()
f[215, 1100] = (120, 120, 200)
cam.walls_step(f, time.monotonic())
check('a 1-pixel glint does not fire', fired == [], str(fired))
time.sleep(S.WALL_STILL_S + 0.05)

# the projector sheets need two shots within WALL_CONFIRM_S
cfg['wall_targets'][0]['action'] = 'projector_on'
armed = []
cam.on_wall_arm = armed.append
def shoot():
    settle(dark)
    cam.wall_cool_until = 0
    f = dark.copy()
    cv2.circle(f, (1100, 215), 4, (40, 30, 90), -1)
    cv2.circle(f, (1100, 215), 2, (200, 200, 255), -1)
    cam.walls_step(f, time.monotonic())
setup()
fired.clear()
shoot()
check('projector: one shot only arms it', fired == [] and armed == ['projector_on'], f'{fired} {armed}')
shoot()
check('projector: a second shot within 3 s switches it', fired == ['projector_on'], str(fired))
fired.clear()
shoot()
cam.wall_pending = (cam.wall_pending[0], cam.wall_pending[1] - S.WALL_CONFIRM_S - 1)
shoot()
check('projector: two shots too far apart do nothing', fired == [], str(fired))
cfg['wall_targets'][0]['action'] = 'light'
cam.wall_pending = (None, 0.0)
cam.on_wall_arm = None
fired.clear()
time.sleep(S.WALL_STILL_S + 0.05)

# screen light brightening the whole sheet gradually (too slow for the motion check, faster than the
# background learns), its yellow bulb icon rising more (2026-11-11: 5 false light toggles in an afternoon)
setup()
fired.clear()
for _ in range(100):                                     # (a background fully used to the dark room)
    cam.walls_step(dark, time.monotonic())
settle(dark)
zone = np.int32(np.round(cfg['wall_targets'][0]['zone']))
m = np.zeros(dark.shape[:2], np.uint8)
cv2.fillConvexPoly(m, zone, 1)
icon = np.zeros(dark.shape[:2], np.uint8)
cv2.circle(icon, (1100, 330), 3, 1, -1)
for k in range(1, 41):
    f = dark.astype(np.float32)
    f[m > 0] += np.float32([1.1, 1.0, 0.7]) * k           # cyan-ish wash, +0.7 red a frame
    f[icon > 0] += np.float32([0.2, 1.2, 2.0]) * k        # the yellow icon: red +2.7 a frame (reddish added light)
    cam.walls_step(np.clip(f, 0, 255).astype(np.uint8), time.monotonic())
check('screen light slowly brightening a sheet, its yellow icon rising faster, does not fire', fired == [], str(fired))
time.sleep(S.WALL_STILL_S + 0.05)

# a scan: auto exposure for a moment, then the markers are read, and shots aren't watched meanwhile
cam.scan_due = 0
cam.walls_step(dim, time.monotonic())
check('a scan starts when due', cam.scanning and cam.controls_dirty)
cam.walls_step(dot(dim, 1090, 300), time.monotonic())
check('no shots during a scan', fired == [])
cam.scan_t0 -= S.WALL_SCAN_SETTLE
cam.walls_step(bright, time.monotonic())
check('the scan reads the markers and ends', not cam.scanning and cam.wall_seen[1] and cam.wall_seen[1][0]['action'] == 'light')

# arming: only with no game running
srv = S.Server.__new__(S.Server)
srv.cfg, srv.calibrating, srv.clients = cfg, False, {}
check('armed with no page', srv.walls_armed())
srv.clients = {1: {'role': 'game', 'in_game': False}}
check('armed on the menu', srv.walls_armed())
srv.clients = {1: {'role': 'game', 'in_game': True}}
check('not armed in a game', not srv.walls_armed())
srv.clients = {1: {'role': 'game', 'in_game': False, 'aiming': True}}
check('not armed on the aim screen', not srv.walls_armed())
srv.clients, srv.calibrating = {}, True
check('not armed while calibrating', not srv.walls_armed())

# the actions, against a fake LCARS
calls, state = [], {'office': False}


class Fake(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        body = json.dumps([{'alias': 'office', 'is_on': state['office']}]).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        calls.append(self.path)
        if self.path.startswith('/api/kasa/office/power'):
            state['office'] = 'state=true' in self.path
        self.send_response(200)
        self.end_headers()


httpd = http.server.HTTPServer(('127.0.0.1', 0), Fake)
threading.Thread(target=httpd.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{httpd.server_port}'
ok, text = W.run_action('light', base)
check('light: off -> on', ok and state['office'] and calls[-1] == '/api/kasa/office/power?state=true', text)
ok, text = W.run_action('light', base)
check('light: on -> off', ok and not state['office'] and calls[-1] == '/api/kasa/office/power?state=false', text)
calls.clear()
ok, text = W.run_action('projector_on', base)
check('projector on: power_on x5', ok and calls == ['/api/ir/projector/power_on'] * 5, text)
calls.clear()
ok, text = W.run_action('projector_off', base)
check('projector off: power_off x4', ok and calls == ['/api/ir/projector/power_off'] * 4, text)
ok, text = W.run_action('light', 'http://127.0.0.1:9')
check('no LCARS: fails politely', not ok and 'light' in text, text)

os.unlink(os.environ['LG_CONFIG'])
shots = sorted((S.ROOT / 'rec' / 'wall').glob('*.png'))
check('each wall hit is saved as a picture', len(shots) >= 3, f'{len(shots)} saved')
print(f'{len(fails)} FAILED' if fails else 'all passed')
sys.exit(1 if fails else 0)
