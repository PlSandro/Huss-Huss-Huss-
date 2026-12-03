"""'HUSS' pop-up text particles: spawn, animate, render (rotated + outlined)."""

from __future__ import annotations

import random
from dataclasses import dataclass

import cv2
import numpy as np

# Neon palette (BGR) — mint, pink, sky blue, violet, gold, red
PALETTE = [
    (150, 255, 120),
    (200, 110, 255),
    (255, 200, 90),
    (255, 120, 190),
    (60, 215, 255),
    (90, 90, 255),
]
FONT = cv2.FONT_HERSHEY_DUPLEX


@dataclass
class Pop:
    """One HUSS on screen."""
    text: str
    x: float
    y: float
    vx: float
    vy: float
    angle: float      # degrees
    spin: float       # degrees / s
    color: tuple[int, int, int]
    scale: float
    born: float
    life: float

    def age(self, t: float) -> float:
        return (t - self.born) / self.life

    def alpha(self, t: float) -> float:
        a = self.age(t)
        return 1.0 if a < 0.6 else max(0.0, 1.0 - (a - 0.6) / 0.4)

    def current_scale(self, t: float) -> float:
        a = self.age(t)
        punch = 1.0 + 0.35 * max(0.0, 1.0 - a / 0.15)  # quick pop-in overshoot
        grow = min(1.0, a / 0.08)
        return self.scale * max(0.2, grow) * punch


class PopSystem:
    def __init__(self, life: float = 1.1, max_pops: int = 40, rng: random.Random | None = None):
        self.life = life
        self.max_pops = max_pops
        self.rng = rng or random.Random()
        self.pops: list[Pop] = []

    def spawn(self, x: float, y: float, t: float, direction: int = 0,
              text: str = "HUSS", scale: float = 1.0, power: float = 1.0) -> Pop:
        r = self.rng
        p = Pop(
            text=text,
            x=x + r.uniform(-20, 20),
            y=y + r.uniform(-20, 20),
            vx=direction * r.uniform(80, 180) * power + r.uniform(-40, 40),
            vy=-r.uniform(40, 120),
            angle=r.uniform(-25, 25),
            spin=r.uniform(-30, 30),
            color=r.choice(PALETTE),
            scale=scale * r.uniform(0.9, 1.25),
            born=t,
            life=self.life,
        )
        self.pops.append(p)
        if len(self.pops) > self.max_pops:
            self.pops = self.pops[-self.max_pops:]
        return p

    def burst(self, x: float, y: float, t: float, n: int = 5) -> None:
        for i in range(n):
            self.spawn(x, y, t, direction=(-1) ** i, text="HUSS", scale=1.3, power=1.6)

    def update(self, t: float, dt: float) -> None:
        alive = []
        for p in self.pops:
            if p.age(t) >= 1.0:
                continue
            p.x += p.vx * dt
            p.y += p.vy * dt
            p.vx *= 0.92
            p.vy = p.vy * 0.92 + 30 * dt  # slight float then settle
            p.angle += p.spin * dt
            alive.append(p)
        self.pops = alive

    def draw(self, frame: np.ndarray, t: float) -> None:
        for p in self.pops:
            draw_text_fx(frame, p.text, (p.x, p.y), p.current_scale(t) * 2.2,
                         p.color, p.angle, p.alpha(t))


def draw_text_fx(frame: np.ndarray, text: str, center: tuple[float, float], scale: float,
                 color: tuple[int, int, int], angle: float = 0.0, alpha: float = 1.0) -> None:
    """Draw bold outlined text, rotated by `angle`, alpha-blended at `center`."""
    if alpha <= 0.01 or scale <= 0.05:
        return
    thick = max(2, int(scale * 3))
    outline = thick + max(3, int(scale * 3))
    (tw, th), base = cv2.getTextSize(text, FONT, scale, outline)
    pad = outline + 4
    pw, ph = tw + 2 * pad, th + base + 2 * pad
    side = int(np.hypot(pw, ph)) + 2
    patch = np.zeros((side, side, 3), np.uint8)
    mask = np.zeros((side, side), np.uint8)
    org = ((side - tw) // 2, (side + th) // 2)

    # glow + dark outline + colored fill
    glow = np.zeros_like(patch)
    cv2.putText(glow, text, org, FONT, scale, color, outline + 6, cv2.LINE_AA)
    glow = cv2.GaussianBlur(glow, (0, 0), max(1.0, scale * 3))
    cv2.putText(patch, text, org, FONT, scale, (25, 25, 25), outline, cv2.LINE_AA)
    cv2.putText(patch, text, org, FONT, scale, color, thick, cv2.LINE_AA)
    cv2.putText(mask, text, org, FONT, scale, 255, outline, cv2.LINE_AA)
    glow_mask = cv2.cvtColor(glow, cv2.COLOR_BGR2GRAY)

    if angle:
        M = cv2.getRotationMatrix2D((side / 2, side / 2), angle, 1.0)
        patch = cv2.warpAffine(patch, M, (side, side))
        glow = cv2.warpAffine(glow, M, (side, side))
        mask = cv2.warpAffine(mask, M, (side, side))
        glow_mask = cv2.warpAffine(glow_mask, M, (side, side))

    H, W = frame.shape[:2]
    x0, y0 = int(center[0] - side / 2), int(center[1] - side / 2)
    fx0, fy0, fx1, fy1 = max(0, x0), max(0, y0), min(W, x0 + side), min(H, y0 + side)
    if fx0 >= fx1 or fy0 >= fy1:
        return
    sl = (slice(fy0 - y0, fy1 - y0), slice(fx0 - x0, fx1 - x0))
    roi = frame[fy0:fy1, fx0:fx1].astype(np.float32)

    g = (glow_mask[sl].astype(np.float32) / 255.0 * 0.6 * alpha)[..., None]
    roi = roi * (1 - g) + glow[sl].astype(np.float32) * g
    m = (mask[sl].astype(np.float32) / 255.0 * alpha)[..., None]
    roi = roi * (1 - m) + patch[sl].astype(np.float32) * m
    frame[fy0:fy1, fx0:fx1] = np.clip(roi, 0, 255).astype(np.uint8)
