import test from "node:test";
import assert from "node:assert/strict";
import { median, withFee, plan, availability, commonDays, dateRange, isBlocked, heads, headCount, MAX_EXTRA } from "../core.js";

const menu = [
  { id: "F-a", floor: "all", kind: "food", cat: "x", name: "A", price: 350 },
  { id: "F-b", floor: "all", kind: "food", cat: "x", name: "B", price: 200 },
  { id: "2-c", floor: "2", kind: "drink", cat: "y", name: "C", price: 65 },
  { id: "1-d", floor: "1", kind: "drink", cat: "y", name: "D", price: 600 },
];
const P = (nick, o = {}) => ({ nick, floor: "2", budget: 6000, dishes: [], offDates: {}, offWeek: {}, ...o });

test("median rounds even counts down", () => {
  assert.equal(median([]), null);
  assert.equal(median([500, 1000, 700]), 700);
  assert.equal(median([500, 801]), 650);
});

test("service fee is rounded per line", () => assert.equal(withFee(65), 72));

test("lines add up to total and per-person covers it", () => {
  const ppl = [P("a", { dishes: ["F-a", "F-b"] }), P("b", { dishes: ["F-a"] }), P("c", { dishes: ["2-c"] })];
  const r = plan("2", ppl, menu, { hours: 3 });
  assert.equal(r.total, r.room + r.hostess + Math.max(r.head, r.itemsSum));
  assert.ok(r.perPerson * r.n >= r.total);
  assert.equal(r.picked[0].id, "F-a"); // most votes first
});

test("budget cap stops picking; skipped are reported", () => {
  // 1 person: room 3x1200 with fee = 3960; B (220 w/ fee) fits under 4300, A (385) then does not
  const ppl = [P("a", { budget: 4300, dishes: ["F-a", "F-b"] })];
  const r = plan("2", ppl, menu, { hours: 3 });
  assert.ok(r.total <= 4300);
  assert.deepEqual(r.picked.map((m) => m.id), ["F-b"]);
  assert.deepEqual(r.skipped.map((m) => m.id), ["F-a"]);
});

test("early bird: 1h room, food half price", () => {
  const r = plan("2", [P("a", { dishes: ["F-a"] })], menu, { early: true, hours: 3 });
  assert.equal(r.hours, 1);
  assert.equal(r.picked[0].line, withFee(175));
});

test("1F head fee is not creditable", () => {
  const r = plan("1", [P("a", { floor: "1", budget: 5000, dishes: ["1-d"] })], menu, {});
  assert.equal(r.total, r.room + r.hostess + r.head + r.itemsSum);
  assert.equal(r.hostess, 286); // 1F always includes one mandatory hostess unit (260 + 10%)
});

test("everyone counts on both floors regardless of floor choice; nobody -> null", () => {
  assert.equal(plan("1", [P("a", { floor: "any" })], menu, {}).n, 1);
  assert.equal(plan("1", [P("b")], menu, {}).n, 1); // a 2F-only person still shapes the 1F plan
  assert.equal(plan("1", [], menu, {}), null);
  assert.equal(plan("2", [], menu, {}), null);
});

test("heads: 1 + extra, clamped to 1..MAX_EXTRA+1, junk -> 1", () => {
  assert.equal(heads({}), 1);
  assert.equal(heads({ extra: 3 }), 4);
  assert.equal(heads({ extra: -2 }), 1);
  assert.equal(heads({ extra: 99 }), MAX_EXTRA + 1);
  assert.equal(heads({ extra: "x" }), 1);
  assert.equal(headCount([P("a", { extra: 2 }), P("b")]), 4);
});

test("companions count as heads in plan: n, early, dish votes", () => {
  const ppl = [P("a", { extra: 2, early: true, dishes: ["F-b"] }), P("b", { dishes: ["F-a"] })];
  const r = plan("2", ppl, menu, { hours: 3 });
  assert.equal(r.n, 4);
  assert.equal(r.earlyCount, 3);
  assert.equal(r.picked[0].id, "F-b"); // 3 heads vs 1
});

test("companions weight the budget median", () => {
  const ppl = [P("a", { budget: 1000, extra: 2 }), P("b", { budget: 9000 })];
  const r = plan("2", ppl, menu, { hours: 3 });
  assert.equal(r.n, 4);
  assert.equal(r.cap, 1000); // sorted [1000,1000,1000,9000] -> median 1000
});

test("availability: weekday and date rules combine", () => {
  const dates = dateRange(new Date(2026, 11, 21), 7); // 2026-12-21 is a Monday
  const a = P("a", { offWeek: { 1: ["noon", "early", "eve"] } });
  const b = P("b", { offDates: { "2026-12-22": ["eve"] } });
  assert.ok(isBlocked(a, "2026-12-21", "eve"));
  const days = commonDays(availability([a, b], dates));
  assert.ok(!days.find((d) => d.date === "2026-12-21"));
  assert.deepEqual(days.find((d) => d.date === "2026-12-22").slots, ["noon", "early"]);
});
