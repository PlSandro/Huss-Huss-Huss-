#!/usr/bin/env bash
# Downloads MediaPipe tasks-vision (JS + wasm) and the pose model into web/vendor/.
# Used by the GitHub Pages workflow and for local dev.
set -euo pipefail
cd "$(dirname "$0")"
VERSION="${TASKS_VISION_VERSION:-0.10.14}"
MODEL_URL="https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task"
mkdir -p vendor/tasks-vision/wasm
tmp="$(mktemp -d)"
( cd "$tmp" && npm pack "@mediapipe/tasks-vision@${VERSION}" --silent >/dev/null && tar xzf ./*.tgz )
cp "$tmp/package/vision_bundle.mjs" vendor/tasks-vision/
cp "$tmp"/package/wasm/* vendor/tasks-vision/wasm/
rm -rf "$tmp"
[ -f vendor/pose_landmarker_lite.task ] || curl -fsSL -o vendor/pose_landmarker_lite.task "$MODEL_URL"
echo "vendor ready: $(du -sh vendor | cut -f1)"
