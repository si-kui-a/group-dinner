// Strict arithmetic tests. Every expected number below was worked out by hand
// (shown in the comments), not copied from the program's output.
import test from "node:test";
import assert from "node:assert/strict";
import {
  median, withFee, plan, roomFee, roomName, topCombos, dateRange, weekdayOf, availability, openDates, topSlots, rankPlans,
  FIRST_DATE, LAST_DATE, SLOTS, SIGNATURE_IDS, topPlans, pickTop, stayHours, slotWindow, upcoming, clock,
  FOOD_FROM, NOON_LABEL, attendeesOn, hostessExtra,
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
  // 1F: small 600 up to 10 people (assumption: source gives no capacity), large 800 beyond
  const f1 = [[1, 600], [10, 600], [11, 800], [30, 800]];
  for (const [n, fee] of f1) assert.equal(roomFee("1", n), fee, `1F n=${n}`);
  const names = [["2", 5, "小包"], ["2", 6, "中包"], ["2", 15, "大包"], ["2", 16, "VIP"], ["1", 10, "1F KTV 包廂"], ["1", 11, "1F KTV 包廂"]];
  for (const [f, n, name] of names) assert.equal(roomName(f, n), name, `${f}F n=${n}`);
});

// ---------- hand-computed scenarios ----------
test("2F, 3 people, 3h: totals by hand", () => {
  // room 1200*3=3600 -> 3960; head 200*3=600 -> 660
  // votes: A=2, B=1, C=1. Order: A(385), then ties by price: C(72) before B(220)
  // items = 385+72+220 = 677 >= head 660 -> food credits the head fee -> spend 677
  // total = 3960 + 677 = 4637; per person = ceil(1545.67) = 1546
  const ppl = [P("a", { dishes: ["F-a", "F-b"] }), P("b", { dishes: ["F-a"] }), P("c", { dishes: ["2-c"] })];
  const r = plan("2", ppl, menu, { hours: 3, hostess: 0 });
  assert.deepEqual([r.room, r.head, r.hostess, r.itemsSum, r.total, r.perPerson], [3960, 660, 0, 677, 4637, 1546]);
  assert.deepEqual(r.picked.map((m) => m.id), ["F-a", "2-c", "F-b"]);
  // table: 3960 + 660 + 677 - credit 660 = 4637
  assert.equal(r.credit, 660);
});

test("2F: food below the head fee is free (head fee is the floor)", () => {
  // 3 people, only C(72): spend = max(660, 72) = 660 -> total 3960 + 660 = 4620 -> 1540 each
  const ppl = [P("a", { dishes: ["2-c"] }), P("b"), P("c")];
  const r = plan("2", ppl, menu, { hours: 3, hostess: 0 });
  assert.equal(r.total, 4620);
  assert.equal(r.perPerson, 1540);
  assert.equal(r.credit, 72); // table: 3960 + 660 + 72 - 72 = 4620
});

test("1F, 2 people: small room + head fee on top, budget uses the median", () => {
  // budgets 1000 & 3000 -> median 2000 -> cap total 4000
  // room 600*3=1800 -> 1980; head 400 -> 440; D 600 -> 660
  // mandatory 1F hostess 6 units = 1716; head fee is creditable: total = 1980 + 1716 + max(440, 660) = 4356 <= 8000 -> picked; per person 2178
  const ppl = [P("a", { floor: "1", budget: 3000, dishes: ["1-d"] }), P("b", { floor: "1", budget: 5000 })];
  const r = plan("1", ppl, menu, { ktv: true });
  assert.equal(r.cap, 4000);
  assert.deepEqual([r.room, r.head, r.itemsSum, r.total, r.perPerson], [1980, 440, 660, 4356, 2178]);
  assert.equal(r.creditable, true);
  assert.equal(r.credit, 440);
});

test("hours: per-person stay, default 3, clamped to 1..3, billed = everyone's minimum", () => {
  const one = (hours) => [P("a", { hours })];
  assert.equal(plan("2", one(undefined), menu, {}).room, 3960); // 1200*3*1.1
  assert.equal(plan("2", one(0), menu, {}).room, 3960); // 0 -> default 3
  assert.equal(plan("2", one(2), menu, {}).room, 2640); // 2400*1.1
  assert.equal(plan("2", one(9), menu, {}).room, 3960); // capped at 3
  assert.equal(plan("2", one(1), menu, {}).room, 1320);
  // 1F small room 600/h: 1h -> 660, 3h (default / capped) -> 1980
  for (const [hours, room, h] of [[undefined, 1980, 3], [1, 660, 1], [3, 1980, 3], [9, 1980, 3]]) {
    const r = plan("1", [P("a", { floor: "1", hours })], menu, { ktv: true });
    assert.deepEqual([r.room, r.hours], [room, h], `hours=${hours}`);
  }
  // the median stay is billed, regardless of floor choice or order: [3,2,3] -> 3, [1,2,3] -> 2
  const mixed = [P("a", { hours: 3 }), P("b", { hours: 2, floor: "1" }), P("c")];
  assert.equal(plan("2", mixed, menu, {}).hours, 3);
  const spread = [P("a", { hours: 1 }), P("b", { hours: 2, floor: "1" }), P("c", { hours: 3 })];
  assert.equal(plan("2", spread, menu, {}).hours, 2);
  assert.equal(plan("1", [...spread].reverse(), menu, {}).hours, 2);
  // even count rounds down: [1,3] -> 2, [1,2] -> floor(1.5) = 1
  assert.equal(stayHours([P("a", { hours: 1 }), P("b", { hours: 3 })]), 2);
  assert.equal(stayHours([P("a", { hours: 1 }), P("b", { hours: 2 })]), 1);
  // companions weigh in: a (1h) brings 2 -> heads [1,1,1,3] -> floor((1+1)/2) = 1
  assert.equal(stayHours([P("a", { hours: 1, extra: 2 }), P("b", { hours: 3 })]), 1);
  assert.equal(stayHours([]), 3); // nobody yet -> the cap
});

test("slotWindow: starts with the slot, lasts the stay, never past the slot end", () => {
  assert.deepEqual(slotWindow("eve", 3), { start: 20, end: 23 });
  assert.deepEqual(slotWindow("eve", 2), { start: 20, end: 22 });
  assert.deepEqual(slotWindow("early", 3), { start: 18, end: 20 }); // clipped at 20:00
  assert.deepEqual(slotWindow("noon", 3), { start: 13, end: 16 });
  assert.equal(clock(9), "09:00");
});

test("early bird (2F): 1h room, food half price, drinks full price", () => {
  // room 1200 -> 1320; head 200 -> 220; A 350/2=175 -> 193; C 65 -> 72
  // items 265 >= 220 -> spend 265; total 1320 + 265 = 1585
  const r = plan("2", [P("a", { dishes: ["F-a", "2-c"] })], menu, { early: true, hours: 3, hostess: 0 });
  assert.deepEqual([r.hours, r.room, r.itemsSum, r.total, r.perPerson], [1, 1320, 265, 1585, 1585]);
  // 1F also gets half-price food (社群.txt) but keeps its room hours (the 1-hour rule is stated for 2F only)
  const f1 = plan("1", [P("a", { floor: "1", dishes: ["F-a"] })], menu, { early: true });
  assert.equal(f1.early, true);
  assert.equal(f1.hours, 3);
  assert.equal(f1.picked[0].line, withFee(175));
});

test("earlyCount counts everyone who accepted the pre-20:00 entry, on both floors", () => {
  const ppl = [P("a", { early: true }), P("b"), P("c", { early: true, floor: "1" })];
  assert.equal(plan("2", ppl, menu, {}).earlyCount, 2);
  assert.equal(plan("1", ppl, menu, {}).earlyCount, 2);
  assert.equal(plan("2", [P("a")], menu, {}).earlyCount, 0);
});

test("hostess: 2F 1800 per unit, 1F 260 per unit, both with fee", () => {
  const two = plan("2", [P("a")], menu, { hostess: 2 });
  assert.equal(two.hostess, 3960); // 3600*1.1
  assert.equal(two.total, 3960 + 3960 + 220); // room + hostess + head (no food)
  const one = plan("1", [P("a", { floor: "1" })], menu, { hostess: 3 });
  assert.equal(one.hostess, 2574); // (6 default minimum + 3) * 260 * 1.1
});

test("over budget: nothing picked, flagged", () => {
  // 1 person, budget 1000: fixed cost 3960 + 220 = 4180 > 1000
  const r = plan("2", [P("a", { budget: 1000, dishes: ["F-a"] })], menu, { hours: 3, hostess: 0 });
  assert.equal(r.overBudget, true);
  assert.deepEqual(r.picked, []);
  assert.deepEqual(r.skipped.map((m) => m.id), ["F-a"]);
});

test("exactly at budget is allowed; one dollar less is not", () => {
  // 1 person on 1F: room 1980 + mandatory hostess 1716 + max(head 220, D 660) -> 4356
  const at = plan("1", [P("a", { floor: "1", budget: 4356, dishes: ["1-d"] })], menu, { ktv: true });
  assert.equal(at.total, 4356);
  assert.equal(at.picked.length, 1);
  const under = plan("1", [P("a", { floor: "1", budget: 4355, dishes: ["1-d"] })], menu, { ktv: true });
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

test("every participant counts on both floors, whatever floor they chose", () => {
  const ppl = [P("a", { floor: "2" }), P("b", { floor: "1" }), P("c", { floor: "any" }), P("d", { floor: null })];
  assert.equal(plan("2", ppl, menu, {}).n, 4);
  assert.equal(plan("1", ppl, menu, {}).n, 4);
});

test("room size follows the head count on both floors", () => {
  const group = (n) => Array.from({ length: n }, (_, k) => P("p" + k));
  for (const [n, f2, f1] of [[5, 1200, 600], [6, 1700, 600], [11, 2200, 800], [16, 3500, 800]]) {
    const g = group(n).map((p) => ({ ...p, hours: 1 }));
    assert.equal(plan("2", g, menu, {}).room, withFee(f2), `2F n=${n}`);
    assert.equal(plan("1", g, menu, { ktv: true }).room, withFee(f1), `1F n=${n}`); // 1F tiers apply once the KTV room is picked
  }
});

test("top 3 dish combos fit the budget median, ranked by votes then price", () => {
  // budgets 1000/2000/3000 -> median 2000 -> group budget 6000. 2F, 3h: room 3960, head 660 (food offsets it).
  // total = 3960 + max(660, sum) <= 6000 -> sum <= 2040. X = 1320, A = 385, B = 220: every subset fits.
  const m = [...menu, { id: "F-x", floor: "all", kind: "food", name: "X", price: 1200 }];
  const ppl = [
    P("a", { budget: 1000, dishes: ["F-x", "F-a"] }),
    P("b", { budget: 2000, dishes: ["F-x", "F-a", "F-b"] }),
    P("c", { budget: 3000, dishes: ["F-x"] }),
  ];
  const r = plan("2", ppl, m, { hours: 3, hostess: 0 });
  assert.equal(r.cap, 2000);
  // votes X=3, A=2, B=1; X+A+B=6 votes (sum 1925) is best; then X+A (5, 1705); then X+B (4, 1540)
  assert.deepEqual(r.combos.map((c) => c.items.map((i) => i.id)), [["F-x", "F-a", "F-b"], ["F-x", "F-a"], ["F-x", "F-b"]]);
  assert.deepEqual(r.combos.map((c) => [c.votes, c.sum]), [[6, 1925], [5, 1705], [4, 1540]]);
  assert.deepEqual(r.combos.map((c) => c.total), [3960 + 1925, 3960 + 1705, 3960 + 1540]);
  assert.deepEqual(r.picked.map((i) => i.id), ["F-x", "F-a", "F-b"]);
  // tighten the budget: median 1000 -> 3000 total -> nothing fits above the fixed cost
  const tight = plan("2", ppl.map((p) => ({ ...p, budget: 1000 })), m, { hours: 3, hostess: 0 });
  assert.equal(tight.overBudget, true);
  assert.deepEqual(tight.combos, []);
});

test("topCombos equals a brute-force search on small random sets and is order-independent", () => {
  const rand = rng(77);
  for (let t = 0; t < 200; t++) {
    const k = 1 + Math.floor(rand() * 8);
    const items = Array.from({ length: k }, (_, i) => ({ id: "i" + i, votes: 1 + Math.floor(rand() * 4), line: 50 + Math.floor(rand() * 40) * 10 }));
    const limit = 100 + Math.floor(rand() * 600);
    const fits = (s) => s <= limit;
    const got = topCombos(items, fits, 3).map((c) => [c.items.map((i) => i.id).join(), c.votes, c.sum]);
    const again = topCombos([...items].reverse(), fits, 3).map((c) => [c.items.map((i) => i.id).join(), c.votes, c.sum]);
    assert.deepEqual(got, again, `order ${t}`);
    const order = [...items].sort((a, b) => b.votes - a.votes || a.line - b.line || a.id.localeCompare(b.id));
    const all = [];
    for (let mask = 1; mask < 1 << k; mask++) {
      const sel = order.filter((_, i) => mask & (1 << i));
      const sum = sel.reduce((s, i) => s + i.line, 0);
      if (fits(sum)) all.push([sel.map((i) => i.id).join(), sel.reduce((s, i) => s + i.votes, 0), sum]);
    }
    all.sort((a, b) => b[1] - a[1] || a[2] - b[2] || a[0].localeCompare(b[0]));
    assert.deepEqual(got, all.slice(0, 3), `brute ${t}`);
  }
});

test("votes for a drink on the other floor are ignored", () => {
  const r = plan("2", [P("a", { dishes: ["1-d"] })], menu, {});
  assert.deepEqual(r.picked, []);
  assert.deepEqual(r.skipped, []);
});

test("food is shared: the same dish is priced and counted on both floors; drinks stay per floor", () => {
  const ppl = [P("a", { floor: "any", dishes: ["F-b", "2-c", "1-d"] })];
  const two = plan("2", ppl, menu, { hours: 1, hostess: 0 });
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

test("invariants hold for 600 random groups on the real menu", () => {
  const rand = rng(20261218);
  const int = (a, b) => a + Math.floor(rand() * (b - a + 1)); // 600 (not 3000): the combo search made each case ~5x slower
  for (let i = 0; i < 600; i++) {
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
    // 4. up to 3 combos, each within budget, best (weighted score, then cheaper) first; picked is the first
    assert.ok(r.combos.length <= 3, tag);
    r.combos.forEach((c) => assert.ok(c.total <= r.cap * r.n, `${tag} combo over budget`));
    for (let k = 1; k < r.combos.length; k++) {
      const [x, y] = [r.combos[k - 1], r.combos[k]];
      assert.ok(x.score > y.score || (x.score === y.score && x.sum <= y.sum), `${tag} combo order`);
    }
    assert.deepEqual(r.picked, r.combos[0]?.items || [], tag);
    // 5. picked + skipped = exactly the dishes somebody voted for, no duplicates, votes > 0
    const voted = new Set(ppl.flatMap((p) => p.dishes));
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
test("topSlots: fewest blocked, then most hearts, then earliest date and slot time", () => {
  const a = P("a", { offDates: { "2027-01-02": ["eve"] } });
  const b = P("b", { prefDates: ["2027-01-03"] });
  const rows = availability([a, b], ["2027-01-02", "2027-01-03"]);
  assert.deepEqual(
    topSlots(rows, [a, b], 5).map((x) => [x.date, x.slot, x.hearts]),
    [["2027-01-03", "noon", 1], ["2027-01-03", "early", 1], ["2027-01-03", "eve", 1], ["2027-01-02", "noon", 0], ["2027-01-02", "early", 0]],
  );
  assert.deepEqual(topSlots(rows, [a, b], 6).at(-1).blocked, ["a"]); // the only blocked slot comes last
});

test("topSlots: attendance comes first; hearts only break ties between equal attendance", () => {
  const a = P("a", { offDates: { "2027-01-02": ["eve"] } });
  const b = P("b", { prefDates: ["2027-01-02"] });
  const c = P("c", { prefDates: ["2027-01-02"] });
  const rows = availability([a, b, c], ["2027-01-02", "2027-01-03"]);
  const top = topSlots(rows, [a, b, c], 6);
  const eve = top.find((x) => x.date === "2027-01-02" && x.slot === "eve");
  assert.equal(eve.attendees, 2);
  // Hearts do NOT lift a slot where someone cannot come above a slot where everyone can.
  assert.ok(top.indexOf(eve) > top.findIndex((x) => x.date === "2027-01-03"), "full attendance beats hearts");
  // Among full-attendance slots the hearted day (01-02 noon/early) leads.
  assert.deepEqual(top.slice(0, 2).map((x) => [x.date, x.attendees]), [["2027-01-02", 3], ["2027-01-02", 3]]);
});

test("menu: corkage fees are 2F drink items, listed at the official price and never halved by early entry", () => {
  const cork = Object.fromEntries(MENU.filter((m) => m.cat === "自帶酒開瓶費").map((m) => [m.id, m]));
  assert.deepEqual(["2-0805", "2-0806", "2-0807"].map((id) => [cork[id].price, cork[id].floor, cork[id].kind]), [[1000, "2", "drink"], [500, "2", "drink"], [30, "2", "drink"]]);
  const r = plan("2", [P("a", { early: true, dishes: ["2-0805"] })], MENU, { early: true });
  assert.equal(r.picked[0].line, withFee(1000));
});

test("rankPlans: early plan needs at least one acceptor, and earlyCount is reported", () => {
  const none = rankPlans([P("a"), P("b")], menu, { hostess: 0 });
  assert.ok(none.every((x) => !x.early));
  const some = rankPlans([P("a", { early: true }), P("b")], menu, { hostess: 0 });
  assert.equal(some.filter((x) => x.early).length, 2);
  assert.ok(some.every((x) => x.earlyCount === 1));
});

test("rankPlans: both floors always listed from all 3 people, cheapest share first", () => {
  // n=3 everywhere (floor choice is irrelevant); head 600 -> 660.
  // 2F early: room 1200*1*1.1=1320 + 660 = 1980 -> 660 each.
  // 1F: room 600*3*1.1=1980 + head 660 + mandatory hostess 1716 = 4356 -> 1452 each.
  // 2F late: 3960 + 660 = 4620 -> 1540 each.
  const people = [P("a", { budget: 99999 }), P("b", { budget: 99999 }), P("c", { floor: "1", budget: 99999 })];
  const r = rankPlans(people, menu, { hours: 3, early: false, hostess: 0, ktv: true }).filter((x) => !x.noon);
  // nobody accepted 20:00-before entry -> no early plans are listed at all
  assert.deepEqual(r.map((x) => [x.floor, x.early, x.total, x.perPerson]), [["1", false, 4356, 1452], ["2", false, 4620, 1540]]);
  assert.ok(r.every((x) => x.n === 3));
  // one person accepts -> both floors' early plans appear (1F early: food-only discount, no dishes picked so same total)
  const withEarly = rankPlans([{ ...people[0], early: true }, people[1], people[2]], menu, { hostess: 0, ktv: true }).filter((x) => !x.noon);
  const key = (x) => `${x.floor}${x.early ? "e" : "l"}:${x.total}:${x.perPerson}:${x.earlyCount}`;
  assert.deepEqual(withEarly.map(key).sort(), ["1e:4356:1452:1", "1l:4356:1452:1", "2e:1980:660:1", "2l:4620:1540:1"]);
  assert.equal(withEarly[0].floor + withEarly[0].early, "2true");
  // even when everybody chose 1F, the 2F plans are still listed (and vice versa)
  const all1 = rankPlans([P("a", { floor: "1" }), P("b", { floor: "1" })], menu, { hours: 3, hostess: 0 });
  assert.deepEqual([...new Set(all1.map((x) => x.floor))].sort(), ["1", "2"]);
  assert.deepEqual(rankPlans([], menu, { hours: 3, hostess: 0 }), []);
});

test("pickTop: floors with votes get at least 3 of the 5 cards", () => {
  const mk = (floor, floorVotes, score) => ({ floor, floorVotes, score });
  // 2F outscores 1F everywhere, but only 1F was voted for -> 1F must still fill 3 slots
  const list = [mk("2", 0, 9), mk("2", 0, 8), mk("2", 0, 7), mk("2", 0, 6), mk("1", 2, 5), mk("1", 2, 4), mk("1", 2, 3)];
  const r = pickTop(list, 5);
  assert.equal(r.filter((p) => p.floor === "1").length, 3);
  assert.deepEqual(r.map((p) => p.score), [9, 8, 5, 4, 3]); // best-first order preserved
  // nobody voted a floor -> plain score order
  assert.deepEqual(pickTop(list.map((p) => ({ ...p, floorVotes: 0 })), 5).map((p) => p.score), [9, 8, 7, 6, 5]);
  // end to end: floor votes lift the voted floor's plans into the Top 5
  const ppl = [P("a", { floor: "1", budget: 99999 }), P("b", { floor: "1", budget: 99999 })];
  const t = topPlans(ppl, menu, { hours: 3, hostess: 0 }, 99);
  assert.ok(pickTop(t, 5).filter((p) => p.floor === "1").length >= Math.min(3, t.filter((p) => p.floor === "1").length));
});

test("multi-user: results do not depend on the order people submitted, and a changed answer replaces the old one", () => {
  const base = Array.from({ length: 8 }, (_, k) =>
    P("u" + k, { floor: k % 2 ? "1" : "2", budget: 1500 + k * 500, early: k % 3 === 0, dishes: k % 2 ? ["F-a", "1-d"] : ["F-b", "2-c", "F-a"] }),
  );
  const run = (ppl) => JSON.stringify(rankPlans(ppl, menu, { hours: 3, hostess: 1 }));
  assert.equal(run(base), run([...base].reverse()));
  // user u3 re-submits with a new budget: only that person's data changes, the head count stays 8
  const byNick = new Map(base.map((p) => [p.nick, p]));
  byNick.set("u3", { ...byNick.get("u3"), budget: 9000 });
  const after = rankPlans([...byNick.values()], menu, { hours: 3, hostess: 1 });
  assert.ok(after.every((x) => x.n === 8));
  assert.notEqual(run(base), JSON.stringify(after));
});

test("slotWindow: runs into later slots only while nobody is blocked there", () => {
  const free = availability([P("a")], ["2027-01-10"])[0];
  const busy = availability([P("a", { offDates: { "2027-01-10": ["eve"] } })], ["2027-01-10"])[0];
  assert.deepEqual(slotWindow("early", 3, free), { start: 18, end: 21 });
  assert.deepEqual(slotWindow("early", 3, busy), { start: 18, end: 20 });
  assert.deepEqual(slotWindow("eve", 3, free), { start: 20, end: 23 });
});

test("upcoming: drops dates before today", () => {
  assert.deepEqual(upcoming(["2027-01-02", "2027-01-03", "2027-01-04"], "2027-01-03"), ["2027-01-03", "2027-01-04"]);
});

test("topSlots: beforeHour 20 keeps only noon and early slots", () => {
  const a = { nick: "a", offWeek: {}, offDates: { "2027-01-08": ["noon", "early"] } };
  const rows = availability([a], ["2027-01-08", "2027-01-09"]);
  assert.ok(topSlots(rows, [a], 6).some((x) => x.slot === "eve"));
  const early = topSlots(rows, [a], 6, 20);
  assert.equal(early.length, 4);
  assert.ok(early.every((x) => x.slot !== "eve"));
  assert.equal(early[0].date, "2027-01-09"); // a is blocked 1/8 before 20:00, so 1/9 wins
});

// ---------- 金三寶 (signature dishes) ----------
test("金三寶 ids are exactly 炸雞腿, 炸水餃, 酸辣湯 in the real menu", () => {
  const names = [...SIGNATURE_IDS].map((id) => MENU.find((m) => m.id === id)?.name).sort();
  assert.deepEqual(names, ["炸水餃", "炸雞腿", "酸辣湯"]);
});

test("金三寶: a signature dish beats a plain dish with the same votes, real votes unchanged", () => {
  const items = [
    { id: "F-0001", votes: 2, line: 100 }, // plain and cheaper
    { id: "F-0665", votes: 2, line: 400 }, // 炸雞腿
  ];
  const [best] = topCombos(items, (s) => s <= 400, 3);
  assert.deepEqual(best.items.map((m) => m.id), ["F-0665"]); // equal votes: weight 2.5 > 2
  assert.equal(best.votes, 2);
});

test("金三寶: the bonus is half a vote, so one extra real vote still wins", () => {
  const items = [
    { id: "F-0001", votes: 3, line: 400 },
    { id: "F-0542", votes: 2, line: 400 }, // 酸辣湯: 2.5 < 3
  ];
  const [best] = topCombos(items, (s) => s <= 400, 3);
  assert.deepEqual(best.items.map((m) => m.id), ["F-0001"]);
});

// ---------- fee detail and who cannot come ----------
test("plan exposes the hourly room rate and hostess units for the fee table", () => {
  const r = plan("2", [P("a"), P("b"), P("c")], menu, { hours: 3, hostess: 1 });
  assert.equal(r.roomRate, 1200); // 2F, up to 5 heads
  assert.equal(r.hostessUnits, 1);
  const r1 = plan("1", [P("a"), P("b")], menu, { hours: 3, hostess: 0, ktv: true });
  assert.equal(r1.roomRate, 600); // 1F, up to 10 heads
  assert.equal(r1.hostessUnits, 6); // 1F default minimum is 6 units (1 hour), unconfirmed
});

test("topSlots: notEarly lists who refuses pre-20:00 entry, only on slots before 20:00 and not if already blocked", () => {
  const a = { nick: "a", early: true, offWeek: {}, offDates: {} };
  const b = { nick: "b", early: false, offWeek: {}, offDates: {} };
  const c = { nick: "c", early: false, offWeek: {}, offDates: { "2027-01-09": ["noon"] } };
  const rows = availability([a, b, c], ["2027-01-09"]);
  const s = topSlots(rows, [a, b, c], 6);
  const noon = s.find((x) => x.slot === "noon");
  const eve = s.find((x) => x.slot === "eve");
  assert.deepEqual(noon.notEarly, ["b"]); // c is blocked there, so not double-listed
  assert.deepEqual(noon.blocked, ["c"]);
  assert.deepEqual(eve.notEarly, []);
});

test("topPlans exposes the fixed-fee breakdown that sums to fixed", () => {
  const p = topPlans([P("a"), P("b")], menu, { hours: 3, hostess: 1 })[0];
  assert.equal(p.room + p.head + p.hostess, p.fixed);
  assert.equal(typeof p.hours, "number");
  assert.equal(typeof p.hostessUnits, "number");
});

test("service fee is itemised: raw rows + fee - credit == total, on every plan", () => {
  const people = [
    { nick: "A", budget: 800, dishes: ["F-0001", "2-0805", "1-0132"], early: true, extra: 0 },
    { nick: "B", budget: 900, dishes: ["A-0132"], early: true, extra: 1 },
  ];
  for (const floor of ["1", "2"]) for (const early of [false, true]) {
    const r = plan(floor, people, MENU, { early, hostess: 1 });
    const raw = r.roomRaw + r.headRaw + r.hostessRaw + r.foodRaw + r.drinkRaw;
    assert.equal(raw + r.fee - r.credit, r.total, `${floor}/${early}`);
  }
  for (const p of topPlans(people, MENU, { hostess: 1 }, 20)) {
    assert.equal(p.roomRaw + p.headRaw + p.hostessRaw + p.foodRaw + p.drinkRaw + p.fee - p.credit, p.total, p.label);
  }
});

test("old per-floor drink votes still count on the merged shared drink, once per person", () => {
  const P = (nick, dishes) => ({ nick, budget: 900, dishes, early: false, extra: 0 });
  const r = plan("2", [P("a", ["1-0132", "2-0132"]), P("b", ["1-0132"])], MENU, {});
  assert.equal(r.voted.find((m) => m.id === "A-0132").votes, 2);
});

// 2026-12-19: half price means the meal is FINISHED by 20:00, not merely entered before it.
test("early bird = finish by 20:00: slotWindow is capped at FINISH_BY, regular view is not", async () => {
  const { FINISH_BY, EARLY_LABEL } = await import("../core.js");
  assert.equal(FINISH_BY, 20);
  assert.equal(EARLY_LABEL, "20:00 前完食");
  const free = { slots: [{ id: "noon", blocked: [] }, { id: "early", blocked: [] }, { id: "eve", blocked: [] }] };
  assert.deepEqual(slotWindow("early", 3, free), { start: 18, end: 21 }); // regular view runs on
  assert.deepEqual(slotWindow("early", 3, free, FINISH_BY), { start: 18, end: 20 }); // early view stops at 20:00
  assert.deepEqual(slotWindow("noon", 3, free, FINISH_BY), { start: 13, end: 16 }); // already done before 20:00
});

test("no screen or doc still says half price depends on entering before 20:00", async () => {
  const fs = await import("node:fs");
  for (const f of ["app.js", "view.js", "index.html", "README.md", "core.js"]) {
    const src = fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /20:00 (前|後)入場/, `${f} still uses the entry-time wording`);
    assert.doesNotMatch(src, /EARLY_BEFORE/, `${f} still uses the old constant`);
  }
});

test("noon entry: no head fee, food stays full price, shown by rankPlans and topPlans", () => {
  const ppl = [P("a"), P("b")];
  const late = plan("2", ppl, menu, { hours: 3, early: false, hostess: 0 });
  const noon = plan("2", ppl, menu, { hours: 3, early: false, noon: true, hostess: 0 });
  assert.equal(noon.noon, true);
  assert.equal(noon.headRaw, 0);
  assert.equal(noon.early, false);
  assert.ok(late.headRaw > 0);
  assert.ok(rankPlans(ppl, menu, { hours: 3, hostess: 0 }).some((r) => r.noon));
  assert.ok(topPlans(ppl, menu, { hours: 3, hostess: 0 }, 99).some((r) => r.noon));
  // early wins when both flags are set (noon never half-price)
  assert.equal(plan("2", ppl, menu, { hours: 3, early: true, noon: true, hostess: 0 }).noon, false);
});

test("official notice: food starts at 15:00; 1F open tables have no room fee unless the KTV room is picked", () => {
  const ppl = [{ nick: "a", budget: 2000, hours: 3, dishes: [] }];
  assert.equal(plan("1", ppl, menu, { hours: 3, hostess: 0 }).room, 0);
  assert.equal(plan("1", ppl, menu, { hours: 3, ktv: true }).room, 1980);
  assert.equal(plan("2", ppl, menu, { hours: 3, ktv: true }).ktv, false); // ktv only means something on 1F
  assert.equal(FOOD_FROM, 15);
  assert.ok(NOON_LABEL.includes("15:00"));
});

test("attendeesOn: blocked slot drops a person; empty prefDates means open; listed prefDates must include the day", () => {
  const d = "2027-01-10";
  const a = { nick: "a", prefDates: [d] };
  const b = { nick: "b", prefDates: ["2027-01-17"] };
  const c = { nick: "c" };
  const e = { nick: "e", prefDates: [d], offDates: { [d]: [SLOTS[0].id] } };
  assert.deepEqual(attendeesOn([a, b, c, e], d).map((p) => p.nick), ["a", "c"]);
});

test("plan: cfg.heads overrides the head count for room/head fees; absent or invalid keeps the real count", () => {
  const ppl = [{ nick: "a", budget: 1500, hours: 3, early: false, floor: "2", dishes: [] }];
  const base = plan("2", ppl, MENU, {});
  const ten = plan("2", ppl, MENU, { heads: 10 });
  assert.equal(base.n, 1);
  assert.equal(ten.n, 10);
  assert.equal(plan("2", ppl, MENU, { heads: 0 }).n, 1);
  assert.equal(plan("2", ppl, MENU, { heads: "x" }).n, 1);
});

// ---------- 2F default hostess (official: 2F KTV adds 1 hostess for 1 鐘 by default) ----------
test("2F hostess: unset defaults to 1 鐘 (1800 x 1.1 = 1980); explicit 0 turns it off; 1F is unchanged", () => {
  const ppl = [P("a")];
  assert.equal(plan("2", ppl, menu, { hours: 3 }).hostess, 1980);
  assert.equal(plan("2", ppl, menu, { hours: 3, hostess: 1 }).hostess, 1980);
  assert.equal(plan("2", ppl, menu, { hours: 3, hostess: 0 }).hostess, 0);
  assert.equal(plan("2", ppl, menu, { hours: 3, hostess: 2 }).hostess, 3960);
  // 1F: mandatory 6 x 260 = 1560 x 1.1 = 1716 whether or not the default applies
  assert.equal(plan("1", ppl, menu, { hours: 3 }).hostess, 1716);
  assert.equal(hostessExtra("1", {}), 0);
  assert.equal(hostessExtra("2", {}), 1);
  assert.equal(hostessExtra("2", { hostess: null }), 1);
  assert.equal(hostessExtra("2", { hostess: 0 }), 0);
});

test("topSlots: the date most people can attend ranks first, even if the other date has more hearts", () => {
  const a = P("a", { prefDates: ["2027-01-10"] });
  const b = P("b", { prefDates: ["2027-01-10"] });
  const c = P("c", { prefDates: ["2027-01-11"], offDates: { "2027-01-10": ["noon"] } });
  const dates = ["2027-01-10", "2027-01-11"];
  const top = topSlots(availability([a, b, c], dates), [a, b, c], 5);
  assert.equal(top[0].date, "2027-01-10");
});
