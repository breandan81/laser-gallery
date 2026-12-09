#!/usr/bin/env python3
"""Raw art for Pea Brains (art/raw/lawn/): the backyard, a giant pea, and three zombies, each
animated by xAI's video model into a shamble and a fall (art/gen_clip.py, ~5 cents a second).
Zombies stand on magenta, not green: their skin is grey-green-ish. make_lawn.py keys and cuts them.
  python art/lawn_art.py stills [name ...]     (default: everything not generated yet)
  python art/lawn_art.py clips [name ...]"""
import pathlib
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

ART = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(ART))
from gen import generate  # noqa: E402

RAW = ART / 'raw/lawn'
LOOK = 'Stylised 3D animated family movie still, goofy and spooky but not gory, soft cinematic lighting. '
SCREEN = (' Full body visible head to feet with space around, facing the camera, centered, standing on a plain flat '
          'solid magenta (#ff00ff) background that fills the whole frame, evenly lit, no floor shadow, no magenta '
          'or pink on the character, no text')
SKIN = 'pale grey-blue skin, dark rings around the eyes, '
STILLS = {
    'bg_lawn': ('Stylised 3D animated family movie still: standing on a wide suburban back lawn at dusk, looking '
                'straight ahead at eye level. Neatly mown green grass fills the whole lower half and stretches far '
                'away to a white picket fence, with houses, spooky bare trees and a purple-orange twilight sky with '
                'a rising full moon above. A few garden gnomes and a birdbath at the edges. Empty: no people, no '
                'creatures, no text. Wide 16:9.', '16:9'),
    'pea': ('A single giant glossy green garden pea, a perfect sphere with a soft highlight, on a flat solid magenta '
            '(#ff00ff) background, no shadow, no text', '1:1'),
    'walker': (LOOK + 'A classic shambling cartoon zombie, ' + SKIN + 'messy hair, torn brown suit and loose tie, '
               'arms stretched out in front, mouth hanging open.' + SCREEN, '9:16'),
    'runner': (LOOK + 'A skinny fast cartoon zombie jogger, ' + SKIN + 'wild hair, torn blue tracksuit and one '
               'sneaker, leaning forward eagerly, grinning.' + SCREEN, '9:16'),
    'brute': (LOOK + 'A huge hulking cartoon zombie, ' + SKIN + 'bald, torn denim overalls over a ripped white '
              'shirt, big fists, broad shoulders, angry.' + SCREEN, '9:16'),
}
STATIC = (' Static locked-off camera that never moves or zooms. The plain flat magenta background stays the same. '
          'The whole body stays in frame the whole time. No blood, no gore.')
CLIPS = {  # name: (still, prompt, seconds)
    'walker_walk': ('walker', 'The zombie shambles toward the camera with a slow stiff lurching walk, arms out, '
                    'groaning "Braaains..."' + STATIC, 6),
    'walker_fall': ('walker', 'The zombie is bonked on the head by a big pea, wobbles dizzily, groans "Uuurgh" and '
                    'flops over backwards onto the floor, then lies still.' + STATIC, 4),
    'runner_walk': ('runner', 'The zombie jogs toward the camera with a fast loping gait, arms pumping, panting and '
                    'snarling.' + STATIC, 5),
    'runner_fall': ('runner', 'The zombie is bonked by a big pea, spins around dizzily, wails "Waaah" and falls flat '
                    'on the floor, then lies still.' + STATIC, 4),
    'brute_walk': ('brute', 'The huge zombie stomps slowly toward the camera with heavy thudding steps, swinging '
                   'its fists, growling.' + STATIC, 6),
    'brute_fall': ('brute', 'The huge zombie is bonked by a big pea, staggers, roars "Raaargh" and topples over '
                   'backwards with a thud, then lies still.' + STATIC, 4),
}


def still(name):
    prompt, aspect = STILLS[name]
    (RAW / f'{name}.jpg').write_bytes(generate(prompt, 'grok-imagine-image-2.0', aspect, 1)[0])
    return name


def clip(name):
    src, prompt, secs = CLIPS[name]
    r = subprocess.run([sys.executable, str(ART / 'gen_clip.py'), str(RAW / f'{name}.mp4'), str(RAW / f'{src}.jpg'),
                        prompt, '--duration', str(secs)], capture_output=True, text=True)
    return name + ': ' + (r.stdout.strip() or r.stderr.strip()[-300:])


if __name__ == '__main__':
    RAW.mkdir(parents=True, exist_ok=True)
    what, names = sys.argv[1], sys.argv[2:]
    table, fn, ext = (STILLS, still, 'jpg') if what == 'stills' else (CLIPS, clip, 'mp4')
    names = names or [n for n in table if not (RAW / f'{n}.{ext}').exists()]
    with ThreadPoolExecutor(6) as pool:
        for line in pool.map(fn, names):
            print(line, flush=True)
