#!/usr/bin/env python3
"""Generate the raw art for Siege Breaker with xAI (art/raw/siege/), in parallel.
  python art/siege_art.py [name ...]      (default: everything not generated yet)
Sprites are on flat magenta for art/key.py; make_siege.py keys and sizes them."""
import pathlib
import sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from gen import generate  # noqa: E402

RAW = pathlib.Path(__file__).resolve().parent / 'raw/siege'
STYLE = ('1990s arcade light-gun shooting game art, bold clean outlines, cel-shaded, vivid colours, '
         'cartoonish not realistic')
SPRITE = ', single full-body character, whole figure visible head to feet, centered, on a flat solid magenta (#ff00ff) background, no shadow, no text'
BG = ', wide 16:9 scene, empty with no people, no text, no logos'
ART = {
    'bg_lobby': ('Interior of a tropical beach resort hotel lobby: marble floor, reception desk in the middle, '
                 'potted palms, pillars, big windows with sea view, bright daylight' + BG, '16:9'),
    'bg_pool': ('Tropical resort pool deck: turquoise pool, white deck chairs, striped cabanas, palm trees, '
                'a thatched tiki bar, ocean behind, sunny' + BG, '16:9'),
    'bg_roof': ('Rooftop helipad of a tall beach resort hotel at sunset, helipad H marking, air vents, railings, '
                'ocean and palm-lined coast far below, dramatic orange and purple sky' + BG, '16:9'),
    'thug_aim': ('Henchman villain in a black balaclava ski mask, black tactical clothes and boots, aiming a '
                 'rifle straight at the viewer, standing' + SPRITE, '2:3'),
    'thug_aim2': ('Henchman villain in a black balaclava ski mask, black tank top and cargo pants, holding a '
                  'pistol pointed at the viewer, crouching slightly' + SPRITE, '2:3'),
    'thug_hit': ('Henchman villain in a black balaclava ski mask and black tactical clothes, knocked backwards '
                 'off his feet by a hit, arms flung up, rifle flying out of his hands, comic dazed, no blood' + SPRITE, '2:3'),
    'boss': ('Huge muscular villain boss in a black balaclava ski mask and a grey armoured vest, holding a big '
             'machine gun at the hip, snarling, standing wide' + SPRITE, '2:3'),
    'hostage_f': ('Frightened young woman tourist in a blue bikini and a straw sun hat, hands raised in '
                  'surrender, standing' + SPRITE, '2:3'),
    'hostage_f2': ('Frightened woman tourist in a yellow bikini with sunglasses pushed up on her head, hands '
                   'raised in surrender, standing' + SPRITE, '2:3'),
    'hostage_m': ('Frightened chubby middle-aged man tourist in a loud green Hawaiian shirt, swim trunks and '
                  'flip-flops, hands raised in surrender, standing' + SPRITE, '2:3'),
    'barrel': ('A red explosive oil drum barrel with a yellow flammable hazard symbol, upright, single object, '
               'centered, on a flat solid magenta (#ff00ff) background, no shadow, no text', '1:1'),
    'crates': ('A stack of two wooden shipping crates, front view, single object, centered, on a flat solid '
               'magenta (#ff00ff) background, no shadow, no text', '1:1'),
}


def one(name):
    prompt, aspect = ART[name]
    img = generate(STYLE + '. ' + prompt, 'grok-imagine-image-2.0', aspect, 1)[0]
    ext = '.jpg' if img[:2] == b'\xff\xd8' else '.png'
    (RAW / (name + ext)).write_bytes(img)
    return name


if __name__ == '__main__':
    RAW.mkdir(parents=True, exist_ok=True)
    names = sys.argv[1:] or [n for n in ART if not list(RAW.glob(n + '.*'))]
    with ThreadPoolExecutor(6) as pool:
        for n in pool.map(one, names):
            print(n, flush=True)
