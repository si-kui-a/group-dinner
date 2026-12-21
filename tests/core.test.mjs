import test from "node:test";
import assert from "node:assert/strict";
import { median, withFee, plan, availability, commonDays, topSlots, dateRange, isBlocked, offSummary, heads, headCount, MAX_EXTRA, topPlans, planTotal, budgetLow } from "../core.js";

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
  const r = plan("2", ppl, menu, { hours: 3, hostess: 0 });
  assert.equal(r.total, r.room + r.hostess + Math.max(r.head, r.itemsSum));
  assert.ok(r.perPerson * r.n >= r.total);
  assert.equal(r.picked[0].id, "F-a"); // most votes first
});

test("budget cap stops picking; skipped are reported", () => {
  // 1 person: room 3x1200 with fee = 3960; B (220 w/ fee) fits under 4300, A (385) then does not
  const ppl = [P("a", { budget: 4300, dishes: ["F-a", "F-b"] })];
  const r = plan("2", ppl, menu, { hours: 3, hostess: 0 });
  assert.ok(r.total <= 4300);
  assert.deepEqual(r.picked.map((m) => m.id), ["F-b"]);
  assert.deepEqual(r.skipped.map((m) => m.id), ["F-a"]);
});

test("early bird: 1h room, food half price", () => {
  const r = plan("2", [P("a", { dishes: ["F-a"] })], menu, { early: true, hours: 3, hostess: 0 });
  assert.equal(r.hours, 1);
  assert.equal(r.picked[0].line, withFee(175));
});

test("1F head fee is creditable", () => {
  const r = plan("1", [P("a", { floor: "1", budget: 5000, dishes: ["1-d"] })], menu, {});
  assert.equal(r.total, r.room + r.hostess + Math.max(r.head, r.itemsSum));
  assert.equal(r.hostess, 1716); // 1F always includes the default minimum of 6 units (6 x 260 + 10%)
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
  const r = plan("2", ppl, menu, { hours: 3, hostess: 0 });
  assert.equal(r.n, 4);
  assert.equal(r.earlyCount, 3);
  assert.equal(r.picked[0].id, "F-b"); // 3 heads vs 1
});

test("companions weight the budget median", () => {
  const ppl = [P("a", { budget: 1000, extra: 2 }), P("b", { budget: 9000 })];
  const r = plan("2", ppl, menu, { hours: 3, hostess: 0 });
  assert.equal(r.n, 4);
  assert.equal(r.cap, 1000); // sorted [1000,1000,1000,9000] -> median 1000
});

test("topPlans: <=5, sorted by score, totals follow planTotal", () => {
  const ppl = [P("a", { early: true, budget: 3000, dishes: ["F-a", "F-b", "2-c"] }), P("b", { early: true, budget: 3200, dishes: ["F-a", "1-d"] })];
  const t = topPlans(ppl, menu, { hours: 3, hostess: 0 });
  assert.ok(t.length > 0 && t.length <= 5);
  for (let i = 1; i < t.length; i++) assert.ok(t[i - 1].score >= t[i].score);
  for (const p of t) {
    const r = plan(p.floor, ppl, menu, { hours: 3, hostess: 0, early: p.early, noon: p.noon });
    assert.equal(p.total, planTotal(r, p.sum));
    assert.equal(p.fixed, r.room + r.hostess + r.head);
    assert.equal(p.foodSum + p.drinkSum, p.sum); // food and drinks both counted in every plan
    assert.ok(p.perPerson * p.n >= p.total);
  }
});

test("topPlans: status classes, none without budget, early skipped without acceptors", () => {
  const rich = topPlans([P("a", { early: true, budget: 99999, dishes: ["F-a"] })], menu, { hours: 3, hostess: 0 });
  assert.ok(rich.every((p) => p.status === "ok"));
  const poor = topPlans([P("a", { early: true, budget: 100, dishes: ["F-a"] })], menu, { hours: 3, hostess: 0 });
  assert.ok(poor.every((p) => p.status === "over" && p.over > 0));
  const nobudget = topPlans([P("a", { early: true, budget: 0, dishes: ["F-a"] })], menu, { hours: 3, hostess: 0 });
  assert.ok(nobudget.every((p) => p.status === "none"));
  const late = topPlans([P("a", { early: false, budget: 5000, dishes: ["F-a"] })], menu, { hours: 3, hostess: 0 });
  assert.ok(late.every((p) => !p.early));
});

test("topPlans: most-wanted fill keeps the all-vote dish; balanced variant swaps a tied dish for a missing course", () => {
  const m = [
    { id: "F-c", floor: "all", kind: "food", cat: "x", name: "common", price: 1000 },
    { id: "F-x", floor: "all", kind: "food", cat: "x", name: "same course", price: 1000 },
    { id: "G-soup", floor: "all", kind: "food", cat: "風味湯品", name: "soup", price: 1000 },
  ];
  // 3 heads, 2F: fixed 3960 + items; budget 3 x 1900 = 5700, upper bound 6555 -> room for exactly two 1100 lines
  const ppl = [P("a", { budget: 1900, dishes: ["F-c", "F-x", "G-soup"] }), P("b", { budget: 1900, dishes: ["F-c", "F-x", "G-soup"] }), P("c", { budget: 1900, dishes: ["F-c"] })];
  const t = topPlans(ppl, m, { hours: 3, hostess: 0 }, 99).filter((p) => p.floor === "2" && !p.early);
  const plain = t.find((p) => p.label === "最多人想吃");
  const bal = t.find((p) => p.label === "最多人想吃（均衡）");
  assert.deepEqual(plain.items.map((x) => x.id), ["F-c", "F-x"]);
  assert.deepEqual(bal.items.map((x) => x.id), ["F-c", "G-soup"]);
  assert.equal(bal.unanimous, 1);
  assert.equal(bal.agree, (3 + 2) / (2 * 3));
  assert.ok(bal.balance > plain.balance && bal.score > plain.score); // equal votes -> balance decides
  assert.ok(t.every((p) => p.items.length === 0 || p.items.some((x) => x.id === "F-c") || p.agree < 1)); // sanity
});

test("topPlans: nobody -> []; no dish votes -> fixed fees only", () => {
  assert.deepEqual(topPlans([], menu, {}), []);
  const t = topPlans([P("a", { budget: 5000 })], menu, { hours: 3, hostess: 0 });
  assert.ok(t.length > 0 && t.every((p) => p.items.length === 0 && p.sum === 0));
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

test("topSlots: equal score -> day with more open slots wins, slots in time order", () => {
  const ppl = [P("a", { offDates: { "2027-01-08": ["noon", "early"] } }), P("b"), P("c")];
  const top = topSlots(availability(ppl, ["2027-01-08", "2027-01-10"]), ppl, 4);
  assert.deepEqual(top.map((x) => `${x.date} ${x.slot}`), ["2027-01-10 noon", "2027-01-10 early", "2027-01-10 eve", "2027-01-08 eve"]);
});

test("topSlots: blocked companions weigh by heads on ties", () => {
  const ppl = [P("a", { extra: 2, offDates: { "2027-01-08": ["eve"] } }), P("b", { offDates: { "2027-01-09": ["eve"] } })];
  const top = topSlots(availability(ppl, ["2027-01-08", "2027-01-09"]), ppl, 6);
  assert.equal(top.at(-1).date, "2027-01-08");
  assert.equal(top.at(-1).slot, "eve");
});

test("topSlots: lostHeads counts companions of blocked people", () => {
  const ppl = [P("a", { extra: 2, offDates: { "2027-01-08": ["eve"] } }), P("b")];
  const x = topSlots(availability(ppl, ["2027-01-08"]), ppl, 3).find((s) => s.slot === "eve");
  assert.equal(x.lostHeads, 3);
  assert.equal(x.blocked.length, 1);
});

test("offSummary counts days with any cannot-slot; unmarked days are free", () => {
  const dates = ["2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05"];
  assert.deepEqual(offSummary({ offDates: {}, offWeek: {} }, dates), { marked: 0, free: 4 });
  // 1/3 has an empty list (clicked but nothing marked) -> still free
  const p = { offDates: { "2027-01-02": ["noon"], "2027-01-03": [] }, offWeek: {} };
  assert.deepEqual(offSummary(p, dates), { marked: 1, free: 3 });
  // weekly mark on Tuesday (1/5/2027 is a Tuesday)
  assert.deepEqual(offSummary({ offDates: {}, offWeek: { 2: ["eve"] } }, dates), { marked: 1, free: 3 });
});

test("budgetLow warns only for a positive budget under the hint floor", () => {
  assert.equal(budgetLow(50), true);
  assert.equal(budgetLow(99), true);
  assert.equal(budgetLow(100), false);
  assert.equal(budgetLow(null), false);
  assert.equal(budgetLow(0), false);
});

test("topPlans dish-count target: off by default, trims to K, tops up with unvoted dishes", () => {
  const ppl = [P("a", { dishes: ["F-a", "F-b"] }), P("b", { dishes: ["F-a"] })];
  const cfg = { hours: 3, hostess: 0 };
  // No target typed: nothing changes and no card carries a target.
  assert.ok(topPlans(ppl, menu, cfg, 99).every((p) => p.want === 0));
  // K=1: every card holds at most 1 dish, and the kept dish is the most-voted one.
  const one = topPlans(ppl, menu, { ...cfg, dishes: 1 }, 99).filter((p) => p.floor === "2");
  assert.ok(one.length > 0 && one.every((p) => p.items.length === 1 && p.want === 1));
  assert.ok(one.filter((p) => p.label === "最多人想吃").every((p) => p.items[0].id === "F-a"));
  // K=3 with only 2 voted dishes: topped up by an unvoted one (2F drink C), 3 items on a card within budget.
  const three = topPlans(ppl, menu, { ...cfg, dishes: 3 }, 99).filter((p) => p.floor === "2" && p.status === "ok");
  assert.ok(three.some((p) => p.items.length === 3 && p.items.some((m) => m.id === "2-c" && m.votes === 0)));
  // Totals still follow planTotal after trimming / topping up.
  for (const p of three) {
    const r = plan(p.floor, ppl, menu, { ...cfg, early: p.early, noon: p.noon });
    assert.equal(p.total, planTotal(r, p.sum));
  }
});

test("topPlans: a sub-group honours typed heads and dish target (Top 5 works for every audience)", () => {
  const all = [P("a", { early: true, dishes: ["F-a", "F-b"] }), P("b", { early: true, dishes: ["F-a"] }), P("c", { early: true, dishes: ["2-c"] })];
  const group = all.slice(0, 2);
  const base = topPlans(group, menu, { hours: 3, hostess: 0 }, 99).filter((p) => p.floor === "2");
  const typed = topPlans(group, menu, { hours: 3, hostess: 0, heads: 5, dishes: 2 }, 99).filter((p) => p.floor === "2");
  assert.ok(base.length && typed.length);
  assert.ok(base.every((p) => p.n === 2));
  assert.ok(typed.every((p) => p.n === 5));
});
