// Tunable settings — same meaning as huss/config.py.
// Speeds are in shoulder widths per second.
export const config = {
  mirror: true,
  speedSmoothing: 0.5,
  swipeThreshold: 4.0,
  swipeCooldown: 0.35,
  minHorizontalRatio: 0.6,
  shoulderWidthM: 0.32,
  dabExtend: 1.3,
  dabFace: 0.9,
  dabCooldown: 1.0,
  popLife: 1.1,
  maxPops: 40,
};

// Shared leaderboard backend (server/app.py). Leave "" to auto-detect a backend
// on the same origin (./api); set the full URL once the server is hosted, e.g.
// "https://<user>.pythonanywhere.com/api". If unreachable, scores stay local.
export const API_URL = "";

export const PATHS = {
  wasm: "./vendor/tasks-vision/wasm",
  model: "./vendor/pose_landmarker_lite.task",
};
