// Strict arithmetic tests. Every expected number below was worked out by hand
// (shown in the comments), not copied from the program's output.
import test from "node:test";
import assert from "node:assert/strict";
import {
  median, withFee, plan, roomFee, dateRange, weekdayOf, availability, nearMisses, openDates, topSlots, rankPlans,
  FIRST_DATE, LAST_DATE, SLOTS,
} from "../core.js";
import { MENU } from "../menu-data.js";

const menu = [
  { id: "F-a", floor: "all", kind: "food", name: "A", price: 350 },
  { id: "F-b", floor: "all", kind: "food", name: "B", price: 200 },
  { id: "2-c", floor: "2", kind: "drink", name: "C", price: 65 },
  { id: "1-d", floor: "1", kind: "drink", name: "D", price: 600 },
];
const P = (nick, o = {}) => ({ nick, floor: "2", budget: 6000, dishes: [], offDates: {}, offWeek: {}, ...o });

// ---------- service fee ----------
test("withFee: matches exact integer half-up rounding for every price 0..200000 (and .5 steps)", () => {
  const exact = (x) => Math.floor((x * 11 + 5) / 10); // x*1.1 rounded half up, no float 1.1
  for (let n = 0; n <= 200000; n++) {
    assert.equal(withFee(n), exact(n), `integer ${n}`);
    assert.equal(withFee(n + 0.5), exact(n + 0.5), `half ${n}.5`);
  }
});

test("withFee: known values", () => {
  assert.equal(withFee(1000), 1100);
  assert.equal(withFee(65), 72); // 71.5 -> 72
  assert.equal(withFee(175), 193); // 192.5 -> 193
  assert.equal(withFee(0), 0);
});

// ---------- median ----------
test("median: unsorted, single, even floor, input untouched", () => {
  const a = [900, 100, 500];
  assert.equal(median(a), 500);
  assert.deepEqual(a, [900, 100, 500]);
  assert.equal(median([700]), 700);
  assert.equal(median([1000, 2000]), 1500);
  assert.equal(median([1000, 2001]), 1500); // 1500.5 -> down
  assert.equal(median([100, 200, 300, 400]), 250);
});

// ---------- room tiers ----------
test("roomFee tiers at every boundary", () => {
  const f2 = [[1, 1200], [5, 1200], [6, 1700], [10, 1700], [11, 2200], [15, 2200], [16, 3500], [40, 3500]];
  for (const [n, fee] of f2) assert.equal(roomFee("2", n), fee, `2F n=${n}`);
  // 1F is a dance hall: no room fee at any headcount
  for (const n of [1, 6, 7, 30]) assert.equal(roomFee("1", n), 0, `1F n=${n}`);
});

// ---------- hand-computed scenarios ----------
test("2F, 3 people, 3h: totals by hand", () => {
  // room 1200*3=3600 -> 3960; head 200*3=600 -> 660
  // votes: A=2, B=1, C=1. Order: A(385), then ties by price: C(72) before B(220)
  // items = 385+72+220 = 677 >= head 660 -> food credits the head fee -> spend 677
  // total = 3960 + 677 = 4637; per person = ceil(1545.67) = 1546
  const ppl = [P("a", { dishes: ["F-a", "F-b"] }), P("b", { dishes: ["F-a"] }), P("c", { dishes: ["2-c"] })];
  const r = plan("2", ppl, menu, { hours: 3 });
  assert.deepEqual([r.room, r.head, r.hostess, r.itemsSum, r.total, r.perPerson], [3960, 660, 0, 677, 4637, 1546]);
  assert.deepEqual(r.picked.map((m) => m.id), ["F-a", "2-c", "F-b"]);
  // table: 3960 + 660 + 677 - credit 660 = 4637
  assert.equal(r.credit, 660);
});

test("2F: food below the head fee is free (head fee is the floor)", () => {
  // 3 people, only C(72): spend = max(660, 72) = 660 -> total 3960 + 660 = 4620 -> 1540 each
  const ppl = [P("a", { dishes: ["2-c"] }), P("b"), P("c")];
  const r = plan("2", ppl, menu, { hours: 3 });
  assert.equal(r.total, 4620);
  assert.equal(r.perPerson, 1540);
  assert.equal(r.credit, 72); // table: 3960 + 660 + 72 - 72 = 4620
});

test("1F, 2 people: head fee is added on top, budget uses the median", () => {
  // budgets 1000 & 3000 -> median 2000 -> cap total 4000
  // no room fee; head 400 -> 440; D 600 -> 660
  // mandatory 1F hostess 286; total = 440 + 286 + 660 = 1386 <= 4000 -> picked; per person 693
  const ppl = [P("a", { floor: "1", budget: 1000, dishes: ["1-d"] }), P("b", { floor: "1", budget: 3000 })];
  const r = plan("1", ppl, menu, {});
  assert.equal(r.cap, 2000);
  assert.deepEqual([r.room, r.head, r.itemsSum, r.total, r.perPerson], [0, 440, 660, 1386, 693]);
  assert.equal(r.creditable, false);
  assert.equal(r.credit, 0);
});

test("hours: default 3, clamped to 1..3 (2F); 1F never has a room fee", () => {
  const one = [P("a")];
  assert.equal(plan("2", one, menu, {}).room, 3960); // 1200*3*1.1
  assert.equal(plan("2", one, menu, { hours: 0 }).room, 3960); // 0 -> default 3
  assert.equal(plan("2", one, menu, { hours: 2 }).room, 2640); // 2400*1.1
  assert.equal(plan("2", one, menu, { hours: 9 }).room, 3960); // capped at 3
  assert.equal(plan("2", one, menu, { hours: 1 }).room, 1320);
  const f1 = [P("a", { floor: "1" })];
  for (const hours of [undefined, 1, 3, 9]) {
    const r = plan("1", f1, menu, { hours });
    assert.deepEqual([r.room, r.hours], [0, 0]);
  }
});

test("early bird (2F): 1h room, food half price, drinks full price", () => {
  // room 1200 -> 1320; head 200 -> 220; A 350/2=175 -> 193; C 65 -> 72
  // items 265 >= 220 -> spend 265; total 1320 + 265 = 1585
  const r = plan("2", [P("a", { dishes: ["F-a", "2-c"] })], menu, { early: true, hours: 3 });
  assert.deepEqual([r.hours, r.room, r.itemsSum, r.total, r.perPerson], [1, 1320, 265, 1585, 1585]);
  // early bird is ignored on 1F
  const f1 = plan("1", [P("a", { floor: "1" })], menu, { early: true });
  assert.equal(f1.early, false);
  assert.equal(f1.hours, 0);
});

test("hostess: 2F 1800 per unit, 1F 260 per unit, both with fee", () => {
  const two = plan("2", [P("a")], menu, { hostess: 2 });
  assert.equal(two.hostess, 3960); // 3600*1.1
  assert.equal(two.total, 3960 + 3960 + 220); // room + hostess + head (no food)
  const one = plan("1", [P("a", { floor: "1" })], menu, { hostess: 3 });
  assert.equal(one.hostess, 858); // 780*1.1
});

test("over budget: nothing picked, flagged", () => {
  // 1 person, budget 1000: fixed cost 3960 + 220 = 4180 > 1000
  const r = plan("2", [P("a", { budget: 1000, dishes: ["F-a"] })], menu, { hours: 3 });
  assert.equal(r.overBudget, true);
  assert.deepEqual(r.picked, []);
  assert.deepEqual(r.skipped.map((m) => m.id), ["F-a"]);
});

test("exactly at budget is allowed; one dollar less is not", () => {
  // 1 person on 1F: head 220 + mandatory hostess 286 + D 660 -> 1166
  const at = plan("1", [P("a", { floor: "1", budget: 1166, dishes: ["1-d"] })], menu, {});
  assert.equal(at.total, 1166);
  assert.equal(at.picked.length, 1);
  const under = plan("1", [P("a", { floor: "1", budget: 1165, dishes: ["1-d"] })], menu, {});
  assert.equal(under.picked.length, 0);
});

test("no one entered a budget: nothing is picked, votes stay visible as skipped", () => {
  const r = plan("2", [P("a", { budget: null, dishes: ["F-a"] })], menu, {});
  assert.equal(r.cap, null);
  assert.equal(r.overBudget, false);
  assert.deepEqual(r.picked, []);
  assert.deepEqual(r.skipped.map((m) => m.id), ["F-a"]);
});

test("a voter with no budget is left out of the median but still counts in headcount", () => {
  const ppl = [P("a", { budget: 4000 }), P("b", { budget: null }), P("c", { budget: 6000 })];
  const r = plan("2", ppl, menu, {});
  assert.equal(r.n, 3);
  assert.equal(r.cap, 5000); // median of 4000 & 6000
});

test("only voters of the chosen floor are counted; 'any' counts on both", () => {
  const ppl = [P("a", { floor: "2" }), P("b", { floor: "1" }), P("c", { floor: "any" }), P("d", { floor: null })];
  assert.equal(plan("2", ppl, menu, {}).n, 2);
  assert.equal(plan("1", ppl, menu, {}).n, 2);
});

test("votes for a drink on the other floor are ignored", () => {
  const r = plan("2", [P("a", { dishes: ["1-d"] })], menu, {});
  assert.deepEqual(r.picked, []);
  assert.deepEqual(r.skipped, []);
});

test("food is shared: the same dish is priced and counted on both floors; drinks stay per floor", () => {
  const ppl = [P("a", { floor: "any", dishes: ["F-b", "2-c", "1-d"] })];
  const two = plan("2", ppl, menu, { hours: 1 });
  const one = plan("1", ppl, menu, {});
  assert.deepEqual(two.picked.map((m) => m.id).sort(), ["2-c", "F-b"]);
  assert.deepEqual(one.picked.map((m) => m.id).sort(), ["1-d", "F-b"]);
  // F-b = 200 -> 220 on both floors
  assert.equal(two.picked.find((m) => m.id === "F-b").line, 220);
  assert.equal(one.picked.find((m) => m.id === "F-b").line, 220);
});

// ---------- invariants on random inputs (seeded, reproducible) ----------
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

test("invariants hold for 3000 random groups on the real menu", () => {
  const rand = rng(20261218);
  const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
  for (let i = 0; i < 3000; i++) {
    const floor = rand() < 0.5 ? "1" : "2";
    const n = int(1, 20);
    const ids = MENU.filter((m) => m.floor === floor || m.floor === "all").map((m) => m.id);
    const ppl = Array.from({ length: n }, (_, k) =>
      P("p" + k, {
        floor: rand() < 0.15 ? "any" : floor,
        budget: rand() < 0.1 ? null : int(5, 40) * 100,
        dishes: Array.from({ length: int(0, 6) }, () => ids[int(0, ids.length - 1)]),
      }),
    );
    const cfg = { hours: int(0, 5), early: rand() < 0.3, hostess: int(0, 4) };
    const r = plan(floor, ppl, MENU, cfg);
    const tag = `case ${i}`;
    // 1. per-person share always covers the total, and by less than one person's worth of rounding
    assert.ok(r.perPerson * r.n >= r.total, tag);
    assert.ok((r.perPerson - 1) * r.n < r.total, tag);
    // 2. the total is exactly the sum of the lines shown
    const spend = r.creditable ? Math.max(r.head, r.itemsSum) : r.head + r.itemsSum;
    assert.equal(r.total, r.room + r.hostess + spend, tag);
    assert.equal(r.itemsSum, r.picked.reduce((s, m) => s + m.line, 0), tag);
    // the lines printed in the table (room, head, hostess, items, minus credit) add up to the total
    assert.equal(r.room + r.head + r.hostess + r.itemsSum - r.credit, r.total, tag);
    assert.ok(r.credit >= 0 && r.credit <= r.head, tag);
    // 3. never exceeds the group budget once anything is picked
    if (r.picked.length) assert.ok(r.total <= r.cap * r.n, tag);
    // 4. every skipped dish really would not fit (greedy leaves nothing that still fits)
    for (const m of r.skipped) {
      const t = r.room + r.hostess + (r.creditable ? Math.max(r.head, r.itemsSum + m.line) : r.head + r.itemsSum + m.line);
      assert.ok(r.cap == null || t > r.cap * r.n, `${tag} skipped ${m.id} would fit`);
    }
    // 5. picked + skipped = exactly the dishes somebody voted for, no duplicates, votes > 0
    const voted = new Set(ppl.filter((p) => p.floor === floor || p.floor === "any").flatMap((p) => p.dishes));
    const all = [...r.picked, ...r.skipped].map((m) => m.id);
    assert.equal(new Set(all).size, all.length, tag);
    assert.deepEqual([...all].sort(), [...voted].sort(), tag);
    r.picked.forEach((m) => assert.ok(m.votes > 0, tag));
    // 6. higher-voted dishes are never picked after lower-voted ones that were all considered first
    const votes = r.picked.map((m) => m.votes);
    assert.deepEqual(votes, [...votes].sort((a, b) => b - a), tag);
    // 7. all money values are whole numbers
    for (const v of [r.room, r.head, r.hostess, r.itemsSum, r.total, r.perPerson]) assert.ok(Number.isInteger(v), tag);
  }
});

// ---------- dates and availability ----------
test("dateRange crosses month and year boundaries", () => {
  assert.deepEqual(dateRange(new Date(2026, 11, 30), 4), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.equal(dateRange(new Date(2027, 1, 27), 3)[2], "2027-03-01");
  assert.equal(dateRange(new Date(2028, 1, 28), 3)[1], "2028-02-29"); // leap year
  assert.equal(dateRange(new Date(2026, 11, 18), 56).length, 56);
});

test("weekdayOf: Sunday is 0", () => {
  assert.equal(weekdayOf("2026-12-20"), 0);
  assert.equal(weekdayOf("2026-12-21"), 1);
  assert.equal(weekdayOf("2026-12-26"), 6);
});

test("availability: a slot is common only when nobody blocks it; weekday and date rules both count", () => {
  const dates = ["2026-12-21", "2026-12-22"]; // Mon, Tue
  const a = P("a", { offWeek: { 1: ["eve"] } });
  const b = P("b", { offDates: { "2026-12-21": ["noon"], "2026-12-22": ["eve"] } });
  const rows = availability([a, b], dates);
  const mon = rows[0].slots;
  assert.deepEqual(mon.find((s) => s.id === "eve").blocked, ["a"]);
  assert.deepEqual(mon.find((s) => s.id === "noon").blocked, ["b"]);
  assert.deepEqual(mon.find((s) => s.id === "early").blocked, []);
  assert.equal(mon.length, 3); // 13–18, 18–20, 20–23: nothing after 23:00
  assert.deepEqual(rows[1].slots.find((s) => s.id === "eve").blocked, ["b"]);
});

test("nearMisses: fewest absentees first, then earliest date; never lists fully free slots", () => {
  const a = P("a", { offDates: { "2026-12-22": ["eve", "early"] } });
  const b = P("b", { offDates: { "2026-12-22": ["eve"], "2026-12-21": ["noon", "early", "eve"] } });
  const near = nearMisses(availability([a, b], ["2026-12-21", "2026-12-22"]), 3);
  assert.deepEqual(near.map((x) => [x.date, x.slot, x.blocked.length]), [
    ["2026-12-21", "noon", 1],
    ["2026-12-21", "early", 1],
    ["2026-12-21", "eve", 1],
  ]);
  assert.ok(near.every((x) => x.blocked.length > 0));
});

// ---------- fillable window and hidden dates ----------
test("fillable window is 2027-01-02..2027-01-22 (21 days) and the last slot ends at 23:00", () => {
  const days = dateRange(new Date(2027, 0, 2), 21);
  assert.equal(days[0], FIRST_DATE);
  assert.equal(days[20], LAST_DATE);
  assert.equal(SLOTS.at(-1).label, "20–23");
});

test("openDates: a date anyone blocked (any slot or its weekday) disappears for everyone", () => {
  const days = ["2027-01-02", "2027-01-03", "2027-01-04"]; // Sat, Sun, Mon
  assert.deepEqual(openDates([P("a"), P("b")], days), days);
  assert.deepEqual(openDates([P("a", { offDates: { "2027-01-03": ["noon"] } })], days), ["2027-01-02", "2027-01-04"]);
  assert.deepEqual(openDates([P("a", { offWeek: { 1: ["eve"] } })], days), ["2027-01-02", "2027-01-03"]);
  assert.deepEqual(openDates([P("a", { offDates: { "2027-01-03": [] }, offWeek: { 1: [] } })], days), days); // empty = not blocked
});

// ---------- ranked slots and plans ----------
test("topSlots: fewest blocked, then most hearts, then earliest date and slot id", () => {
  const a = P("a", { offDates: { "2027-01-02": ["eve"] } });
  const b = P("b", { prefDates: ["2027-01-03"] });
  const rows = availability([a, b], ["2027-01-02", "2027-01-03"]);
  assert.deepEqual(
    topSlots(rows, [a, b], 5).map((x) => [x.date, x.slot, x.hearts]),
    [["2027-01-03", "early", 1], ["2027-01-03", "eve", 1], ["2027-01-03", "noon", 1], ["2027-01-02", "early", 0], ["2027-01-02", "noon", 0]],
  );
  assert.deepEqual(topSlots(rows, [a, b], 6).at(-1).blocked, ["a"]); // the only blocked slot comes last
});

test("rankPlans: more voters first, then cheaper share; early bird 2F = 1 room hour", () => {
  // 2F x2: late 1200*3*1.1=3960 + head 440 = 4400 -> 2200 each; early 1200*1*1.1=1320 + 440 = 1760 -> 880 each.
  // 1F x1: head 220 + mandatory hostess 260*1.1=286 = 506.
  const people = [P("a", { budget: 99999 }), P("b", { budget: 99999 }), P("c", { floor: "1", budget: 99999 })];
  const r = rankPlans(people, menu, { hours: 3, early: false, hostess: 0 });
  assert.deepEqual(r.map((x) => [x.floor, x.early, x.total]), [["2", true, 1760], ["2", false, 4400], ["1", false, 506]]);
  assert.equal(rankPlans([P("a")], menu, { hours: 3, hostess: 0 }, 1).length, 1);
  assert.deepEqual(rankPlans([], menu, { hours: 3, hostess: 0 }), []);
});
