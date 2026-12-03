"""Main loop: camera -> pose -> gestures -> sound + HUSS pops + HUD -> window."""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import cv2

from .audio import SoundBank
from .body import PoseTracker
from .config import POSE_MODEL_URL, Config
from .effects import PopSystem
from .gestures import Dab, GestureDetector, Swipe
from .hud import draw_hud

WINDOW = "Dab Tracking"


def parse_args(argv=None) -> tuple[Config, argparse.Namespace]:
    cfg = Config()
    p = argparse.ArgumentParser(prog="huss", description="Swipe fast, get HUSSed.")
    p.add_argument("--source", default=cfg.source, help="webcam index or video file (default 0)")
    p.add_argument("--threshold", type=float, default=cfg.swipe_threshold,
                   help="swipe speed in shoulders/s (default %(default)s)")
    p.add_argument("--no-mirror", action="store_true", help="disable selfie mirroring")
    p.add_argument("--no-sound", action="store_true")
    p.add_argument("--sounds", type=Path, default=cfg.sounds_dir, help="folder of .mp3/.wav/.ogg")
    p.add_argument("--headless", action="store_true", help="no window (use with --output)")
    p.add_argument("--output", type=Path, help="record the rendered video to this .mp4")
    a = p.parse_args(argv)
    cfg.source, cfg.swipe_threshold = a.source, a.threshold
    cfg.mirror, cfg.sound, cfg.sounds_dir = not a.no_mirror, not a.no_sound, a.sounds
    return cfg, a


def open_source(cfg: Config) -> tuple[cv2.VideoCapture, bool]:
    is_cam = cfg.source.isdigit()
    cap = cv2.VideoCapture(int(cfg.source) if is_cam else cfg.source)
    if is_cam:
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, cfg.width)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, cfg.height)
    if not cap.isOpened():
        raise SystemExit(f"Cannot open video source {cfg.source!r}. "
                         "On macOS, grant camera access to your terminal.")
    return cap, is_cam


def log_event(ev) -> None:
    if isinstance(ev, Swipe):
        print(f"HALF DAB! {ev.direction} swipe  /  {ev.speed:4.1f} shoulders/s  /  ~{ev.mps:.1f} m/s")
    elif isinstance(ev, Dab):
        print(f"FULL DAB! ({ev.side.lower()} arm out)")


def main(argv=None) -> int:
    cfg, args = parse_args(argv)
    cap, is_cam = open_source(cfg)
    fps_src = cap.get(cv2.CAP_PROP_FPS) or 30.0
    tracker = PoseTracker(cfg.model_path, POSE_MODEL_URL)
    gestures = GestureDetector(cfg)
    pops = PopSystem(life=cfg.pop_life, max_pops=cfg.max_pops)
    sounds = SoundBank(cfg.sounds_dir, enabled=cfg.sound and not args.headless)

    writer = None
    flash_until, frame_i = 0.0, 0
    t_prev, fps = None, 0.0
    t0 = time.monotonic()
    if not args.headless:
        cv2.namedWindow(WINDOW, cv2.WINDOW_NORMAL)

    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if cfg.mirror:
                frame = cv2.flip(frame, 1)
            # webcam: wall clock. file: media clock (so offline renders are exact)
            t = time.monotonic() - t0 if is_cam else frame_i / fps_src
            frame_i += 1
            dt = 0.0 if t_prev is None else t - t_prev
            if dt > 0:
                fps = 0.9 * fps + 0.1 / dt if fps else 1 / dt
            t_prev = t

            body = tracker.process(frame, t)
            for ev in gestures.update(body, t):
                log_event(ev)
                if isinstance(ev, Swipe):
                    power = ev.speed / cfg.swipe_threshold
                    pops.spawn(*ev.pos, t, direction=1 if ev.direction == "right" else -1,
                               scale=min(1.6, 0.8 + 0.25 * power), power=power)
                    sounds.play(min(1.0, 0.5 + 0.2 * power))
                else:
                    pops.burst(*ev.pos, t)
                    sounds.play(1.0)
                    flash_until = t + 0.6

            pops.update(t, dt)
            pops.draw(frame, t)
            draw_hud(frame, body, gestures.stats, cfg.swipe_threshold, fps,
                     flash="DAB!" if t < flash_until else None)

            if args.output:
                if writer is None:
                    h, w = frame.shape[:2]
                    args.output.parent.mkdir(parents=True, exist_ok=True)
                    writer = cv2.VideoWriter(str(args.output), cv2.VideoWriter_fourcc(*"mp4v"),
                                             fps_src, (w, h))
                writer.write(frame)
            if not args.headless:
                cv2.imshow(WINDOW, frame)
                key = cv2.waitKey(1) & 0xFF
                if key in (ord("q"), 27):
                    break
                if key == ord("r"):
                    gestures.stats.dabs = gestures.stats.halves = 0
                    gestures.stats.best = 0.0
    finally:
        cap.release()
        tracker.close()
        if writer is not None:
            writer.release()
        if not args.headless:
            cv2.destroyAllWindows()

    s = gestures.stats
    print(f"\nDABS {s.dabs}  /  HALF {s.halves}  /  BEST {s.best:.1f} shoulders/s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
