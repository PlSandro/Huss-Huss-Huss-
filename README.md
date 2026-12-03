# HUSS 🕺 — Dab Tracking

Webcam tracker inspired by the "while they're out partying btw" reel: every fast
arm swipe pops a neon **HUSS** on screen with a sound, a full dab triggers a
HUSS burst, and a HUD shows the counters and wrist speed.

## Version web (en ligne)

Le site est dans `web/` : HTML + JS, sans build. MediaPipe tourne dans le navigateur
et aucune image ne quitte la machine. Il est déployé automatiquement sur GitHub Pages
par `.github/workflows/pages.yml` à chaque push.

**Défi chronométré** : choisis 10, 20 ou 30 s, puis « Lancer le défi » (ou `Espace`).
Après un compte à rebours de 3 s, chaque swipe vaut 1 HUSS et chaque dab complet 3.
**Score = HUSS ÷ durée (HUSS/s)**, donc comparable entre durées. Le top 10 est
enregistré dans le navigateur (localStorage), sur l'appareil.

Tests JS : `node --test web/tests/*.test.mjs`

En local :
```bash
./web/fetch-vendor.sh                  # MediaPipe (JS + wasm) + modèle de pose -> web/vendor/
python3 -m http.server -d web 8000     # puis http://localhost:8000
```
La caméra exige HTTPS ou `localhost`. Sans webcam, le bouton « Utiliser une vidéo » marche aussi.

## Installation (version Python)

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m huss            # webcam 0, Q / Esc to quit, R to reset the counters
```

The MediaPipe pose model (~6 MB) is downloaded to `models/` on first launch.

**Your sounds:** drop `.mp3` / `.wav` / `.ogg` files into `assets/sounds/`
(e.g. `HUSSHUSS.mp3`). One is picked at random on every HUSS. With no file,
a synthetic "huss" is generated.

### Options

| Option | Effect |
|---|---|
| `--source 1` / `--source video.mp4` | another camera, or a video file |
| `--threshold 3.5` | swipe sensitivity (shoulders/s, default 4) |
| `--no-mirror` | disable the selfie view |
| `--no-sound` | mute |
| `--headless --output out.mp4` | render a video with no window |

## Architecture

```
huss/
├── config.py    # all the thresholds (dataclass Config)
├── body.py      # MediaPipe PoseLandmarker -> Body (shoulders, wrists, nose, hand boxes)
├── gestures.py  # pure logic: speed in shoulders/s, Swipe / Dab detection, Stats
├── effects.py   # Pop + PopSystem: animated HUSS (pop-in, rotation, glow, fade)
├── audio.py     # SoundBank (pygame) + synth_huss() fallback
├── hud.py       # labels, Left/Right boxes, speed meter, status
└── app.py       # loop: camera -> pose -> gestures -> sound/fx/HUD -> window
```

- **Speed normalised by shoulder width** (shoulders/s): detection works
  near or far from the camera. The m/s readout is an estimate (shoulders ≈ 32 cm).
- **Swipe ("HALF")**: smoothed wrist speed above the threshold, mostly
  horizontal movement, 0.35 s cooldown per hand.
- **Dab ("DABS")**: one arm stretched out at or above shoulder height, the
  other wrist near the face.
- `gestures.py` imports neither OpenCV nor MediaPipe, so it is fully tested.

## Tests

```bash
pip install pytest && python -m pytest
```

> Linux: MediaPipe needs `libegl1` / `libgles2` (`sudo apt install libegl1 libgles2`).
