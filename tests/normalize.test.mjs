// Fuzz test: whatever junk a client stores in the jsonb answer, normalizePerson must give a
// clean shape and the whole calculation pipeline must stay finite and deterministic.
import test from "node:test";
import assert from "node:assert/strict";
import { SLOTS, normalizePerson, heads, availability, topSlots, topPlans, rankPlans, stayHours, headCount, dateRange } from "../core.js";
import { MENU } from "../menu-data.js";
import { validNick } from "../view.js";

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const DATES = dateRange(new Date(2027, 0, 2), 14);
const junk = (r) => {
  const pool = [null, undefined, "", "abc", "3", -5, 0, 7.9, 99, NaN, Infinity, true, false, [], {}, [1, "noon", "noon", "zzz", null], { a: 1 }];
  return pool[Math.floor(r() * pool.length)];
};
const slotIds = SLOTS.map((s) => s.id);
function garbage(r) {
  const pick = (good, bad) => (r() < 0.5 ? good() : junk(r));
  return {
    nick: pick(() => "n" + Math.floor(r() * 99), 0),
    extra: pick(() => Math.floor(r() * 12) - 1, 0),
    askCosplay: junk(r),
    floor: pick(() => ["1", "2", "any"][Math.floor(r() * 3)], 0),
    budget: pick(() => Math.floor(r() * 2000) - 100, 0),
    hours: pick(() => Math.floor(r() * 9) - 1, 0),
    early: junk(r),
    dishes: pick(() => [MENU[0].id, MENU[0].id, "nope"], 0),
    prefDates: pick(() => [DATES[0], DATES[0], DATES[1], 5], 0),
    offDates: pick(() => ({ [DATES[0]]: [slotIds[0], slotIds[0], "x"], bad: slotIds, [DATES[1]]: "noon" }), 0),
    offWeek: pick(() => ({ 1: [slotIds[1], slotIds[1]], 9: slotIds, x: ["noon"] }), 0),
  };
}

test("normalizePerson output shape is clean for any input", () => {
  const r = rng(7);
  for (let i = 0; i < 2000; i++) {
    const p = normalizePerson(i % 50 === 0 ? junk(r) : garbage(r));
    assert.equal(typeof p.nick, "string");
    assert.ok(Number.isInteger(p.extra) && p.extra >= 0 && p.extra <= 9);
    assert.equal(typeof p.askCosplay, "boolean");
    assert.equal(typeof p.early, "boolean");
    assert.ok([null, "1", "2", "any"].includes(p.floor));
    assert.ok(p.budget === null || (Number.isFinite(p.budget) && p.budget > 0));
    assert.ok(p.hours === null || (Number.isFinite(p.hours) && p.hours > 0));
    for (const list of [p.dishes, p.prefDates]) assert.equal(new Set(list).size, list.length);
    for (const m of [p.offDates, p.offWeek])
      for (const ids of Object.values(m)) {
        assert.ok(ids.length > 0 && new Set(ids).size === ids.length);
        assert.ok(ids.every((id) => slotIds.includes(id)));
      }
    assert.deepEqual(normalizePerson(p), p, "idempotent");
    assert.equal(heads(p), heads(normalizePerson(p)));
  }
});

test("whole pipeline stays finite on garbage rooms", () => {
  const r = rng(11);
  const cfg = { hours: 3, early: false, hostess: 0 };
  for (let i = 0; i < 150; i++) {
    const people = Array.from({ length: 1 + Math.floor(r() * 6) }, () => normalizePerson(garbage(r)));
    assert.ok(Number.isFinite(headCount(people)));
    assert.ok(Number.isFinite(stayHours(people)));
    const rows = availability(people, DATES);
    for (const s of topSlots(rows, people)) assert.ok(Number.isFinite(s.lostHeads) && s.lostHeads >= 0);
    for (const c of [cfg, { ...cfg, early: true, hostess: 1 }]) {
      for (const p of topPlans(people, MENU, c, 5)) assert.ok(Number.isFinite(p.total ?? 0));
      assert.ok(rankPlans(people, MENU, c) !== undefined);
    }
  }
});

// The participant list is rendered through validNick: blank and bare "0" nicks (leftovers of bad rows) must never show.
test("validNick drops empty, whitespace and lone 0 names", () => {
  for (const bad of ["", " ", "\t", "0", " 0 ", null, undefined]) assert.equal(validNick(bad), false, JSON.stringify(bad));
  for (const good of ["a", "10", "小明", "0a"]) assert.equal(validNick(good), true, good);
});

test("no garbage row survives as a rendered participant name", () => {
  const r = rng(23);
  const names = [];
  for (let i = 0; i < 500; i++) names.push(normalizePerson({ ...garbage(r), nick: junk(r) }).nick);
  names.push("", "0", "  0 ");
  const shown = names.filter(validNick);
  assert.ok(shown.length > 0);
  assert.ok(shown.every((n) => n.trim() !== "" && n.trim() !== "0"));
});
