#!/usr/bin/env python3
"""Generate game art with xAI's image API.
  python art/gen.py OUT.png "prompt" [--model grok-imagine-image-2.0] [--aspect 16:9] [-n 1]
With -n > 1 writes OUT-1.png, OUT-2.png, ... Key is read from ~/AIML/.secrets/xai."""
import argparse
import base64
import json
import pathlib
import re
import urllib.error
import urllib.request

KEY = re.search(r'xai-[A-Za-z0-9]+', (pathlib.Path.home() / 'AIML/.secrets/xai').read_text()).group(0)


def generate(prompt, model, aspect, n):
    body = {'model': model, 'prompt': prompt, 'n': n, 'response_format': 'b64_json'}
    if aspect:
        body['aspect_ratio'] = aspect
    req = urllib.request.Request('https://api.x.ai/v1/images/generations', data=json.dumps(body).encode(),
                                 headers={'Authorization': f'Bearer {KEY}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        raise SystemExit(f'HTTP {e.code}: {e.read().decode()[:500]}')
    return [base64.b64decode(d['b64_json']) for d in data['data']]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('prompt')
    ap.add_argument('--model', default='grok-imagine-image-2.0')
    ap.add_argument('--aspect', default=None)
    ap.add_argument('-n', type=int, default=1)
    a = ap.parse_args()
    out = pathlib.Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    for i, img in enumerate(generate(a.prompt, a.model, a.aspect, a.n)):
        ext = '.jpg' if img[:2] == b'\xff\xd8' else '.png'  # the API usually returns JPEG
        path = out.with_suffix(ext) if a.n == 1 else out.with_name(f'{out.stem}-{i + 1}{ext}')
        path.write_bytes(img)
        print(path)


if __name__ == '__main__':
    main()
