#!/usr/bin/env python3
"""Generate the raw art for Pasture Patrol with xAI (art/raw/pasture/), in parallel.
  python art/pasture_art.py [name ...]      (default: everything not generated yet)
Sprites are on flat magenta for art/key.py; make_pasture.py keys and sizes them. The cow's other
poses are edits of cow_stand (art/edit.py) so it stays the same cow; the bison's likewise of bison_stand."""
import pathlib
import sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from gen import generate  # noqa: E402

RAW = pathlib.Path(__file__).resolve().parent / 'raw/pasture'
STYLE = ('1950s science-fiction B-movie poster painting, gouache, rich saturated colours, dramatic moonlight, '
         'painterly but crisp')
SPRITE = (', single object, whole thing visible, centered, on a flat solid magenta (#ff00ff) background, '
          'no magenta or pink on the object itself, no shadow, no text')
ART = {
    'bg_meadow': ('A farm meadow at night under a huge full moon: starry deep-blue sky filling the upper half, '
                  'a red wooden barn and grain silo far off on the left, a split-rail fence, gentle rolling hills, '
                  'the lower third an open grassy pasture, moonlit, wide 16:9 scene, no animals, no people, '
                  'no spaceships, no text', '16:9'),
    'cow_stand': ('A Holstein dairy cow with bold black-and-white patches, pink nose, seen from the side facing right, '
                  'standing on all four legs, friendly' + SPRITE, '4:3'),
    'bison_stand': ('A big shaggy American bison with a huge dark-brown woolly hump and head, short curved horns, '
                    'seen from the side facing right, standing on all four legs, sturdy and stubborn-looking' + SPRITE, '4:3'),
    'ufo_saucer': ('A classic chrome flying saucer seen from slightly below and to the side: silver disc with a '
                   'glass dome on top, a ring of glowing green and yellow lights around the rim' + SPRITE, '16:9'),
    'ufo_scout': ('A small sleek chrome flying saucer, flat and fast-looking, seen slightly from below, a single '
                  'glowing cyan light underneath and blue lights on the rim' + SPRITE, '16:9'),
    'ufo_mother': ('A huge menacing alien mothership saucer seen from below: wide dark gunmetal disc with layered '
                   'rings, rows of glowing green portholes, a big glowing green emitter in the centre underneath'
                   + SPRITE, '16:9'),
}


def run(name):
    prompt, aspect = ART[name]
    out = RAW / f'{name}.jpg'
    out.write_bytes(generate(STYLE + '. ' + prompt, 'grok-imagine-image-2.0', aspect, 1)[0])
    print('wrote', out, flush=True)


if __name__ == '__main__':
    RAW.mkdir(parents=True, exist_ok=True)
    names = sys.argv[1:] or [n for n in ART if not (RAW / f'{n}.jpg').exists()]
    with ThreadPoolExecutor(5) as ex:
        list(ex.map(run, names))
