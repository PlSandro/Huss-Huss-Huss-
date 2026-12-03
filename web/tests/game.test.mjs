import { test } from "node:test";
import assert from "node:assert/strict";
import { Challenge, COUNTDOWN, DAB_VALUE } from "../js/game.js";
import { insertEntry, qualifies, cleanName, sortEntries } from "../js/leaderboard.js";
import { GestureDetector } from "../js/gestures.js";
import { config } from "../js/config.js";

const swipe = { type: "swipe" }, dab = { type: "dab" };

test("challenge phases and score = HUSS / duration", () => {
  const g = new Challenge();
  g.start(0, 10);
  assert.equal(g.phase, "countdown");
  assert.equal(g.record(swipe, 1), 0, "HUSS during countdown don't count");
  assert.equal(g.tick(COUNTDOWN - 0.01), null);
  assert.equal(g.tick(COUNTDOWN), "go");
  for (let i = 0; i < 20; i++) g.record(swipe, COUNTDOWN + 1 + i * 0.4);
  g.record(dab, COUNTDOWN + 9);
  assert.equal(g.huss, 20 + DAB_VALUE);
  assert.equal(g.tick(COUNTDOWN + 10), "end");
  assert.equal(g.phase, "done");
  assert.equal(g.record(swipe, COUNTDOWN + 11), 0, "nothing counts after the end");
  assert.equal(g.score, 2.3);
});

test("best 1 s window and live rate", () => {
  const g = new Challenge();
  g.start(0, 20); g.tick(COUNTDOWN);
  const t0 = COUNTDOWN;
  [0.1, 0.3, 0.5].forEach((d) => g.record(swipe, t0 + d));
  assert.equal(g.liveRate(t0 + 0.5), 3 / 1, "rate uses at least 1 s");
  [0.7, 2.0].forEach((d) => g.record(swipe, t0 + d));
  assert.equal(g.best1s, 4);
  assert.equal(g.liveRate(t0 + 2.5), 5 / 2.5);
});

test("cancel returns to idle", () => {
  const g = new Challenge();
  g.start(0, 10); g.cancel();
  assert.equal(g.phase, "idle");
  assert.equal(g.active, false);
});

test("leaderboard keeps top 10 sorted and reports rank", () => {
  let entries = [];
  for (let i = 0; i < 10; i++) entries = insertEntry(entries, { name: `p${i}`, score: i, huss: i, date: i }).entries;
  assert.equal(entries[0].score, 9);
  assert.equal(qualifies(entries, 0.5), true);
  assert.equal(qualifies(entries, 0), false);
  const res = insertEntry(entries, { name: "new", score: 5.5, huss: 50, date: 99 });
  assert.equal(res.rank, 5);
  assert.equal(res.entries.length, 10);
  assert.equal(insertEntry(res.entries, { name: "low", score: 0.1, huss: 1, date: 100 }).rank, null);
});

test("ties broken by HUSS count then earliest date", () => {
  const s = sortEntries([
    { name: "a", score: 2, huss: 20, date: 2 }, { name: "b", score: 2, huss: 40, date: 3 },
    { name: "c", score: 2, huss: 40, date: 1 },
  ]);
  assert.deepEqual(s.map((e) => e.name), ["c", "b", "a"]);
});

test("names are trimmed and defaulted", () => {
  assert.equal(cleanName("   "), "Anonyme");
  assert.equal(cleanName("  Zo   é  "), "Zo é");
  assert.equal(cleanName("x".repeat(40)).length, 16);
});

test("JS gesture port: fast horizontal move is a swipe", () => {
  const det = new GestureDetector({ ...config, speedSmoothing: 0 });
  const body = (rx) => ({
    nose: [400, 200], shoulders: { Left: [350, 300], Right: [450, 300] },
    wrists: { Left: [300, 400], Right: [rx, 400] }, visible: { Left: true, Right: true },
  });
  const evs = [];
  for (let i = 0; i < 6; i++) evs.push(...det.update(body(500 + 30 * i), i / 30));
  assert.equal(evs.length, 1);
  assert.equal(evs[0].direction, "right");
  assert.ok(Math.abs(evs[0].speed - 9) < 1e-9);
});
