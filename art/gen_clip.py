#!/usr/bin/env python3
"""Animate a still with xAI's video model and keep the clip (for sprite frames).
  python art/gen_clip.py OUT.mp4 IMAGE "prompt" [--duration 4]   (~5 cents per second)"""
import argparse
import base64
import pathlib
import sys
import time
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from gen_sound import call  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('image')
    ap.add_argument('prompt')
    ap.add_argument('--duration', type=int, default=4)
    ap.add_argument('--model', default='grok-imagine-video')
    a = ap.parse_args()
    img = pathlib.Path(a.image).read_bytes()
    mime = 'image/jpeg' if img[:2] == b'\xff\xd8' else 'image/png'
    rid = call('/videos/generations', {
        'model': a.model, 'prompt': a.prompt, 'duration': a.duration,
        'image': {'url': f'data:{mime};base64,' + base64.b64encode(img).decode()}})['request_id']
    while True:
        time.sleep(5)
        r = call(f'/videos/{rid}')
        if r.get('status') != 'pending':
            break
    if r.get('status') != 'done':
        raise SystemExit(f'failed: {r}')
    out = pathlib.Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(r['video']['url'], out)
    cost = r.get('usage', {}).get('cost_in_usd_ticks', 0) / 1e10
    print(f'{out}  ({r["video"]["duration"]} s, ${cost:.2f})')


if __name__ == '__main__':
    main()
