#!/usr/bin/env python3
"""Check Six's backdrop (art/raw/six/), the only painted art: everything else is built in code.
  python art/six_art.py"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from gen import generate  # noqa: E402

RAW = pathlib.Path(__file__).resolve().parent / 'raw/six'
PROMPT = ('Deep space panorama for a sci-fi game background: a vast dark starfield with a wispy violet and teal '
          'nebula drifting across it, a faint distant spiral galaxy, and a small ringed gas giant planet low on '
          'the left, lit from one side. Mostly dark, rich deep colours, cinematic, no spaceships, no text, wide 16:9')

if __name__ == '__main__':
    RAW.mkdir(parents=True, exist_ok=True)
    for i, img in enumerate(generate(PROMPT, 'grok-imagine-image-2.0', '16:9', 2)):
        (RAW / f'nebula{i}.jpg').write_bytes(img)
        print('wrote', RAW / f'nebula{i}.jpg')
