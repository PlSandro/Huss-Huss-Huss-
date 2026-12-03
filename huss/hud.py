"""On-screen HUD: title tag, counters, hand boxes, wrist-speed meter, status."""

from __future__ import annotations

import cv2
import numpy as np

from .body import Body
from .gestures import Stats

FONT = cv2.FONT_HERSHEY_SIMPLEX
WHITE = (235, 235, 235)
DIM = (150, 150, 150)
PANEL = (20, 20, 20)
MINT = (150, 255, 120)
VIOLET = (255, 140, 200)
HAND_COLORS = {"Left": MINT, "Right": VIOLET}


def tag(frame: np.ndarray, text: str, x: int, y: int, scale: float = 0.5,
        color=WHITE, accent=None, pad: int = 8) -> tuple[int, int]:
    """Dark translucent label with optional left accent bar. Returns (w, h)."""
    (tw, th), base = cv2.getTextSize(text, FONT, scale, 1)
    w, h = tw + 2 * pad, th + base + 2 * pad
    H, W = frame.shape[:2]
    x0, y0, x1, y1 = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
    if x1 > x0 and y1 > y0:
        roi = frame[y0:y1, x0:x1]
        frame[y0:y1, x0:x1] = cv2.addWeighted(roi, 0.35, np.full_like(roi, PANEL), 0.65, 0)
        cv2.rectangle(frame, (x, y), (x + w, y + h), (70, 70, 70), 1)
        if accent:
            cv2.rectangle(frame, (x, y), (x + 2, y + h), accent, -1)
        cv2.putText(frame, text, (x + pad, y + pad + th), FONT, scale, color, 1, cv2.LINE_AA)
    return w, h


def corner_box(frame, box, color, label: str, k: int = 18, t: int = 2) -> None:
    x0, y0, x1, y1 = box
    for (cx, cy, dx, dy) in ((x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)):
        cv2.line(frame, (cx, cy), (cx + dx * k, cy), color, t, cv2.LINE_AA)
        cv2.line(frame, (cx, cy), (cx, cy + dy * k), color, t, cv2.LINE_AA)
    cv2.rectangle(frame, (x0, y0), (x1, y1), color, 1, cv2.LINE_AA)
    tag(frame, label, x0, y0 - 28, scale=0.45, pad=6)


def draw_meter(frame, speed: float, threshold: float, x: int, y: int,
               w: int = 240, h: int = 14, vmax: float | None = None) -> None:
    vmax = vmax or threshold * 2.5
    frac = max(0.0, min(1.0, speed / vmax))
    cv2.rectangle(frame, (x, y), (x + w, y + h), (40, 40, 40), -1)
    color = MINT if speed >= threshold else (110, 200, 90)
    cv2.rectangle(frame, (x, y), (x + int(w * frac), y + h), color, -1)
    cv2.rectangle(frame, (x, y), (x + w, y + h), (90, 90, 90), 1)
    mark = x + int(w * threshold / vmax)
    cv2.line(frame, (mark, y - 4), (mark, y + h + 4), WHITE, 2)


def draw_hud(frame: np.ndarray, body: Body | None, stats: Stats, threshold: float,
             fps: float, flash: str | None = None) -> None:
    H, W = frame.shape[:2]
    s = max(0.45, W / 1280 * 0.55)

    # hand boxes
    if body is not None:
        for hand, box in body.hand_boxes.items():
            if body.visible.get(hand, True):
                corner_box(frame, box, HAND_COLORS[hand], hand)

    # top-left title + counters
    _, h1 = tag(frame, "DAB TRACKING", 16, 16, s, accent=MINT)
    tag(frame, f"DABS {stats.dabs:02d}  /  HALF {stats.halves:02d}  /  "
               f"BEST {stats.best:.1f} SHOULDERS/S", 16, 16 + h1 + 10, s)

    # top-right fps
    txt = f"{fps:4.1f}"
    (tw, _), _ = cv2.getTextSize(txt, FONT, s, 1)
    tag(frame, txt, W - tw - 32, 16, s)

    # bottom-left speed meter + status
    yb = H - 60
    _, hm = tag(frame, "WRIST SPEED", 16, yb - 40, s * 0.85, color=DIM)
    draw_meter(frame, stats.max_speed, threshold, 20, yb + 2, w=int(240 * s / 0.55))
    status = "READY  /  Q TO EXIT" if body is not None else "NO BODY  /  STEP BACK"
    tag(frame, status, 20 + int(240 * s / 0.55) + 16, yb - 6, s * 0.85,
        color=WHITE if body is not None else (120, 120, 255))

    if flash:
        (tw, th), _ = cv2.getTextSize(flash, FONT, s * 3, 3)
        cv2.putText(frame, flash, ((W - tw) // 2, 90 + th), FONT, s * 3, (25, 25, 25), 10, cv2.LINE_AA)
        cv2.putText(frame, flash, ((W - tw) // 2, 90 + th), FONT, s * 3, (60, 215, 255), 3, cv2.LINE_AA)
