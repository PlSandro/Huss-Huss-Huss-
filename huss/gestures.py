"""Pure motion logic (no OpenCV, no MediaPipe) — easy to unit test.

Feed it one `Body` per frame; it returns the gesture events that happened:
  * Swipe  — one wrist moved sideways faster than the threshold  ("HALF")
  * Dab    — one arm stretched out, the other wrist tucked at the face ("DAB")
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

from .body import Body, Point
from .config import Config

HANDS = ("Left", "Right")


@dataclass
class Swipe:
    hand: str
    direction: str  # "left" | "right"
    speed: float    # shoulders / s
    mps: float      # rough m/s
    pos: Point


@dataclass
class Dab:
    side: str       # side the extended arm points to
    pos: Point      # extended wrist


@dataclass
class Stats:
    dabs: int = 0
    halves: int = 0
    best: float = 0.0
    speed: dict[str, float] = field(default_factory=lambda: {h: 0.0 for h in HANDS})

    @property
    def max_speed(self) -> float:
        return max(self.speed.values())


class GestureDetector:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.stats = Stats()
        self._prev: dict[str, tuple[Point, float]] = {}
        self._vel: dict[str, tuple[float, float]] = {h: (0.0, 0.0) for h in HANDS}
        self._last_swipe: dict[str, float] = {h: -1e9 for h in HANDS}
        self._last_dab = -1e9

    def reset_motion(self) -> None:
        """Call when the body is lost so we don't compute a huge jump later."""
        self._prev.clear()
        for h in HANDS:
            self._vel[h] = (0.0, 0.0)
            self.stats.speed[h] = 0.0

    def update(self, body: Body | None, t: float) -> list[Swipe | Dab]:
        if body is None:
            self.reset_motion()
            return []
        events: list[Swipe | Dab] = []
        sw = body.shoulder_width
        for hand in HANDS:
            ev = self._update_hand(body, hand, sw, t)
            if ev:
                events.append(ev)
        dab = self._detect_dab(body, sw, t)
        if dab:
            events.append(dab)
        return events

    # -- swipes -------------------------------------------------------------
    def _update_hand(self, body: Body, hand: str, sw: float, t: float) -> Swipe | None:
        cfg = self.cfg
        if not body.visible.get(hand, True):
            self._prev.pop(hand, None)
            self.stats.speed[hand] = 0.0
            return None
        pos = body.wrists[hand]
        prev = self._prev.get(hand)
        self._prev[hand] = (pos, t)
        if prev is None:
            return None
        (px, py), pt = prev
        dt = t - pt
        if dt <= 1e-4 or dt > 0.25:  # stale sample: skip
            return None

        vx, vy = (pos[0] - px) / dt / sw, (pos[1] - py) / dt / sw
        a = cfg.speed_smoothing
        ox, oy = self._vel[hand]
        vx, vy = a * ox + (1 - a) * vx, a * oy + (1 - a) * vy
        self._vel[hand] = (vx, vy)
        speed = math.hypot(vx, vy)
        self.stats.speed[hand] = speed

        if (
            speed >= cfg.swipe_threshold
            and abs(vx) >= cfg.min_horizontal_ratio * speed
            and t - self._last_swipe[hand] >= cfg.swipe_cooldown
        ):
            self._last_swipe[hand] = t
            self.stats.halves += 1
            self.stats.best = max(self.stats.best, speed)
            return Swipe(
                hand=hand,
                direction="right" if vx > 0 else "left",
                speed=speed,
                mps=speed * cfg.shoulder_width_m,
                pos=pos,
            )
        return None

    # -- dab ----------------------------------------------------------------
    def _detect_dab(self, body: Body, sw: float, t: float) -> Dab | None:
        cfg = self.cfg
        if t - self._last_dab < cfg.dab_cooldown or not all(body.visible.values()):
            return None
        cx, cy = body.torso_center
        nx, ny = body.nose
        for ext, tuck in (("Left", "Right"), ("Right", "Left")):
            ex, ey = body.wrists[ext]
            tx, ty = body.wrists[tuck]
            extended = (
                math.hypot(ex - cx, ey - cy) / sw >= cfg.dab_extend
                and ey <= cy + 0.2 * sw                     # at or above shoulder line
                and (ex - cx) * (1 if ext == "Right" else -1) > 0  # on its own side
            )
            tucked = math.hypot(tx - nx, ty - ny) / sw <= cfg.dab_face
            if extended and tucked:
                self._last_dab = t
                self.stats.dabs += 1
                return Dab(side=ext, pos=(ex, ey))
        return None
