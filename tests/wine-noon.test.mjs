import test from "node:test";
import assert from "node:assert/strict";
import { MENU } from "../menu-data.js";
import { plan, topPlans, withoutAlcohol, isAlcohol } from "../core.js";

const people = [{ nick: "a", budget: 3000, hours: 3, floor: "1", dishes: MENU.filter((m) => m.floor !== "2").slice(0, 3).map((m) => m.id) }];

test("1F hostess minimum is 1080 when entering 13-18, 1560 otherwise", () => {
  assert.equal(plan("1", people, MENU, { noon: true }).hostessRaw, 1080);
  assert.equal(plan("1", people, MENU, {}).hostessRaw, 1560);
});

test("withoutAlcohol drops every alcohol row and keeps food and soft drinks", () => {
  const dry = withoutAlcohol(MENU);
  assert.ok(MENU.some(isAlcohol) && !dry.some(isAlcohol));
  assert.ok(dry.some((m) => m.kind === "food") && dry.some((m) => m.cat === "手搖飲料類"));
});

test("dry-menu Top 5 never lists alcohol", () => {
  const withWine = MENU.filter((m) => isAlcohol(m) && m.floor !== "2").slice(0, 2).map((m) => m.id);
  const p = [{ ...people[0], dishes: [...people[0].dishes, ...withWine] }];
  const dry = topPlans(p, withoutAlcohol(MENU), { hostess: null }, 99);
  assert.ok(dry.length && dry.every((x) => !x.items.some(isAlcohol)));
  const wet = topPlans(p, MENU, { hostess: null }, 99);
  assert.ok(wet.some((x) => x.items.some(isAlcohol)), "control: the full menu does list alcohol");
});

// app.js / view.js have no DOM harness: guard the wiring by source (same approach as top5-inputs.test.mjs).
import { readFileSync } from "node:fs";
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("Top 5 wine switch is wired to both the plan list and the group Top 5", () => {
  const app = read("app.js");
  assert.ok(app.includes('data-top="wine"') && app.includes('data-top="dry"'));
  assert.equal((app.match(/top5Cfg\.wine \? MENU : MENU_DRY/g) || []).length, 2);
});

test("fee table shows the noon 1F hostess rate", () => {
  assert.ok(read("view.js").includes("13–18 進場 6 節 1080"));
});
