// Challenge mode: countdown -> timed round -> score = HUSS per second.
// Pure state machine (no DOM) driven by tick(t).
export const DAB_VALUE = 3;      // a full dab counts as 3 HUSS
export const COUNTDOWN = 3;      // seconds

export class Challenge {
  constructor() { this.reset(); }

  reset() {
    this.phase = "idle";           // idle | countdown | playing | done
    this.duration = 20;
    this.startAt = 0;
    this.huss = 0;
    this.swipes = 0;
    this.dabs = 0;
    this.best1s = 0;              // best HUSS count within any 1 s window
    this.goUntil = 0;
    this._recent = [];
  }

  start(t, duration) {
    this.reset();
    this.duration = duration;
    this.phase = "countdown";
    this.startAt = t + COUNTDOWN;
  }

  cancel() { this.reset(); }

  get active() { return this.phase === "countdown" || this.phase === "playing"; }

  // Returns "go" when the round starts, "end" when it finishes, else null.
  tick(t) {
    if (this.phase === "countdown" && t >= this.startAt) { this.phase = "playing"; return "go"; }
    if (this.phase === "playing" && t >= this.startAt + this.duration) { this.phase = "done"; return "end"; }
    return null;
  }

  record(ev, t) {
    if (this.phase !== "playing") return 0;
    const value = ev.type === "dab" ? DAB_VALUE : 1;
    if (ev.type === "dab") this.dabs += 1; else this.swipes += 1;
    this.huss += value;
    this._recent.push({ t, value });
    this._recent = this._recent.filter((r) => t - r.t < 1);
    this.best1s = Math.max(this.best1s, this._recent.reduce((s, r) => s + r.value, 0));
    return value;
  }

  countdownLeft(t) { return Math.max(0, this.startAt - t); }
  timeLeft(t) { return Math.max(0, this.startAt + this.duration - t); }
  elapsed(t) { return Math.min(this.duration, Math.max(0, t - this.startAt)); }

  // Live rate during play (over elapsed time, min 1 s so it doesn't spike at start).
  liveRate(t) { return this.huss / Math.max(1, this.elapsed(t)); }

  get score() { return Math.round((this.huss / this.duration) * 100) / 100; }
}
