"""Sound playback. Drop your own .mp3/.wav/.ogg files in assets/sounds/ —
one is picked at random on every HUSS. With no files, a synthetic 'huss'
(breathy noise burst) is generated. Audio failures never crash the app."""

from __future__ import annotations

import random
from pathlib import Path

import numpy as np

SAMPLE_RATE = 44100
EXTS = {".mp3", ".wav", ".ogg"}


def synth_huss(duration: float = 0.32, sr: int = SAMPLE_RATE, seed: int = 0) -> np.ndarray:
    """A short 'hhuss' — high-passed noise with a fast attack and an 'ss' tail."""
    rng = np.random.default_rng(seed)
    n = int(duration * sr)
    t = np.linspace(0, duration, n, endpoint=False)
    noise = rng.standard_normal(n)
    hiss = np.diff(noise, prepend=0.0)               # crude high-pass -> 'ss'
    breath = np.convolve(noise, np.ones(8) / 8, "same")  # darker -> 'hu'
    mix = np.where(t < duration * 0.35, 0.6 * breath + 0.4 * hiss, hiss)
    env = np.minimum(1.0, t / 0.015) * np.exp(-t * 7.0)
    out = mix * env
    out /= np.max(np.abs(out)) + 1e-9
    return (out * 0.8 * 32767).astype(np.int16)


class SoundBank:
    def __init__(self, sounds_dir: Path, enabled: bool = True):
        self.sounds: list = []
        self.enabled = False
        if not enabled:
            return
        try:
            import pygame

            pygame.mixer.pre_init(SAMPLE_RATE, -16, 2, 256)
            pygame.mixer.init()
            pygame.mixer.set_num_channels(16)
            for f in sorted(Path(sounds_dir).glob("*")):
                if f.suffix.lower() in EXTS:
                    try:
                        self.sounds.append(pygame.mixer.Sound(str(f)))
                    except pygame.error as e:
                        print(f"[audio] skip {f.name}: {e}")
            if not self.sounds:
                for seed in range(3):
                    mono = synth_huss(seed=seed)
                    stereo = np.ascontiguousarray(np.column_stack([mono, mono]))
                    self.sounds.append(pygame.sndarray.make_sound(stereo))
            print(f"Loaded {len(self.sounds)} sounds from {sounds_dir}")
            self.enabled = True
        except Exception as e:  # no audio device, no pygame, ...
            print(f"[audio] disabled: {e}")

    def play(self, volume: float = 1.0) -> None:
        if not self.enabled or not self.sounds:
            return
        snd = random.choice(self.sounds)
        snd.set_volume(max(0.0, min(1.0, volume)))
        snd.play()
