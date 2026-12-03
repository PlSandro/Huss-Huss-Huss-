// WebAudio: synthetic "huss" by default, or the user's own sound files.
export class SoundBank {
  constructor() {
    this.ctx = null; this.buffers = []; this.custom = []; this.muted = false;
  }

  // Must be called from a user gesture (browser autoplay rules).
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.buffers = [0, 1, 2].map((s) => synthHuss(this.ctx, s));
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
  }

  async addFiles(files) {
    this.unlock();
    const loaded = [];
    for (const f of files) {
      try { loaded.push(await this.ctx.decodeAudioData(await f.arrayBuffer())); }
      catch { /* skip undecodable file */ }
    }
    if (loaded.length) this.custom = loaded;
    return loaded.length;
  }

  // Short sine beep for the challenge countdown.
  beep(freq = 660, duration = 0.12, volume = 0.25) {
    if (this.muted || !this.ctx) return;
    const t0 = this.ctx.currentTime, osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    osc.frequency.value = freq;
    g.gain.setValueAtTime(volume, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration);
  }

  play(volume = 1) {
    if (this.muted || !this.ctx) return;
    const pool = this.custom.length ? this.custom : this.buffers;
    if (!pool.length) return;
    const src = this.ctx.createBufferSource();
    src.buffer = pool[Math.floor(Math.random() * pool.length)];
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    const g = this.ctx.createGain();
    g.gain.value = Math.max(0, Math.min(1, volume));
    src.connect(g).connect(this.ctx.destination);
    src.start();
  }
}

// Breathy noise burst: darker "hu" attack then a bright "ss" tail.
function synthHuss(ctx, seed, duration = 0.32) {
  const sr = ctx.sampleRate, n = Math.floor(duration * sr);
  const buf = ctx.createBuffer(1, n, sr), out = buf.getChannelData(0);
  let s = seed * 9301 + 49297, prev = 0, avg = 0, peak = 0;
  const rand = () => { s = (s * 9301 + 49297) % 233280; return (s / 233280) * 2 - 1; };
  for (let i = 0; i < n; i++) {
    const t = i / sr, x = rand();
    const hiss = x - prev; prev = x;
    avg += (x - avg) * 0.15;
    const mix = t < duration * 0.35 ? 0.6 * avg * 3 + 0.4 * hiss : hiss;
    out[i] = mix * Math.min(1, t / 0.015) * Math.exp(-t * 7);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < n; i++) out[i] = (out[i] / (peak || 1)) * 0.8;
  return buf;
}
