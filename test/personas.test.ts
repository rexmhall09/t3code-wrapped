import { test } from "node:test";
import assert from "node:assert/strict";
import { personas } from "../src/data/stats.ts";
import { demoWrapped } from "../src/demo.ts";

/** A quiet, average user: nothing stands out. */
function base() {
  const { persona: _p, traits: _t, ...w } = structuredClone(demoWrapped);
  w.totals = { ...w.totals, threads: 100, prompts: 1000, subagents: 0, pullRequests: 0, interrupts: 0, runs: 1000, mobilePrompts: 0, usageLimitHits: 0, projects: 3, linesAdded: 1000, linesRemoved: 100, toolCalls: 100, commands: 10, activeDays: 100 };
  w.habits = { ...w.habits, fixIt: 0, fixMentions: 0, avgPromptWords: 20, medianPromptWords: 15, tinyPrompts: 0, questions: 0, exclamations: 0, shouting: 0, praise: 0, frustration: 0, continues: 0, ultrathink: 0 };
  w.politeness = { please: 0, thanks: 0, sorry: 0 };
  w.hours = Array(24).fill(0).map((_, h) => (h >= 10 && h <= 18 ? 100 : 0));
  w.weekdays = [0, 200, 200, 200, 200, 200, 0];
  w.peakParallel = { count: 1, at: null };
  w.longestStreak = { days: 3, start: null, end: null };
  w.languageCount = 2;
  w.models = [{ name: "a", count: 50 }, { name: "b", count: 50 }];
  return w;
}
const top = (w: ReturnType<typeof base>) => personas(w)[0].id;

test("an unremarkable year falls back to The Builder", () => {
  assert.equal(top(base()), "builder");
});

test("phone-heavy users are On-the-Go Coders", () => {
  const w = base();
  w.totals.mobilePrompts = 400;
  assert.equal(top(w), "on-the-go");
});

test("lots of “fix it” makes a Vibe Coder", () => {
  const w = base();
  w.habits.fixMentions = 350;
  assert.equal(top(w), "vibe-coder");
});

test("long prompts make a Prompt Engineer", () => {
  const w = base();
  w.habits.avgPromptWords = 140;
  w.habits.medianPromptWords = 110;
  assert.equal(top(w), "prompt-engineer");
});

test("night owls, polite people and one-shotters are recognised", () => {
  const owl = base();
  owl.hours = Array(24).fill(0).map((_, h) => (h < 4 ? 250 : 0));
  assert.equal(top(owl), "night-owl");
  const polite = base();
  polite.politeness.please = 500;
  assert.equal(top(polite), "diplomat");
  const one = base();
  one.totals.threads = 900;
  assert.equal(top(one), "one-shotter");
});

test("a brand-new user with almost no data still gets a persona and no NaNs", () => {
  const w = base();
  w.totals = Object.fromEntries(Object.keys(w.totals).map((k) => [k, 0])) as typeof w.totals;
  w.habits = Object.fromEntries(Object.entries(w.habits).map(([k, v]) => [k, typeof v === "number" ? 0 : v])) as typeof w.habits;
  w.hours = Array(24).fill(0);
  w.weekdays = Array(7).fill(0);
  w.models = [];
  const list = personas(w);
  assert.ok(list.length >= 1);
  assert.equal(list[0].id, "builder");
});
