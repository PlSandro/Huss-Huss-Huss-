"""Tunable settings. Speeds are in *shoulder widths per second* so the
detection works the same whether you stand close to or far from the camera."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

POSE_MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
    "pose_landmarker_lite/float16/latest/pose_landmarker_lite.task"
)


@dataclass
class Config:
    # --- input -----------------------------------------------------------
    source: str = "0"               # webcam index or path to a video file
    width: int = 1280
    height: int = 720
    mirror: bool = True             # selfie view
    model_path: Path = ROOT / "models" / "pose_landmarker_lite.task"
    sounds_dir: Path = ROOT / "assets" / "sounds"

    # --- motion ----------------------------------------------------------
    speed_smoothing: float = 0.5    # EMA factor for wrist speed (0 = none)
    swipe_threshold: float = 4.0    # shoulders/s to count as a swipe ("half")
    swipe_cooldown: float = 0.35    # s between two swipes of the same hand
    min_horizontal_ratio: float = 0.6  # |vx| / |v| required for a swipe
    shoulder_width_m: float = 0.32  # real-world estimate, only for the m/s readout

    # --- dab -------------------------------------------------------------
    dab_extend: float = 1.3         # extended wrist distance from torso centre (shoulders)
    dab_face: float = 0.9           # tucked wrist max distance from nose (shoulders)
    dab_cooldown: float = 1.0

    # --- fx --------------------------------------------------------------
    pop_life: float = 1.1           # seconds a HUSS stays on screen
    max_pops: int = 40
    sound: bool = True
