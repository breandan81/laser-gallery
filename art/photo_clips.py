#!/usr/bin/env python3
"""Animate the Siege Breaker photo stills (art/raw/photo/NAME.jpg) into clips with voices, via
art/gen_clip.py, in parallel. The two women hostages were made by hand in the Imagine app
(art/incoming/hostage_f*/: run, scared, thanks), as the API refuses them.
  python art/photo_clips.py [clip ...]      (default: everything not generated yet)"""
import pathlib
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

ART = pathlib.Path(__file__).resolve().parent
RAW = ART / 'raw/photo'
STATIC = ('Static locked-off camera that never moves or zooms. The plain flat green screen background stays the same. '
          'The whole body stays in frame the whole time.')
MASK = ' He wears the black balaclava ski mask over his whole head and face the entire time; his face is never shown.'
FALL = ('Action movie stunt: the masked gunman jerks backwards as if hit, yells "{yell}", drops his weapon, staggers '
        'and collapses backwards to the floor, then lies still. No blood, no wounds. ')
FIRE = ('The masked gunman shouts "{line}", then fires two short bursts at the camera with strong recoil, then keeps '
        'aiming steadily, breathing. ')
CLIPS = {  # name: (still, prompt, seconds)
    'thug1_taunt': ('thug-1', 'The masked gunman keeps aiming at the camera and shouts angrily "Over there! Get him!" '
                    'He stays in place.' + MASK + ' ' + STATIC, 3),
    'thug2_fire': ('thug2', FIRE.format(line='Nobody move!') + MASK + ' ' + STATIC, 4),
    'thug2_fall': ('thug2', FALL.format(yell='Aaargh!') + MASK + ' ' + STATIC, 3),
    'thug3_fire': ('thug3', FIRE.format(line='Get down! Down!') + MASK + ' ' + STATIC, 4),
    'thug3_fall': ('thug3', FALL.format(yell='Whoa! Ugh!') + MASK + ' ' + STATIC, 3),
    'boss_fire': ('boss', 'The huge masked boss laughs, shouts "This resort is mine!", then fires a long burst from '
                  'his machine gun at the camera with heavy recoil, then keeps aiming.' + MASK + ' ' + STATIC, 5),
    'boss_flinch': ('boss', 'The huge masked boss is hit and staggers a step back, grunting "Argh!", then recovers, '
                    'roars angrily and aims his machine gun at the camera again. No blood.' + MASK + ' ' + STATIC, 3),
    'boss_fall': ('boss', 'Action movie stunt: the huge masked boss is knocked back, bellows "Noooo!", drops his '
                  'machine gun, falls to his knees and then crashes face down to the floor and lies still. No blood, '
                  'no wounds.' + MASK + ' ' + STATIC, 4),
    'hostage_m_run': ('hostage_m', 'He panics and runs from left to right, screaming "Help! Don\'t shoot!", arms '
                      'flailing. The camera tracks alongside him so he stays centered in the frame the whole time. '
                      'The plain flat green screen background stays the same. His whole body stays in frame.', 4),
    'hostage_m_scared': ('hostage_m', 'He stands in place trembling with his hands raised, glancing around in fear, '
                         'and stammers "Please, I have a family!" ' + STATIC, 4),
    'hostage_m_thanks': ('hostage_m', 'He lowers his hands in relief, grins, and says "Thank you! Oh, thank you!" '
                         + STATIC, 4),
}


def one(name):
    still, prompt, secs = CLIPS[name]
    r = subprocess.run([sys.executable, str(ART / 'gen_clip.py'), str(RAW / f'{name}.mp4'), str(RAW / f'{still}.jpg'),
                        prompt, '--duration', str(secs)], capture_output=True, text=True)
    return name + ': ' + (r.stdout.strip() or r.stderr.strip()[-300:])


if __name__ == '__main__':
    names = sys.argv[1:] or [n for n in CLIPS if not (RAW / f'{n}.mp4').exists()]
    with ThreadPoolExecutor(6) as pool:
        for line in pool.map(one, names):
            print(line, flush=True)
