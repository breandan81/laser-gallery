#!/usr/bin/env python3
"""Pea Brains' zombie voices, cut from the soundtracks of the clips the frames came from
(art/raw/lawn/*.mp4, lawn_art.py) to static/sfx/lawn_*.mp3. (Whisper hears "Brains! Brains!" in the
walker's clip, laughing in the runner's, nothing in the rest: groans, growls and thuds.)
  python art/make_lawn_sfx.py"""
import pathlib
import subprocess
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from make_sfx import cut, load_any, save  # noqa: E402

RAW = pathlib.Path(__file__).resolve().parent / 'raw/lawn'
CUTS = {  # name: (clip, start s, end s)
    'walker_groan1': ('walker_walk', 0.45, 2.9),   # "Braaains..."
    'walker_groan2': ('walker_walk', 3.15, 5.6),
    'runner_groan': ('runner_walk', 0.0, 1.6),     # cackling
    'brute_groan': ('brute_walk', 0.8, 3.2),       # growls and stomps
    'walker_fall': ('walker_fall', 0.2, 2.9),
    'runner_fall': ('runner_fall', 0.6, 3.1),
    'brute_fall': ('brute_fall', 0.2, 3.4),
}


def main():
    for name, (clip, t0, t1) in CUTS.items():
        wav = RAW / f'{clip}.wav'
        if not wav.exists():
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(RAW / f'{clip}.mp4'), '-vn', '-ac', '1', '-ar', '44100',
                            str(wav)], check=True)
        save(f'lawn_{name}', cut(load_any(wav), t0, t1))


if __name__ == '__main__':
    main()
