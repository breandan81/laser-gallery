#!/usr/bin/env python3
"""Edit an existing image with xAI's image API (keeps the character, pose and style).
  python art/edit.py IN OUT "what to change" [-n 3] [--model grok-imagine-image-2.0]
With -n > 1 writes OUT-1.jpg, OUT-2.jpg, ... (the API returns JPEG)."""
import argparse
import base64
import json
import pathlib
import re
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

KEY = re.search(r'xai-[A-Za-z0-9]+', (pathlib.Path.home() / 'AIML/.secrets/xai').read_text()).group(0)


def edit(src, prompt, model):
    img = pathlib.Path(src).read_bytes()
    mime = 'image/jpeg' if img[:2] == b'\xff\xd8' else 'image/png'
    body = {'model': model, 'prompt': prompt, 'response_format': 'b64_json',
            'image': {'url': f'data:{mime};base64,' + base64.b64encode(img).decode(), 'type': 'image_url'}}
    req = urllib.request.Request('https://api.x.ai/v1/images/edits', data=json.dumps(body).encode(),
                                 headers={'Authorization': f'Bearer {KEY}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=240) as r:
            return base64.b64decode(json.load(r)['data'][0]['b64_json'])
    except urllib.error.HTTPError as e:
        raise SystemExit(f'HTTP {e.code}: {e.read().decode()[:500]}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('out')
    ap.add_argument('prompt')
    ap.add_argument('-n', type=int, default=1)
    ap.add_argument('--model', default='grok-imagine-image-2.0')
    a = ap.parse_args()
    out = pathlib.Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(a.n) as pool:  # one request per variant, in parallel
        imgs = list(pool.map(lambda _: edit(a.src, a.prompt, a.model), range(a.n)))
    for i, img in enumerate(imgs):
        ext = '.jpg' if img[:2] == b'\xff\xd8' else '.png'
        path = out.with_suffix(ext) if a.n == 1 else out.with_name(f'{out.stem}-{i + 1}{ext}')
        path.write_bytes(img)
        print(path)


if __name__ == '__main__':
    main()
