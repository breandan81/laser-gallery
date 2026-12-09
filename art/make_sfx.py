#!/usr/bin/env python3
"""Cut game sound effects out of the generated clips' soundtracks (art/raw/snd_*.wav):
trim, fade, peak-normalise, and write MP3s to static/sfx/.
  python art/make_sfx.py"""
import pathlib
import subprocess
import wave

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW, OUT = ROOT / 'art/raw', ROOT / 'static/sfx'
SR = 44100


def load(name):
    w = wave.open(str(RAW / f'{name}.wav'))
    return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768


def load_any(path):
    """Any audio file, decoded with ffmpeg to mono 44.1 kHz."""
    pcm = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', str(path), '-ac', '1', '-ar', str(SR),
                          '-f', 's16le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(pcm, np.int16).astype(np.float32) / 32768


def save(name, x, peak_db=-3.0):
    fade = int(0.012 * SR)
    x = x.copy()
    x[:fade] *= np.linspace(0, 1, fade)
    x[-fade:] *= np.linspace(1, 0, fade)
    x *= 10 ** (peak_db / 20) / max(1e-4, np.abs(x).max())
    pcm = (x * 32767).astype(np.int16).tobytes()
    OUT.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1',
                    '-i', '-', '-c:a', 'libmp3lame', '-q:a', '3', str(OUT / f'{name}.mp3')], input=pcm, check=True)
    print(f'{name}.mp3  {len(x) / SR:.2f}s')


def cut(x, t0, t1):
    return x[int(t0 * SR):int(t1 * SR)]


def bursts(x, thresh_db=-22, min_gap=0.12):
    """(start, end) seconds of loud stretches, measured on a 10 ms envelope relative to the peak."""
    hop = SR // 100
    env = np.array([np.sqrt(np.mean(x[i:i + hop] ** 2)) for i in range(0, len(x) - hop, hop)])
    loud = 20 * np.log10(np.maximum(env, 1e-6) / env.max()) > thresh_db
    out, start = [], None
    for i, on in enumerate(loud):
        if on and start is None:
            start = i
        elif not on and start is not None:
            if out and (start - out[-1][1]) * hop / SR < min_gap:
                out[-1] = (out[-1][0], i)
            else:
                out.append((start, i))
            start = None
    return [(s * hop / SR, e * hop / SR, env[s:e].max()) for s, e in out]


def main():
    # the user's snicker: both bursts, minus the stray blip at the very end
    save('dog_laugh', cut(load_any(RAW / 'snicker_laugh.mp3'), 0.1, 3.45))
    # the user's "bad hoomin!" for when you shoot the dog
    save('bad_hoomin', cut(load_any(RAW / 'bad_hoomin.mp3'), 0.06, 2.12))
    # two of the barks
    save('dog_proud', cut(load('snd_dog_proud'), 0.6, 1.5))
    # individual quacks: the loudest separate bursts, each with a little lead-in and tail
    q = load('snd_quacks')
    found = sorted(bursts(q), key=lambda b: -b[2])
    quacks = [b for b in found if 0.08 < b[1] - b[0] < 0.6][:3]
    print('quack bursts', [(round(s, 2), round(e, 2)) for s, e, _ in sorted(quacks)])
    for i, (s, e, _) in enumerate(sorted(quacks)):
        save(f'quack{i + 1}', cut(q, max(0, s - 0.02), e + 0.08))


if __name__ == '__main__':
    main()
