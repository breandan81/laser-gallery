#!/usr/bin/env python3
"""Photoreal stills for Siege Breaker (art/raw/photo/), in parallel. Characters stand on a chroma
green screen, ready to be animated by art/gen_clip.py.
  python art/photo_stills.py [name ...]      (default: everything not generated yet)"""
import pathlib
import sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from gen import generate  # noqa: E402

RAW = pathlib.Path(__file__).resolve().parent / 'raw/photo'
LOOK = 'Photorealistic photo, like a still from a 1990s action movie, studio lighting. '
GREEN = (' Full body visible head to feet with space around, centered, standing on a plain flat chroma-key green '
         'screen background that fills the whole frame, evenly lit, no floor shadow, no text')
MASK = ' The black balaclava ski mask covers his whole head and face except the eyes.'
STILLS = {
    'thug2': ('A lean gunman in a black balaclava ski mask, black tank top, black cargo trousers and boots, '
              'aiming a pistol straight at the camera with both hands.' + MASK + GREEN, '9:16'),
    'thug3': ('A stocky gunman in a black balaclava ski mask, black hooded sweatshirt, dark jeans and boots, '
              'aiming a compact submachine gun straight at the camera.' + MASK + GREEN, '9:16'),
    'boss': ('A huge muscular gang boss in a black balaclava ski mask and a heavy grey armoured vest over a black '
             'shirt, black trousers and boots, holding a big belt-fed machine gun at the hip pointed at the camera, '
             'wide stance.' + MASK + GREEN, '9:16'),
    # (photoreal bikinis and swimsuits are refused by the image service's moderation)
    'hostage_f': ('A frightened young woman tourist in a white linen beach cover-up dress over her swimwear and a '
                  'wide straw sun hat, barefoot, hands raised in surrender.' + GREEN, '9:16'),
    'hostage_f2': ('A frightened woman tourist in a yellow summer beach dress with sunglasses pushed up on her '
                   'head, wearing sandals, hands raised in surrender.' + GREEN, '9:16'),
    'hostage_m': ('A frightened chubby middle-aged man tourist in a loud green Hawaiian shirt, swim trunks and '
                  'flip-flops, hands raised in surrender.' + GREEN, '9:16'),
    'bg_pool': ('Photorealistic wide photo of a tropical resort pool deck: turquoise pool on the left, white '
                'deck chairs, striped cabanas, palm trees, a thatched tiki bar on the right, ocean behind, sunny, '
                'empty with no people, no text, cinematic 1990s action movie look', '16:9'),
    'bg_roof': ('Photorealistic wide photo of the rooftop helipad of a tall beach resort hotel at sunset: a '
                'helipad H marking in the middle, air conditioning units, railings, ocean and coastline far '
                'below, dramatic orange and purple sky, empty with no people, no text, cinematic 1990s action '
                'movie look', '16:9'),
    'bg_beach': ('Photorealistic wide photo of a tropical resort beach: white sand in the foreground, a wooden '
                 'lifeguard tower on the left, a row of overturned kayaks and a stack of beach loungers, a wooden '
                 'boardwalk across the middle, palm trees, turquoise sea and sky behind, sunny, empty with no people, '
                 'no text, cinematic 1990s action movie look', '16:9'),
    'bg_kitchen': ('Photorealistic wide photo of a big hotel restaurant kitchen: long stainless steel counter across '
                   'the middle at waist height, steel shelving with pots, swinging double doors at the back, hanging '
                   'pans, a walk-in fridge door on the right, bright fluorescent light, empty with no people, no text, '
                   'cinematic 1990s action movie look', '16:9'),
    'bg_garage': ('Photorealistic wide photo of an underground hotel parking garage: concrete pillars, a few parked '
                  'cars, a delivery van on the right, yellow painted lines, an elevator door at the back, harsh '
                  'overhead strip lights, a little gloomy, empty with no people, no text, cinematic 1990s action movie '
                  'look', '16:9'),
    'bg_marina': ('Photorealistic wide photo of a resort marina at dusk: a wooden dock across the foreground, a big '
                  'white luxury motor yacht moored in the middle, stacked cargo crates and coiled ropes on the dock, '
                  'a small harbour office on the left, string lights, calm water, orange sky, empty with no people, '
                  'no text, cinematic 1990s action movie look', '16:9'),
}


def one(name):
    prompt, aspect = STILLS[name]
    img = generate(prompt if name.startswith('bg_') else LOOK + prompt, 'grok-imagine-image-2.0', aspect, 1)[0]
    (RAW / (name + '.jpg')).write_bytes(img)
    return name


if __name__ == '__main__':
    RAW.mkdir(parents=True, exist_ok=True)
    names = sys.argv[1:] or [n for n in STILLS if not (RAW / (n + '.jpg')).exists()]
    with ThreadPoolExecutor(8) as pool:
        for n in pool.map(one, names):
            print(n, flush=True)
