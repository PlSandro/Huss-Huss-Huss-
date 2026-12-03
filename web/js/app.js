// Main loop: camera/video -> pose -> gestures -> sound + HUSS pops + HUD.
import { FilesetResolver, PoseLandmarker } from "../vendor/tasks-vision/vision_bundle.mjs";
import { config, PATHS } from "./config.js";
import { bodyFromLandmarks } from "./body.js";
import { GestureDetector } from "./gestures.js";
import { PopSystem } from "./effects.js";
import { SoundBank } from "./audio.js";
import { drawHud } from "./hud.js";

const $ = (id) => document.getElementById(id);
const video = $("video"), canvas = $("stage"), ctx = canvas.getContext("2d");
const ui = {
  intro: $("intro"), status: $("status"), cam: $("btn-camera"), file: $("file-video"),
  threshold: $("threshold"), thresholdOut: $("threshold-out"), mute: $("btn-mute"),
  reset: $("btn-reset"), mirror: $("mirror"), sounds: $("file-sounds"), soundsOut: $("sounds-out"),
  log: $("log"), controls: $("controls"),
};

const gestures = new GestureDetector(config);
const pops = new PopSystem(config.popLife, config.maxPops);
const sounds = new SoundBank();
let landmarker = null, running = false, lastT = null, fps = 0, flashUntil = 0, lastVideoTime = -1;

function setStatus(text, isError = false) {
  ui.status.textContent = text;
  ui.status.classList.toggle("error", isError);
}

async function loadModel() {
  if (landmarker) return landmarker;
  setStatus("Chargement du modèle de pose…");
  const fileset = await FilesetResolver.forVisionTasks(PATHS.wasm);
  const make = (delegate) => PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: PATHS.model, delegate },
    runningMode: "VIDEO", numPoses: 1,
  });
  try { landmarker = await make("GPU"); } catch { landmarker = await make("CPU"); }
  return landmarker;
}

async function start(srcSetter) {
  sounds.unlock();
  ui.cam.disabled = true;
  try {
    await loadModel();
    await srcSetter();
    await video.play();
    ui.intro.hidden = true;
    ui.controls.hidden = false;
    setStatus("");
    if (!running) { running = true; requestAnimationFrame(loop); }
  } catch (err) {
    console.error(err);
    const msg = err && err.name === "NotAllowedError"
      ? "Accès à la caméra refusé. Autorise-le dans ton navigateur, puis réessaie."
      : err && err.name === "NotFoundError"
        ? "Aucune caméra trouvée. Essaie avec une vidéo."
        : `Impossible de démarrer : ${err && err.message ? err.message : err}`;
    setStatus(msg, true);
  } finally {
    ui.cam.disabled = false;
  }
}

ui.cam.addEventListener("click", () => start(async () => {
  setStatus("Demande d'accès à la caméra…");
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }, audio: false,
  });
  video.srcObject = stream; video.loop = false;
  config.mirror = true; ui.mirror.checked = true;
}));

ui.file.addEventListener("change", () => {
  const f = ui.file.files && ui.file.files[0];
  if (!f) return;
  start(async () => {
    if (video.srcObject) { video.srcObject.getTracks().forEach((t) => t.stop()); video.srcObject = null; }
    video.src = URL.createObjectURL(f); video.loop = true;
    config.mirror = false; ui.mirror.checked = false;
  });
});

ui.threshold.addEventListener("input", () => {
  config.swipeThreshold = Number(ui.threshold.value);
  ui.thresholdOut.textContent = config.swipeThreshold.toFixed(1);
});
ui.mirror.addEventListener("change", () => { config.mirror = ui.mirror.checked; gestures.resetMotion(); });
ui.mute.addEventListener("click", () => {
  sounds.muted = !sounds.muted;
  ui.mute.textContent = sounds.muted ? "Son coupé" : "Son activé";
  ui.mute.setAttribute("aria-pressed", String(sounds.muted));
});
ui.reset.addEventListener("click", () => { gestures.resetStats(); ui.log.replaceChildren(); });
ui.sounds.addEventListener("change", async () => {
  const n = await sounds.addFiles([...(ui.sounds.files || [])]);
  ui.soundsOut.textContent = n ? `${n} son${n > 1 ? "s" : ""} chargé${n > 1 ? "s" : ""}` : "Fichier illisible";
});
window.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === "r" || e.key === "R") ui.reset.click();
  if (e.key === "m" || e.key === "M") ui.mute.click();
});

function log(text, kind) {
  const li = document.createElement("li");
  li.textContent = text;
  li.className = kind;
  ui.log.prepend(li);
  while (ui.log.children.length > 40) ui.log.lastChild.remove();
}

function loop() {
  requestAnimationFrame(loop);
  if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;

  const W = video.videoWidth, H = video.videoHeight;
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W; canvas.height = H;
    canvas.parentElement.style.aspectRatio = `${W} / ${H}`;
  }
  const now = performance.now(), t = now / 1000;
  const dt = lastT === null ? 0 : Math.min(0.1, t - lastT);
  if (dt > 0) fps = fps ? 0.9 * fps + 0.1 / dt : 1 / dt;
  lastT = t;

  const res = landmarker.detectForVideo(video, now);
  const lms = res.landmarks && res.landmarks[0];
  const body = lms ? bodyFromLandmarks(lms, W, H, config.mirror) : null;

  for (const ev of gestures.update(body, t)) {
    if (ev.type === "swipe") {
      const power = ev.speed / config.swipeThreshold;
      pops.spawn(ev.pos[0], ev.pos[1], t, {
        direction: ev.direction === "right" ? 1 : -1, scale: Math.min(1.6, 0.8 + 0.25 * power), power,
      });
      sounds.play(Math.min(1, 0.5 + 0.2 * power));
      log(`HALF DAB! ${ev.direction} swipe  /  ${ev.speed.toFixed(1)} shoulders/s  /  ~${ev.mps.toFixed(1)} m/s`, "swipe");
    } else {
      pops.burst(ev.pos[0], ev.pos[1], t);
      sounds.play(1);
      flashUntil = t + 0.6;
      log(`FULL DAB! (${ev.side.toLowerCase()} arm out)`, "dab");
    }
  }
  pops.update(t, dt);

  ctx.save();
  if (config.mirror) { ctx.translate(W, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, 0, 0, W, H);
  ctx.restore();
  pops.draw(ctx, t, Math.min(W, H * 1.4) / 9);
  drawHud(ctx, W, H, {
    body, stats: gestures.stats, maxSpeed: gestures.maxSpeed,
    threshold: config.swipeThreshold, fps, flash: t < flashUntil ? "DAB!" : null,
  });
}

if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
  setStatus("Ce navigateur ne donne pas accès à la caméra ici (HTTPS requis). Tu peux charger une vidéo.", true);
}
