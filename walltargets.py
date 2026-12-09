"""Paper targets on the wall beside the screen that run the room: shoot one and the gallery
server switches the office light or the projector (through the LCARS home server).

Each target is a printed sheet (tools/wall_targets.py makes the PDF) with a large ArUco marker:
the marker's ID says which control it is, and since the marker also gives the sheet's position,
size and angle in the camera, the whole sheet is the hit zone. No teaching step; move a sheet and
it's found again at the next scan.

The camera's shot exposure is far too dark to read a printed marker, so the server scans with auto
exposure: while the aim screen is open (the check: zones are outlined there), and every few
minutes while nothing is running. Found zones are kept in config.json, so a scan in a dark room
(which finds nothing) leaves the last ones in place.
"""
import json
import time
import urllib.parse
import urllib.request

import cv2
import numpy as np

DICT = cv2.aruco.DICT_4X4_50
ACTIONS = {0: 'light', 1: 'projector_on', 2: 'projector_off'}
LABELS = {'light': 'OFFICE LIGHT', 'projector_on': 'PROJECTOR ON', 'projector_off': 'PROJECTOR OFF'}

# the sheet, in marker units (the marker's black square is 0..1 in x and y), as the PDF lays it out:
# US letter 21.59 x 27.94 cm, a 15 cm marker 2 cm from the top, centred
SHEET_W, SHEET_H, MARKER, MARKER_TOP = 21.59, 27.94, 15.0, 2.0
_x0 = -(SHEET_W - MARKER) / 2 / MARKER
SHEET = [[_x0, -MARKER_TOP / MARKER], [1 - _x0, -MARKER_TOP / MARKER],
         [1 - _x0, (SHEET_H - MARKER_TOP) / MARKER], [_x0, (SHEET_H - MARKER_TOP) / MARKER]]


def detector():
    params = cv2.aruco.DetectorParameters()
    params.cornerRefinementMethod = cv2.aruco.CORNER_REFINE_SUBPIX
    return cv2.aruco.ArucoDetector(cv2.aruco.getPredefinedDictionary(DICT), params)


def find_targets(frame, det=None):
    """-> [{'id', 'action', 'marker': 4 corners (cam px), 'zone': the sheet's 4 corners (cam px)}]"""
    det = det or detector()
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    corners, ids, _ = det.detectMarkers(gray)
    out = []
    if ids is None:
        return out
    unit = np.float32([[0, 0], [1, 0], [1, 1], [0, 1]])
    for c, i in zip(corners, ids.ravel()):
        if int(i) not in ACTIONS:
            continue
        quad = c.reshape(4, 2).astype(np.float32)          # ArUco order: TL, TR, BR, BL
        Hm = cv2.getPerspectiveTransform(unit, quad)
        zone = cv2.perspectiveTransform(np.float32(SHEET).reshape(-1, 1, 2), Hm).reshape(4, 2)
        out.append({'id': int(i), 'action': ACTIONS[int(i)], 'marker': quad.round(1).tolist(),
                    'zone': zone.round(1).tolist()})
    return out


def zone_mask(targets, shape, exclude=None):
    """Camera-space mask of the targets' sheets (less `exclude`: the projected screen's mask)."""
    mask = np.zeros(shape[:2], np.uint8)
    for t in targets:
        cv2.fillConvexPoly(mask, np.int32(np.round(t['zone'])), 255)
    if exclude is not None:
        mask[exclude > 0] = 0
    return mask


def target_at(targets, x, y):
    for t in targets:
        if cv2.pointPolygonTest(np.float32(t['zone']), (float(x), float(y)), False) >= 0:
            return t
    return None


# ---- the actions: the LCARS home server (smart-home-lcars), as the skull's voice commands do ----
def _post(base, path, timeout=4, **params):
    url = base + path + ('?' + urllib.parse.urlencode(params) if params else '')
    try:
        with urllib.request.urlopen(urllib.request.Request(url, method='POST'), timeout=timeout) as r:
            return 200 <= r.status < 300
    except Exception as e:
        print(f'wall target: LCARS POST {path} failed: {e}', flush=True)
        return False


def _get(base, path, timeout=4):
    try:
        with urllib.request.urlopen(base + path, timeout=timeout) as r:
            return json.loads(r.read())
    except Exception as e:
        print(f'wall target: LCARS GET {path} failed: {e}', flush=True)
        return None


def run_action(action, base, plug='office'):
    """Blocking (IR repeats sleep): call from a worker thread. -> (ok, words for the page)"""
    if action == 'light':
        devs = _get(base, '/api/kasa/devices') or []
        dev = next((d for d in devs if d.get('alias') == plug), None)
        if dev is None:
            return False, "Couldn't reach the office light"
        on = not dev.get('is_on')
        ok = _post(base, f'/api/kasa/{urllib.parse.quote(plug)}/power', state=str(on).lower())
        return ok, ('Light ' + ('on' if on else 'off')) if ok else "Couldn't switch the light"
    if action in ('projector_on', 'projector_off'):
        # the IR link drops codes: power_on is safe to repeat; power_off needs two presses ~1 s
        # apart to confirm, so send several at that pace (extra ones are no-ops once it's off)
        on = action == 'projector_on'
        times, gap = (5, 0.5) if on else (4, 1.0)
        ok = False
        for i in range(times):
            if i:
                time.sleep(gap)
            ok = _post(base, f'/api/ir/projector/{"power_on" if on else "power_off"}') or ok
        return ok, ('Projector ' + ('on' if on else 'off')) if ok else "Couldn't reach the projector"
    return False, 'Unknown target'
