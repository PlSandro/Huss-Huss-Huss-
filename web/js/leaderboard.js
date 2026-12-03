// Leaderboard kept in this browser (localStorage). Every access is guarded:
// private windows or blocked storage just fall back to an in-memory list.
const KEY = "huss.leaderboard.v1";
const NAME_KEY = "huss.player";
export const MAX_ENTRIES = 10;

export function sortEntries(entries) {
  return [...entries].sort((a, b) => b.score - a.score || b.huss - a.huss || a.date - b.date);
}

export function insertEntry(entries, entry, max = MAX_ENTRIES) {
  const all = sortEntries([...entries, entry]);
  const rank = all.indexOf(entry);
  return { entries: all.slice(0, max), rank: rank < max ? rank + 1 : null };
}

export function qualifies(entries, score, max = MAX_ENTRIES) {
  return score > 0 && (entries.length < max || score > sortEntries(entries)[max - 1].score);
}

export class Leaderboard {
  constructor() {
    this.memory = [];
    this.persistent = true;
    this.entries = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? sortEntries(list.filter(valid)) : [];
    } catch { this.persistent = false; return this.memory; }
  }

  _save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.entries)); }
    catch { this.persistent = false; }
  }

  add({ name, score, huss, duration, dabs }) {
    const entry = { name: cleanName(name), score, huss, duration, dabs, date: Date.now() };
    const res = insertEntry(this.entries, entry);
    this.entries = res.entries;
    this._save();
    return { ...res, entry };
  }

  clear() { this.entries = []; this._save(); }

  get lastName() { try { return localStorage.getItem(NAME_KEY) || ""; } catch { return ""; } }
  set lastName(v) { try { localStorage.setItem(NAME_KEY, v); } catch { /* ignore */ } }
}

export function cleanName(name) {
  const s = String(name || "").replace(/\s+/g, " ").trim().slice(0, 16);
  return s || "Anonyme";
}

function valid(e) {
  return e && typeof e.name === "string" && Number.isFinite(e.score) && Number.isFinite(e.huss)
    && Number.isFinite(e.duration) && Number.isFinite(e.date);
}

// Shared leaderboard: scores are appended to a text file by server/app.py.
export class RemoteBoard {
  constructor(base) { this.base = base.replace(/\/$/, ""); this.entries = []; this.total = 0; }

  static async connect(candidates) {
    for (const base of candidates.filter(Boolean)) {
      const rb = new RemoteBoard(base);
      try { await rb.refresh(); return rb; } catch { /* try next */ }
    }
    return null;
  }

  async refresh() {
    const res = await fetchJson(`${this.base}/scores?limit=${MAX_ENTRIES}`);
    if (!Array.isArray(res.scores)) throw new Error("bad response");
    this.entries = res.scores;
    this.total = res.total || res.scores.length;
    return this.entries;
  }

  async add({ name, huss, duration, dabs }) {
    const res = await fetchJson(`${this.base}/scores`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: cleanName(name), huss, duration, dabs }),
    });
    this.entries = res.scores;
    this.total = res.total;
    return res;  // {rank, entry, scores, total}
  }
}

async function fetchJson(url, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    return data;
  } finally { clearTimeout(timer); }
}
