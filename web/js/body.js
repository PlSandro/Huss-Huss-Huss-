// MediaPipe pose landmarks -> Body (pixel coords, labelled by screen side).
const NOSE = 0, L_SH = 11, R_SH = 12, L_EL = 13, R_EL = 14, L_WR = 15, R_WR = 16;
const L_HAND = [15, 17, 19, 21], R_HAND = [16, 18, 20, 22];

export function bodyFromLandmarks(lms, w, h, mirror, minVis = 0.4) {
  const px = (i) => [(mirror ? 1 - lms[i].x : lms[i].x) * w, lms[i].y * h];
  const vis = (i) => (lms[i].visibility ?? 1) >= minVis;
  const a = [L_SH, L_EL, L_WR, L_HAND], b = [R_SH, R_EL, R_WR, R_HAND];
  const [left, right] = px(L_SH)[0] <= px(R_SH)[0] ? [a, b] : [b, a];
  const sw = Math.hypot(px(left[0])[0] - px(right[0])[0], px(left[0])[1] - px(right[0])[1]) || 1;

  const body = { nose: px(NOSE), shoulders: {}, elbows: {}, wrists: {}, handBoxes: {}, visible: {} };
  for (const [name, [s, e, wr, hand]] of [["Left", left], ["Right", right]]) {
    body.shoulders[name] = px(s);
    body.elbows[name] = px(e);
    body.wrists[name] = px(wr);
    body.handBoxes[name] = box(hand.map(px), 0.25 * sw);
    body.visible[name] = vis(wr);
  }
  return body;
}

export function shoulderWidth(b) {
  const [x0, y0] = b.shoulders.Left, [x1, y1] = b.shoulders.Right;
  return Math.max(Math.hypot(x1 - x0, y1 - y0), 1);
}

export function torsoCenter(b) {
  const [x0, y0] = b.shoulders.Left, [x1, y1] = b.shoulders.Right;
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

function box(points, pad) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const half = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + pad;
  return [cx - half, cy - half, cx + half, cy + half];
}
