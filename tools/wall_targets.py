#!/usr/bin/env python3
"""The printable wall targets (walltargets.py): one US-letter page per control, a 15 cm ArUco
marker (its ID is the control) over a picture and a label for people. Print at 100% (actual
size); the hit zone is the whole sheet, worked out from the marker, so a slightly scaled print
still works.
  .venv-laser-gallery/bin/python tools/wall_targets.py [out.pdf]     (default: wall_targets.pdf)
No PDF library needed: the pages are JPEGs in a minimal hand-written PDF."""
import pathlib
import sys

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from walltargets import ACTIONS, DICT, LABELS, MARKER, MARKER_TOP, SHEET_H, SHEET_W  # noqa: E402

DPI = 300
PX = DPI / 2.54  # per cm


def page(marker_id, action):
    w, h = round(SHEET_W * PX), round(SHEET_H * PX)
    img = np.full((h, w, 3), 255, np.uint8)
    m = round(MARKER * PX)
    mk = cv2.aruco.generateImageMarker(cv2.aruco.getPredefinedDictionary(DICT), marker_id, m, borderBits=1)
    x0, y0 = (w - m) // 2, round(MARKER_TOP * PX)
    img[y0:y0 + m, x0:x0 + m] = mk[..., None]
    # the picture, left, and the label, right, in the space under the marker
    top = y0 + m + round(0.8 * PX)
    cx, cy, r = round(4.6 * PX), top + round(3.6 * PX), round(2.4 * PX)
    ink, th = (40, 40, 40), round(0.45 * PX)
    if action == 'light':   # a light bulb with rays
        cv2.circle(img, (cx, cy - r // 4), r - r // 4, (60, 210, 250), -1)
        cv2.circle(img, (cx, cy - r // 4), r - r // 4, ink, th // 2)
        bw = r // 2
        cv2.rectangle(img, (cx - bw, cy + r // 2), (cx + bw, cy + r + r // 6), (150, 150, 150), -1)
        for k in range(3):
            yy = cy + r // 2 + k * (r // 4) + r // 10
            cv2.line(img, (cx - bw, yy), (cx + bw, yy), ink, th // 3)
        for a in np.radians([-160, -125, -90, -55, -20]):
            p1 = (cx + int(np.cos(a) * r * 1.05), cy - r // 4 + int(np.sin(a) * r * 1.05))
            p2 = (cx + int(np.cos(a) * r * 1.35), cy - r // 4 + int(np.sin(a) * r * 1.35))
            cv2.line(img, p1, p2, ink, th // 2)
    else:                   # the power symbol, green for on, red for off
        col = (60, 170, 40) if action == 'projector_on' else (40, 40, 210)
        cv2.circle(img, (cx, cy), r + th, col, -1)
        cv2.ellipse(img, (cx, cy), (r - th, r - th), -90, 35, 325, (255, 255, 255), th)
        cv2.line(img, (cx, cy - r - th // 2 + th), (cx, cy), (255, 255, 255), th)
    words = LABELS[action].split(' ')
    font, scale, thick = cv2.FONT_HERSHEY_DUPLEX, 4.6, 14
    for k, word in enumerate(words):
        (tw, tht), _ = cv2.getTextSize(word, font, scale, thick)
        tx = round(8.6 * PX)
        cv2.putText(img, word, (tx, top + round(2.6 * PX) + k * round(3.2 * PX)), font, scale, ink, thick, cv2.LINE_AA)
    note = f'Laser Gallery wall target #{marker_id}  -  shoot anywhere on the sheet  -  print at 100%'
    cv2.putText(img, note, (round(1.2 * PX), h - round(1.0 * PX)), cv2.FONT_HERSHEY_SIMPLEX, 1.25, (120, 120, 120), 3, cv2.LINE_AA)
    return img


def write_pdf(path, pages):
    """A minimal PDF: one JPEG per page, filling a US-letter page."""
    pw, ph = SHEET_W / 2.54 * 72, SHEET_H / 2.54 * 72
    objs = []
    kids = []
    for img in pages:
        jpg = cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, 95])[1].tobytes()
        h, w = img.shape[:2]
        im_n, ct_n, pg_n = len(objs) + 3, len(objs) + 4, len(objs) + 5
        objs.append(b'<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB '
                    b'/BitsPerComponent 8 /Filter /DCTDecode /Length %d >>\nstream\n' % (w, h, len(jpg)) + jpg + b'\nendstream')
        content = b'q %.2f 0 0 %.2f 0 0 cm /Im0 Do Q' % (pw, ph)
        objs.append(b'<< /Length %d >>\nstream\n' % len(content) + content + b'\nendstream')
        objs.append(b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.2f %.2f] /Contents %d 0 R '
                    b'/Resources << /XObject << /Im0 %d 0 R >> >> >>' % (pw, ph, ct_n, im_n))
        kids.append(pg_n)
    allobjs = [b'<< /Type /Catalog /Pages 2 0 R >>',
               b'<< /Type /Pages /Kids [%s] /Count %d >>' % (b' '.join(b'%d 0 R' % k for k in kids), len(kids))] + objs
    out = bytearray(b'%PDF-1.4\n')
    offs = []
    for n, o in enumerate(allobjs, 1):
        offs.append(len(out))
        out += b'%d 0 obj\n' % n + o + b'\nendobj\n'
    xref = len(out)
    out += b'xref\n0 %d\n0000000000 65535 f \n' % (len(allobjs) + 1)
    out += b''.join(b'%010d 00000 n \n' % o for o in offs)
    out += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(allobjs) + 1, xref)
    pathlib.Path(path).write_bytes(bytes(out))


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'wall_targets.pdf'
    pages = [page(i, a) for i, a in sorted(ACTIONS.items())]
    write_pdf(out, pages)
    cv2.imwrite(str(pathlib.Path(out).with_suffix('.png')), np.hstack([cv2.resize(p, None, fx=0.15, fy=0.15) for p in pages]))
    print('wrote', out)
