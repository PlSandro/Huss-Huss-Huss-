// Main loop: camera/video -> pose -> gestures -> sound + HUSS pops + HUD.
import { FilesetResolver, PoseLandmarker } from "../vendor/tasks-vision/vision_bundle.mjs";
import { API_URL, config, PATHS } from "./config.js";
import { bodyFromLandmarks } from "./body.js";
import { GestureDetector } from "./gestures.js";
import { PopSystem } from "./effects.js";
import { SoundBank } from "./audio.js";
import { drawChallenge, drawHud } from "./hud.js";
import { Challenge } from "./game.js";
import { Leaderboard, RemoteBoard, qualifies } from "./leaderboard.js";

const $ = (id) => document.getElementById(id);
const video = $("video"), canvas = $("stage"), ctx = canvas.getContext("2d");
const ui = {
  intro: $("intro"), status: $("status"), cam: $("btn-camera"), file: $("file-video"),
  threshold: $("threshold"), thresholdOut: $("threshold-out"), mute: $("btn-mute"),
  reset: $("btn-reset"), mirror: $("mirror"), sounds: $("file-sounds"), soundsOut: $("sounds-out"),
  log: $("log"), controls: $("controls"),
  challengeBtn: $("btn-challenge"), challengeHint: $("challenge-hint"),
  result: $("result"), resultScore: $("result-score"), resultDetail: $("result-detail"),
  resultForm: $("result-form"), playerName: $("player-name"), resultRank: $("result-rank"),
  again: $("btn-again"), closeResult: $("btn-close-result"),
  board: $("board"), clearBoard: $("btn-clear-board"), clearConfirm: $("clear-confirm"),
  clearYes: $("btn-clear-yes"), clearNo: $("btn-clear-no"),
  boardTitle: $("board-title"), boardHint: $("board-hint"), saveBtn: $("btn-save"),
};
const durationInputs = [...document.querySelectorAll('input[name="duration"]')];

const gestures = new GestureDetector(config);
const pops = new PopSystem(config.popLife, config.maxPops);
const sounds = new SoundBank();
const game = new Challenge();
const board = new Leaderboard();
let remote = null, freshKey = null, lastBeep = null;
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
    ui.challengeBtn.disabled = false;
    ui.challengeHint.hidden = true;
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
  if ((e.key === "r" || e.key === "R") && !game.active) ui.reset.click();
  if (e.key === " " && !ui.challengeBtn.disabled && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault(); ui.challengeBtn.click();
  }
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

  const phaseEvent = game.tick(t);
  if (phaseEvent === "go") { game.goUntil = t + 0.6; sounds.beep(990, 0.25, 0.3); }
  if (phaseEvent === "end") endChallenge();
  if (game.phase === "countdown") {
    const n = Math.ceil(game.countdownLeft(t));
    if (n !== lastBeep) { lastBeep = n; sounds.beep(660, 0.12); }
  }

  for (const ev of gestures.update(body, t)) {
    game.record(ev, t);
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
    threshold: config.swipeThreshold, fps, flash: t < flashUntil && !game.active ? "DAB!" : null,
  });
  drawChallenge(ctx, W, H, game, t);
}

// --- challenge + leaderboard ------------------------------------------------
function selectedDuration() {
  const el = durationInputs.find((i) => i.checked);
  return el ? Number(el.value) : 20;
}

function setChallengeUi() {
  const active = game.active;
  ui.challengeBtn.textContent = active ? "Annuler le défi" : "Lancer le défi";
  ui.challengeBtn.classList.toggle("danger", active);
  durationInputs.forEach((i) => { i.disabled = active; });
}

function startChallenge() {
  sounds.unlock();
  ui.result.hidden = true;
  gestures.resetStats();
  lastBeep = null;
  game.start(performance.now() / 1000, selectedDuration());
  setChallengeUi();
}

ui.challengeBtn.addEventListener("click", () => {
  if (game.active) { game.cancel(); setChallengeUi(); } else startChallenge();
});
ui.again.addEventListener("click", startChallenge);
ui.closeResult.addEventListener("click", () => { ui.result.hidden = true; game.reset(); });

function endChallenge() {
  sounds.beep(440, 0.4, 0.3);
  setChallengeUi();
  ui.resultScore.textContent = game.score.toFixed(2);
  ui.resultDetail.textContent =
    `${game.huss} HUSS en ${game.duration} s  ·  ${game.swipes} swipes, ${game.dabs} dabs  ·  pic ${game.best1s} HUSS en 1 s`;
  const canSave = remote ? game.score > 0 : qualifies(board.entries, game.score);
  ui.resultForm.hidden = !canSave;
  ui.resultRank.hidden = canSave;
  ui.resultRank.textContent = game.score > 0 ? "Pas assez pour le top 10. Rejoue !" : "Aucun HUSS. Balaie plus vite !";
  ui.playerName.value = board.lastName;
  ui.result.hidden = false;
  if (canSave) ui.playerName.focus({ preventScroll: true });
}

ui.resultForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (game.phase !== "done") return;
  game.phase = "saving";
  ui.saveBtn.disabled = true;
  board.lastName = ui.playerName.value.trim();
  const result = { name: ui.playerName.value, score: game.score, huss: game.huss, duration: game.duration, dabs: game.dabs };
  let msg;
  if (remote) {
    try {
      const { rank, entry, total } = await remote.add(result);
      freshKey = `${entry.date}|${entry.name}`;
      msg = rank === 1 ? "1er au classement mondial !" : `${rank}e sur ${total} au classement mondial`;
    } catch (err) {
      const { rank, entry } = board.add(result);
      freshKey = String(entry.date);
      msg = `Serveur injoignable (${err.message}). Score gardé sur cet appareil${rank ? ` : ${rank}e` : ""}.`;
    }
  } else {
    const { rank, entry } = board.add(result);
    freshKey = String(entry.date);
    msg = rank ? `${rank}${rank === 1 ? "er" : "e"} au classement !` : "Enregistré.";
  }
  game.phase = "saved";
  ui.saveBtn.disabled = false;
  ui.resultForm.hidden = true;
  ui.resultRank.hidden = false;
  ui.resultRank.textContent = msg;
  renderBoard();
});

function renderBoard() {
  const entries = remote ? remote.entries : board.entries;
  const rows = entries.map((e) => {
    const li = document.createElement("li");
    if ((remote ? `${e.date}|${e.name}` : String(e.date)) === freshKey) li.className = "fresh";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = e.name;
    const score = document.createElement("span");
    score.className = "score";
    score.append(e.score.toFixed(2), " ");
    const unit = document.createElement("small");
    unit.textContent = "/s";
    score.append(unit);
    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = `${e.huss} HUSS · ${e.duration} s`;
    li.append(name, score, meta);
    return li;
  });
  ui.board.replaceChildren(...rows);
  ui.clearBoard.hidden = !!remote || board.entries.length === 0;
  ui.boardTitle.textContent = remote ? "Classement mondial" : "Classement";
  ui.boardHint.textContent = remote
    ? `Partagé entre tous les joueurs · ${remote.total} score${remote.total > 1 ? "s" : ""}`
    : "Enregistré dans ce navigateur, sur cet appareil.";
}

async function connectRemote() {
  remote = await RemoteBoard.connect([API_URL, new URL("./api", location.href).href]);
  renderBoard();
}

setInterval(async () => {
  if (!remote || document.hidden || game.active) return;
  try { await remote.refresh(); renderBoard(); } catch { /* keep last list */ }
}, 20000);

ui.clearBoard.addEventListener("click", () => { ui.clearConfirm.hidden = false; });
ui.clearNo.addEventListener("click", () => { ui.clearConfirm.hidden = true; });
ui.clearYes.addEventListener("click", () => {
  board.clear(); ui.clearConfirm.hidden = true; renderBoard();
});
renderBoard();
connectRemote();

if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
  setStatus("Ce navigateur ne donne pas accès à la caméra ici (HTTPS requis). Tu peux charger une vidéo.", true);
}
