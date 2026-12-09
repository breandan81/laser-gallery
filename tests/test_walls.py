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


cfg = dict(S.DEFAULTS)
fired = []
cam = S.Camera(cfg, lambda *a, **k: None, fired.append)
cam.read_markers(bright, replace=True)
check('the sheet is found from its marker', [t['action'] for t in cfg['wall_targets']] == ['light'])
zone = np.float32(cfg['wall_targets'][0]['zone'])
check('its zone is the whole sheet', np.abs(zone - SHEET_AT).max() < 3, f'max err {np.abs(zone - SHEET_AT).max():.1f} px')
cam.read_markers(dim, replace=False)
check('a dim scan (nothing read) keeps it', len(cfg['wall_targets']) == 1)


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
print(f'{len(fails)} FAILED' if fails else 'all passed')
sys.exit(1 if fails else 0)
