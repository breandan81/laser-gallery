#!/usr/bin/env python3
"""Siege Breaker's voices and gunfire, cut from the generated clips' soundtracks (times found with
faster-whisper word timings and a loudness envelope) into static/sfx/siege_*.mp3.
  python art/make_siege_sfx.py"""
import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from make_sfx import cut, load_any, save  # noqa: E402

ART = pathlib.Path(__file__).resolve().parent
RAW, IN = ART / 'raw/photo', ART / 'incoming'
CUTS = {  # name: (clip, start s, end s)
    'siege_thug1_taunt': (RAW / 'thug1_taunt.mp4', 0.1, 2.5),     # "Over there! Get him!"
    'siege_thug2_taunt': (RAW / 'thug2_fire.mp4', 0.0, 1.1),      # "Nobody move!"
    'siege_thug3_taunt': (RAW / 'thug3_fire.mp4', 0.15, 0.85),    # "Get down!"
    'siege_thug1_yell': (RAW / 'thug_fall1.mp4', 0.45, 1.2),
    'siege_thug2_yell': (RAW / 'thug2_fall.mp4', 0.0, 1.1),       # "Ahh!"
    'siege_thug3_yell': (RAW / 'thug3_fall.mp4', 0.0, 1.1),       # "Whoa!"
    'siege_boss_line': (RAW / 'boss_fire.mp4', 0.0, 2.5),         # "This resort is mine!"
    'siege_boss_grunt': (RAW / 'boss_flinch.mp4', 0.15, 0.8),
    'siege_boss_roar': (RAW / 'boss_flinch.mp4', 1.2, 2.8),
    'siege_boss_fall': (RAW / 'boss_fall.mp4', 0.15, 1.3),        # "Noooo!"
    'siege_burst': (RAW / 'thug3_fire.mp4', 1.0, 1.9),            # a real-sounding enemy burst
    'siege_boss_burst': (RAW / 'boss_fire.mp4', 2.7, 4.4),
    'siege_hf_help': (IN / 'hostage_f/run.mp4', 0.0, 2.6),        # "Help! Somebody help me!"
    'siege_hf_please': (IN / 'hostage_f/scared.mp4', 0.9, 2.5),   # "Please, don't shoot!"
    'siege_hf_thanks': (IN / 'hostage_f/thanks.mp4', 1.2, 4.0),   # "Thank you, thank you"
    'siege_hf2_help': (IN / 'hostage_f2/run.mp4', 0.0, 2.2),
    'siege_hf2_please': (IN / 'hostage_f2/scared.mp4', 0.3, 2.0),
    'siege_hf2_thanks': (IN / 'hostage_f2/thanks.mp4', 0.4, 3.3),
    'siege_hm_help': (RAW / 'hostage_m_run.mp4', 0.2, 1.3),       # "Help! Don't shoot!"
    'siege_hm_please': (RAW / 'hostage_m_scared.mp4', 0.4, 2.5),  # "Please, I have a family!"
    'siege_hm_thanks': (RAW / 'hostage_m_thanks.mp4', 0.9, 3.9),  # "Thank you, all, thank you"
}

# shot, he lies there going "ow... sssss... ow... sssss..." for far too long: the clip's yelp and three
# ow-sss rounds, then its last two rounds again, twice (seconds into hostage_m_hurt.mp4)
GROAN = [(0.3, 5.95), (2.45, 4.3), (4.3, 5.95), (2.45, 4.3), (4.3, 5.95)]

if __name__ == '__main__':
    for name, (clip, t0, t1) in CUTS.items():
        save(name, cut(load_any(clip), t0, t1))
    x = load_any(RAW / 'hostage_m_hurt.mp4')
    save('siege_hm_hurt', np.concatenate([cut(x, t0, t1) for t0, t1 in GROAN]))
