#!/usr/bin/env python3
"""Sound effects via xAI's video model (its clips come with audio): animate a still image,
then keep only the soundtrack. ~5 cents per second of clip.
  python art/gen_sound.py OUT_STEM IMAGE "prompt" [--duration 4]
Writes OUT_STEM.mp4 (the clip, for reference) and OUT_STEM.wav (mono 44.1 kHz audio)."""
import argparse
import base64
import json
import pathlib
import re
import subprocess
import time
import urllib.error
import urllib.request

KEY = re.search(r'xai-[A-Za-z0-9]+', (pathlib.Path.home() / 'AIML/.secrets/xai').read_text()).group(0)
API = 'https://api.x.ai/v1'


def call(path, body=None):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body else None,
                                 headers={'Authorization': f'Bearer {KEY}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise SystemExit(f'HTTP {e.code}: {e.read().decode()[:500]}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('stem')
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
    mp4 = pathlib.Path(a.stem + '.mp4')
    mp4.parent.mkdir(parents=True, exist_ok=True)
    urllib.request.urlretrieve(r['video']['url'], mp4)
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', str(mp4), '-vn', '-ac', '1',
                    '-ar', '44100', a.stem + '.wav'], check=True)
    cost = r.get('usage', {}).get('cost_in_usd_ticks', 0) / 1e10
    print(f'{a.stem}.wav  ({r["video"]["duration"]} s clip, ${cost:.2f})')


if __name__ == '__main__':
    main()
