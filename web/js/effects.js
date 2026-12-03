// HUSS pop-up particles — port of huss/effects.py, drawn with Canvas 2D.
export const PALETTE = ["#78ff96", "#ff6ec8", "#5ac8ff", "#be78ff", "#ffd73c", "#ff5a5a"];
const FONT_STACK = '"Bungee", "Arial Black", Impact, sans-serif';

export class PopSystem {
  constructor(life = 1.1, maxPops = 40) {
    this.life = life; this.maxPops = maxPops; this.pops = [];
  }

  spawn(x, y, t, { direction = 0, text = "HUSS", scale = 1, power = 1 } = {}) {
    const r = (a, b) => a + Math.random() * (b - a);
    this.pops.push({
      text, x: x + r(-20, 20), y: y + r(-20, 20),
      vx: direction * r(80, 180) * power + r(-40, 40), vy: -r(40, 120),
      angle: r(-25, 25), spin: r(-30, 30),
      color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
      scale: scale * r(0.9, 1.25), born: t, life: this.life,
    });
    if (this.pops.length > this.maxPops) this.pops.splice(0, this.pops.length - this.maxPops);
  }

  burst(x, y, t, n = 5) {
    for (let i = 0; i < n; i++) this.spawn(x, y, t, { direction: i % 2 ? -1 : 1, scale: 1.3, power: 1.6 });
  }

  update(t, dt) {
    const k = Math.pow(0.92, dt * 30);  // frame-rate independent damping
    this.pops = this.pops.filter((p) => (t - p.born) / p.life < 1);
    for (const p of this.pops) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= k; p.vy = p.vy * k + 30 * dt;
      p.angle += p.spin * dt;
    }
  }

  draw(ctx, t, unit) {
    for (const p of this.pops) {
      const age = (t - p.born) / p.life;
      const alpha = age < 0.6 ? 1 : Math.max(0, 1 - (age - 0.6) / 0.4);
      const punch = 1 + 0.35 * Math.max(0, 1 - age / 0.15);
      const s = p.scale * Math.max(0.2, Math.min(1, age / 0.08)) * punch;
      drawHuss(ctx, p.text, p.x, p.y, s * unit, p.color, p.angle, alpha);
    }
  }
}

export function drawHuss(ctx, text, x, y, size, color, angleDeg, alpha) {
  if (alpha <= 0.01 || size < 2) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate((-angleDeg * Math.PI) / 180);
  ctx.font = `${Math.round(size)}px ${FONT_STACK}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.shadowColor = color;
  ctx.shadowBlur = size * 0.45;
  ctx.lineWidth = size * 0.16;
  ctx.strokeStyle = "#141414";
  ctx.strokeText(text, 0, 0);
  ctx.shadowBlur = 0;
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}
