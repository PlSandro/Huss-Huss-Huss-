// Pure motion logic — port of huss/gestures.py. No DOM, no MediaPipe.
import { shoulderWidth, torsoCenter } from "./body.js";

const HANDS = ["Left", "Right"];

export class GestureDetector {
  constructor(cfg) {
    this.cfg = cfg;
    this.stats = { dabs: 0, halves: 0, best: 0, speed: { Left: 0, Right: 0 } };
    this.prev = {};
    this.vel = { Left: [0, 0], Right: [0, 0] };
    this.lastSwipe = { Left: -1e9, Right: -1e9 };
    this.lastDab = -1e9;
  }

  get maxSpeed() { return Math.max(this.stats.speed.Left, this.stats.speed.Right); }

  resetStats() { Object.assign(this.stats, { dabs: 0, halves: 0, best: 0 }); }

  resetMotion() {
    this.prev = {};
    for (const h of HANDS) { this.vel[h] = [0, 0]; this.stats.speed[h] = 0; }
  }

  update(body, t) {
    if (!body) { this.resetMotion(); return []; }
    const sw = shoulderWidth(body), events = [];
    for (const h of HANDS) { const ev = this.updateHand(body, h, sw, t); if (ev) events.push(ev); }
    const dab = this.detectDab(body, sw, t);
    if (dab) events.push(dab);
    return events;
  }

  updateHand(body, hand, sw, t) {
    const c = this.cfg;
    if (body.visible[hand] === false) { delete this.prev[hand]; this.stats.speed[hand] = 0; return null; }
    const pos = body.wrists[hand], prev = this.prev[hand];
    this.prev[hand] = { pos, t };
    if (!prev) return null;
    const dt = t - prev.t;
    if (dt <= 1e-4 || dt > 0.25) return null;

    let vx = (pos[0] - prev.pos[0]) / dt / sw, vy = (pos[1] - prev.pos[1]) / dt / sw;
    const a = c.speedSmoothing, [ox, oy] = this.vel[hand];
    vx = a * ox + (1 - a) * vx; vy = a * oy + (1 - a) * vy;
    this.vel[hand] = [vx, vy];
    const speed = Math.hypot(vx, vy);
    this.stats.speed[hand] = speed;

    if (speed >= c.swipeThreshold && Math.abs(vx) >= c.minHorizontalRatio * speed
        && t - this.lastSwipe[hand] >= c.swipeCooldown) {
      this.lastSwipe[hand] = t;
      this.stats.halves += 1;
      this.stats.best = Math.max(this.stats.best, speed);
      return { type: "swipe", hand, direction: vx > 0 ? "right" : "left", speed, mps: speed * c.shoulderWidthM, pos };
    }
    return null;
  }

  detectDab(body, sw, t) {
    const c = this.cfg;
    if (t - this.lastDab < c.dabCooldown || !body.visible.Left || !body.visible.Right) return null;
    const [cx, cy] = torsoCenter(body), [nx, ny] = body.nose;
    for (const [ext, tuck] of [["Left", "Right"], ["Right", "Left"]]) {
      const [ex, ey] = body.wrists[ext], [tx, ty] = body.wrists[tuck];
      const extended = Math.hypot(ex - cx, ey - cy) / sw >= c.dabExtend
        && ey <= cy + 0.2 * sw
        && (ex - cx) * (ext === "Right" ? 1 : -1) > 0;
      const tucked = Math.hypot(tx - nx, ty - ny) / sw <= c.dabFace;
      if (extended && tucked) {
        this.lastDab = t;
        this.stats.dabs += 1;
        return { type: "dab", side: ext, pos: [ex, ey] };
      }
    }
    return null;
  }
}
