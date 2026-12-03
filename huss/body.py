"""Pose estimation: turns a camera frame into a small `Body` snapshot
(pixel coordinates of the joints we care about)."""

from __future__ import annotations

import urllib.request
from dataclasses import dataclass
from pathlib import Path

import numpy as np

Point = tuple[float, float]

# MediaPipe Pose landmark indices
NOSE = 0
L_SHOULDER, R_SHOULDER = 11, 12
L_ELBOW, R_ELBOW = 13, 14
L_WRIST, R_WRIST = 15, 16
L_HAND = (15, 17, 19, 21)  # wrist, pinky, index, thumb
R_HAND = (16, 18, 20, 22)


@dataclass
class Body:
    nose: Point
    shoulders: dict[str, Point]  # "Left" / "Right" as seen on screen
    elbows: dict[str, Point]
    wrists: dict[str, Point]
    hand_boxes: dict[str, tuple[int, int, int, int]]  # x0, y0, x1, y1
    visible: dict[str, bool]     # per hand

    @property
    def shoulder_width(self) -> float:
        (x0, y0), (x1, y1) = self.shoulders["Left"], self.shoulders["Right"]
        return max(float(np.hypot(x1 - x0, y1 - y0)), 1.0)

    @property
    def torso_center(self) -> Point:
        (x0, y0), (x1, y1) = self.shoulders["Left"], self.shoulders["Right"]
        return ((x0 + x1) / 2, (y0 + y1) / 2)


def ensure_model(path: Path, url: str) -> Path:
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print(f"Downloading pose model -> {path}")
        urllib.request.urlretrieve(url, path)
    return path


def _box(points: list[Point], pad: float) -> tuple[int, int, int, int]:
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    half = max(max(xs) - min(xs), max(ys) - min(ys)) / 2 + pad
    return int(cx - half), int(cy - half), int(cx + half), int(cy + half)


def body_from_landmarks(lms, w: int, h: int, min_visibility: float = 0.4) -> Body:
    """Build a Body from a list of normalized landmarks (x, y, visibility).

    The frame is assumed to be already mirrored, so the person's left arm is
    on the screen's right: we label by *screen side*, like the reel does.
    """
    px = lambda i: (lms[i].x * w, lms[i].y * h)  # noqa: E731
    vis = lambda i: (getattr(lms[i], "visibility", 1.0) or 0.0) >= min_visibility  # noqa: E731

    # Pick screen-left / screen-right by actual x position (robust to mirroring).
    a, b = (L_SHOULDER, L_ELBOW, L_WRIST, L_HAND), (R_SHOULDER, R_ELBOW, R_WRIST, R_HAND)
    left, right = (a, b) if lms[L_SHOULDER].x <= lms[R_SHOULDER].x else (b, a)

    sw = float(np.hypot(*(np.subtract(px(left[0]), px(right[0]))))) or 1.0
    out = {"shoulders": {}, "elbows": {}, "wrists": {}, "hand_boxes": {}, "visible": {}}
    for name, (s, e, wr, hand) in (("Left", left), ("Right", right)):
        out["shoulders"][name] = px(s)
        out["elbows"][name] = px(e)
        out["wrists"][name] = px(wr)
        out["hand_boxes"][name] = _box([px(i) for i in hand], pad=0.25 * sw)
        out["visible"][name] = vis(wr)
    return Body(nose=px(NOSE), **out)


class PoseTracker:
    """Thin wrapper around MediaPipe's PoseLandmarker (Tasks API, video mode)."""

    def __init__(self, model_path: Path, model_url: str):
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision

        self._mp = mp
        opts = vision.PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(ensure_model(model_path, model_url))),
            running_mode=vision.RunningMode.VIDEO,
            num_poses=1,
        )
        self._landmarker = vision.PoseLandmarker.create_from_options(opts)
        self._last_ts = -1

    def process(self, frame_bgr: np.ndarray, t: float) -> Body | None:
        import cv2

        h, w = frame_bgr.shape[:2]
        rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        image = self._mp.Image(image_format=self._mp.ImageFormat.SRGB, data=rgb)
        ts = max(int(t * 1000), self._last_ts + 1)  # must be strictly increasing
        self._last_ts = ts
        result = self._landmarker.detect_for_video(image, ts)
        if not result.pose_landmarks:
            return None
        return body_from_landmarks(result.pose_landmarks[0], w, h)

    def close(self) -> None:
        self._landmarker.close()
