#!/usr/bin/env python3
"""Pasture Patrol's recorded sounds: moos cut from the generated clips' soundtracks
(art/raw/pasture/sfx/*.wav, from gen_sound.py) to static/sfx/pasture_*.mp3. The first painted-cow
clips sounded like people; these come from a photo of a real cow ("real farm footage" prompts).
Candidates go on /sounds for choosing by ear.
  python art/make_pasture_sfx.py"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from make_sfx import cut, load_any, save  # noqa: E402

RAW = pathlib.Path(__file__).resolve().parent / 'raw/pasture/sfx'
CANDIDATES = {  # name: (clip, start s, end s)
    'a': ('moo_real3', 0.5, 4.35),   # one long low moo
    'b': ('moo_real1', 0.5, 1.35),   # four short moos: each on its own
    'c': ('moo_real1', 1.45, 2.3),
    'd': ('moo_real1', 2.45, 3.3),
    'e': ('moo_real1', 3.45, 4.4),
    'f': ('moo_real2', 0.0, 4.0),    # long, rising
    'g': ('moo_alarm1', 0.35, 1.35), # alarm bellows
    'h': ('moo_alarm1', 1.45, 1.95),
    'i': ('moo_alarm2', 0.95, 1.55),
}


def main():
    for name, (clip, t0, t1) in CANDIDATES.items():
        save(f'pasture_cand_{name}', cut(load_any(RAW / f'{clip}.wav'), t0, t1))


if __name__ == '__main__':
    main()
