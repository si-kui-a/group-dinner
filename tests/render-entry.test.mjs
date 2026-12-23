// Guards the performance root cause: one render entry (scheduleRender) and memoized planners.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan, topPlans, cacheStats } from "../core.js";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");

test("renderNow is only reachable through the scheduler", () => {
  const calls = [...app.matchAll(/\brenderNow\(/g)].length;
  // 1 definition + 1 call inside scheduleRender (the comment mention has no call parens issue: it is "renderNow()" too)
  const code = app.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.equal([...code.matchAll(/\brenderNow\(/g)].length, 2, `unexpected renderNow callers (${calls})`);
  assert.ok(/setTimeout\(\(\) => \{[^}]*renderNow\(\)/.test(code), "the one call must sit in the scheduler timer");
  assert.ok(!/renderResults\(/.test(code), "renderResults was replaced by scheduleRender");
});

test("typing in nick/budget is debounced", () => {
  assert.ok(/touch\(TYPING_WAIT\)/.test(app));
});

const menu = [{ id: "F-a", floor: "all", kind: "food", name: "A", price: 350 }];
const P = (nick, o = {}) => ({ nick, floor: "2", budget: 6000, dishes: ["F-a"], offDates: {}, offWeek: {}, ...o });

test("same input reuses the cached plan; changed input recomputes", () => {
  const ppl = [P("a"), P("b")];
  const cfg = { hours: 3, hostess: 0 };
  plan("2", ppl, menu, cfg);
  const { hits, misses } = cacheStats;
  const r1 = plan("2", [P("a"), P("b")], menu, cfg);
  assert.equal(cacheStats.hits, hits + 1);
  assert.equal(cacheStats.misses, misses);
  plan("2", [P("a"), P("b"), P("c")], menu, cfg);
  assert.equal(cacheStats.misses, misses + 1, "a new person must miss");
  plan("2", ppl, menu, { ...cfg, hours: 2 });
  assert.equal(cacheStats.misses, misses + 2, "a new cfg must miss");
  assert.equal(r1.n, 2);
});

test("topPlans is stable across cached calls", () => {
  const ppl = [P("a"), P("b")];
  const a = topPlans(ppl, menu, { hours: 3, hostess: 0 }, 5);
  const b = topPlans(ppl, menu, { hours: 3, hostess: 0 }, 5);
  assert.deepEqual(a, b);
});

// `node --check app.js` parses a .js file as a classic script and misses module-only errors
// (e.g. a duplicate const), so parse it as a module explicitly.
test("app.js parses as an ES module", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const f = join(mkdtempSync(join(tmpdir(), "gdo-")), "app.mjs");
  writeFileSync(f, app);
  const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("when split into groups, the page leads with each group's pick and hides the all-people sections", () => {
  assert.ok(/const grouped = !!\(split && split\.groups\.length\)/.test(app), "grouped flag");
  assert.ok(/class="split-pick"/.test(app), "each group card shows its own date and time");
  const g = [...app.matchAll(/\$\{grouped \?/g)].length;
  assert.ok(g >= 2, `global 前五組日期與時段 and 方案 must both be gated by grouped (found ${g})`);
});

test("the old site splits with the same ranking as the open site (no cost-first override)", () => {
  assert.ok(!/costFirst/.test(app), "app.js must not pass costFirst to splitTwoGroups");
  assert.ok(/兩組人數接近、愛心日期涵蓋多、每人均攤較低/.test(app), "ranking sentence matches the open site");
});

test("Top 5 dates render only as the calendar with rank badges, no list", () => {
  assert.ok(/calendarHtml\(dates,[^\n]*rank/.test(app), "calendar gets the rank map");
  assert.ok(!/class="slots"/.test(app), "no Top 5 date list");
  assert.ok(/data-cal/.test(readFileSync(new URL("../view.js", import.meta.url), "utf8")), "cells are clickable");
});
