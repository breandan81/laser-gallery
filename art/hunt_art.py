#!/usr/bin/env python3
"""Generate the raw poses for Deer Season with xAI (art/raw/hunt/), in parallel.
  python art/hunt_art.py [name ...]      (default: everything not generated yet)
Every pose is an edit of the one broadside buck or boar (art/edit.py), so it stays the same animal.
The small game (rabbit_*, squirrel_*, bg_small) was made one picture at a time with gen.py and
edit.py in the same way: a sitting animal, then its other poses as edits of it.
make_hunt.py keys and sizes them; static/hunt_model.js says where the anatomy sits in each."""
import pathlib
import sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from edit import edit  # noqa: E402

RAW = pathlib.Path(__file__).resolve().parent / 'raw/hunt'
BASE = {'deer': 'deer_broadside-1.jpg', 'hog': 'hog_broadside-2.jpg'}
KEEP = ('. Same individual animal, same colours, same size and realistic photograph style, camera level with its '
        'chest, whole animal in frame, nothing cropped, on the same perfectly flat solid pure magenta background, '
        'no ground, no shadow, no grass, no blood, no text.')
POSES = {
    'deer_quarter_away': 'Turn this buck so it stands quartering away from the camera at 45 degrees: its rump and near hind leg are closest to the camera, its chest and head point away to the right, head up',
    'deer_quarter_to': 'Turn this buck so it stands quartering toward the camera at 45 degrees: its chest and near front shoulder are closest to the camera, its rump recedes behind to the left, it faces to the right and toward the camera, head up',
    'deer_facing': 'Turn this buck so it stands facing the camera head-on, its chest straight at the camera, body directly behind the chest, head up looking at the camera',
    'deer_away': 'Turn this buck so it stands facing directly away from the camera, seen exactly from behind: rump and tail toward the camera, head up beyond the rump',
    'deer_graze': 'The buck lowers its neck and head to the ground to graze; the body stays in exact side profile facing right, all four legs standing',
    'deer_alert': 'The buck turns only its head to stare straight at the camera, ears forward, alarmed; the body and neck stay in exact side profile facing right',
    'deer_walk': 'The buck walks calmly to the right in exact side profile, legs mid-stride, head carried a little low and forward',
    'deer_bedded': 'The buck is bedded down, lying on its belly with legs folded under it, in exact side profile facing right, head up',
    'deer_run': 'The buck runs flat out to the right in exact side profile, bounding, legs stretched, white tail flagged up',
    'deer_down': 'The buck lies on its side on the ground, asleep and limp, legs out toward the camera, head resting on the ground at the right, eyes closed, seen from the side at ground level',
    'hog_quarter_away': 'Turn this boar so it stands quartering away from the camera at 45 degrees: its rump and near hind leg are closest to the camera, its shoulders and head point away to the right',
    'hog_quarter_to': 'Turn this boar so it stands quartering toward the camera at 45 degrees: its near front shoulder and head are closest to the camera, its rump recedes behind to the left, it faces to the right and toward the camera',
    'hog_facing': 'Turn this boar so it stands facing the camera head-on, head low, body directly behind the head',
    'hog_away': 'Turn this boar so it stands facing directly away from the camera, seen exactly from behind: rump and tail toward the camera',
    'hog_root': 'The boar lowers its head and snout to the ground to root for food; the body stays in exact side profile facing right, all four legs standing',
    'hog_walk': 'The boar trots to the right in exact side profile, legs mid-stride',
    'hog_run': 'The boar runs flat out to the right in exact side profile, legs stretched in a gallop',
    'hog_down': 'The boar lies on its side on the ground, asleep and limp, legs out toward the camera, head resting on the ground at the right, eyes closed, seen from the side at ground level',
}


# The other deer: every one of the buck's poses, edited into a different animal standing the same way,
# so the anatomy placed on the buck fits them all.
KINDS = {
    'doe': 'an adult whitetail doe: no antlers at all, smooth rounded top of the head between the ears, long slender muzzle, slim neck, long lean body',
    'button': 'a whitetail button buck, a 6-month-old male fawn: no antlers, only two small hair-covered bumps on a flat-topped forehead, short stubby muzzle, big-looking ears, short thin neck, small square compact body, plain grey-brown winter coat with absolutely no spots',
    'shed': 'a mature whitetail buck that has just shed its antlers: no antlers at all, two raw round pale pedicle scars on top of the forehead, thick muscular neck, heavy blocky head, deep heavy body',
    'spike': 'a yearling whitetail spike buck: instead of the big rack it has only two short thin straight unbranched spike antlers, each a single point about as long as its ear, no forks and no other points, slim neck, lean young body',
    'fallow': 'a mature fallow deer buck: wide flat palmated moose-like antlers, chestnut coat with white spots along the back and flanks, white belly, a black line down the tail, prominent Adam\'s apple',
    'axis': 'a mature axis deer (chital) buck: long slender lyre-shaped antlers with three points a side, bright reddish-brown coat covered in rows of white spots, dark stripe down the spine, clean white throat patch and belly',
}
KIND_KEEP = ('. Keep exactly the same pose, position, size in the frame, leg placement, body outline and camera angle as the original; '
             'only the animal changes. If it has antlers they fit completely inside the frame. Realistic photograph style, on the same '
             'perfectly flat solid pure magenta background, no ground, no shadow, no blood, no text.')
DEER_POSES = ['broadside'] + [n.split('_', 1)[1] for n in POSES if n.startswith('deer_')]
ALL = list(POSES) + [f'{k}_{p}' for k in KINDS for p in DEER_POSES]


def run(name):
    out = RAW / f'{name}.jpg'
    kind, pose = name.split('_', 1)
    if kind in KINDS:
        src = RAW / (BASE['deer'] if pose == 'broadside' else f'deer_{pose}.jpg')
        prompt = f'Change this deer into {KINDS[kind]}' + KIND_KEEP
        if pose in ('facing', 'away'):
            prompt += ' The body stays perfectly square to the camera, hidden straight behind the ' + ('chest.' if pose == 'facing' else 'rump.')
    else:
        src, prompt = RAW / BASE[kind], POSES[name] + KEEP
    try:
        out.write_bytes(edit(src, prompt, 'grok-imagine-image-2.0'))
        print('wrote', out.name, flush=True)
    except SystemExit as e:
        print('FAILED', name, e, flush=True)


if __name__ == '__main__':
    names = sys.argv[1:] or [n for n in ALL if not (RAW / f'{n}.jpg').exists()]
    with ThreadPoolExecutor(5) as ex:
        list(ex.map(run, names))
