// Canvas HUD — port of huss/hud.py.
const MONO = '"JetBrains Mono", ui-monospace, Menlo, monospace';
const MINT = "#78ff96", VIOLET = "#c88cff", WHITE = "#ebebeb", DIM = "#969696";
const HAND_COLORS = { Left: MINT, Right: VIOLET };

function tag(ctx, text, x, y, size, { color = WHITE, accent = null } = {}) {
  ctx.font = `500 ${size}px ${MONO}`;
  const pad = size * 0.6, w = ctx.measureText(text).width + 2 * pad, h = size + 2 * pad;
  ctx.fillStyle = "rgba(20,20,20,0.68)";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  if (accent) { ctx.fillStyle = accent; ctx.fillRect(x, y, 3, h); }
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(text, x + pad, y + h / 2 + 1);
  return [w, h];
}

function cornerBox(ctx, [x0, y0, x1, y1], color, label, s) {
  const k = 18 * s;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.55;
  ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 3 * s;
  ctx.beginPath();
  for (const [cx, cy, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
    ctx.moveTo(cx + dx * k, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * k);
  }
  ctx.stroke();
  tag(ctx, label, x0, y0 - 26 * s, 12 * s);
}

function meter(ctx, speed, threshold, x, y, w, h) {
  const vmax = threshold * 2.5, frac = Math.max(0, Math.min(1, speed / vmax));
  ctx.fillStyle = "rgba(40,40,40,0.85)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = speed >= threshold ? MINT : "#5ac86e";
  ctx.fillRect(x, y, w * frac, h);
  ctx.strokeStyle = "rgba(255,255,255,0.3)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  const m = x + (w * threshold) / vmax;
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(m, y - 4); ctx.lineTo(m, y + h + 4); ctx.stroke();
}

export function drawHud(ctx, W, H, { body, stats, maxSpeed, threshold, fps, flash }) {
  const s = Math.max(0.7, Math.min(W, H * 1.6) / 1100);
  if (body) {
    for (const hand of ["Left", "Right"]) {
      if (body.visible[hand]) cornerBox(ctx, body.handBoxes[hand], HAND_COLORS[hand], hand, s);
    }
  }
  const [, h1] = tag(ctx, "DAB TRACKING", 16 * s, 16 * s, 13 * s, { accent: MINT });
  tag(ctx, `DABS ${String(stats.dabs).padStart(2, "0")}  /  HALF ${String(stats.halves).padStart(2, "0")}  /  BEST ${stats.best.toFixed(1)} SHOULDERS/S`,
      16 * s, 16 * s + h1 + 8 * s, 13 * s);

  ctx.font = `500 ${13 * s}px ${MONO}`;
  const fpsTxt = fps.toFixed(1);
  tag(ctx, fpsTxt, W - ctx.measureText(fpsTxt).width - 34 * s, 16 * s, 13 * s, { color: DIM });

  const yb = H - 46 * s, mw = 220 * s;
  tag(ctx, "WRIST SPEED", 16 * s, yb - 34 * s, 11 * s, { color: DIM });
  meter(ctx, maxSpeed, threshold, 18 * s, yb, mw, 12 * s);
  tag(ctx, body ? "READY" : "NO BODY  /  STEP BACK", 18 * s + mw + 14 * s, yb - 9 * s, 12 * s,
      { color: body ? WHITE : "#ff7878" });

  if (flash) {
    ctx.save();
    ctx.font = `${Math.round(64 * s)}px "Bungee", "Arial Black", Impact, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineWidth = 10 * s;
    ctx.strokeStyle = "#141414";
    ctx.strokeText(flash, W / 2, 70 * s);
    ctx.fillStyle = "#ffd73c";
    ctx.fillText(flash, W / 2, 70 * s);
    ctx.restore();
  }
}

// Challenge overlay: big countdown, then timer + live HUSS/s at top centre.
export function drawChallenge(ctx, W, H, game, t) {
  if (!game.active && !(game.goUntil && t < game.goUntil)) return;
  const s = Math.max(0.7, Math.min(W, H * 1.6) / 1100);
  const DISPLAY = '"Bungee", "Arial Black", Impact, sans-serif';
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";

  const big = (text, size, color, y) => {
    ctx.font = `${Math.round(size)}px ${DISPLAY}`;
    ctx.lineWidth = size * 0.12;
    ctx.strokeStyle = "#141414";
    ctx.shadowColor = color;
    ctx.shadowBlur = size * 0.3;
    ctx.strokeText(text, W / 2, y);
    ctx.shadowBlur = 0;
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, y);
  };

  if (game.phase === "countdown") {
    const left = game.countdownLeft(t), n = Math.ceil(left), frac = left - Math.floor(left);
    ctx.fillStyle = "rgba(10,9,14,0.35)";
    ctx.fillRect(0, 0, W, H);
    big(String(n), 220 * s * (0.8 + 0.4 * frac), "#ffffff", H / 2);
    ctx.font = `500 ${16 * s}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = "#ebebeb";
    ctx.fillText(`${game.duration} s  ·  prépare tes bras`, W / 2, H / 2 + 150 * s);
  } else if (game.phase === "playing") {
    const left = game.timeLeft(t);
    big(left.toFixed(1), 64 * s, left <= 3 ? "#ff5a5a" : "#ffffff", 52 * s);
    const barW = 260 * s, x = W / 2 - barW / 2, y = 92 * s;
    ctx.fillStyle = "rgba(40,40,40,0.85)";
    ctx.fillRect(x, y, barW, 6 * s);
    ctx.fillStyle = left <= 3 ? "#ff5a5a" : "#78ff96";
    ctx.fillRect(x, y, barW * (left / game.duration), 6 * s);
    ctx.font = `700 ${18 * s}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.lineWidth = 5 * s;
    ctx.strokeStyle = "#141414";
    const line = `${game.huss} HUSS  ·  ${game.liveRate(t).toFixed(2)}/s`;
    ctx.strokeText(line, W / 2, y + 26 * s);
    ctx.fillStyle = "#78ff96";
    ctx.fillText(line, W / 2, y + 26 * s);
  }
  if (game.goUntil && t < game.goUntil) big("GO!", 150 * s, "#78ff96", H / 2);
  ctx.restore();
}
