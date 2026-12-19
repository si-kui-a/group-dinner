import test from "node:test";
import assert from "node:assert/strict";
import { MENU } from "../menu-data.js";
import { topPlans } from "../core.js";
import { top5Card, esc, planCard } from "../view.js";

const people = [{ nick: "a", budget: 1500, hours: 3, early: true, floor: "2", dishes: MENU.slice(0, 2).map((m) => m.id) }];

test("top5 card itemises the 10% service fee and flags 2F minimum as unconfirmed", () => {
  const p = topPlans(people, MENU, { hostess: 0 }, 5).find((x) => x.floor === "2");
  const html = top5Card(p, 0);
  assert.match(html, /服務費 10%/);
  assert.match(html, /最低節數待確認/);
});

test("esc escapes markup", () => assert.equal(esc('<a href="x">'), "&lt;a href=&quot;x&quot;&gt;"));

test("plan card folds dishes beyond the first 5 and keeps hostess notes out of the main row", () => {
  const dish = (i, o = {}) => ({ name: `D${i}`, votes: 9 - i, line: 100, ...o });
  const mk = (n, skipped = []) => ({ r: { floor: "1", early: false, n: 4, cap: 500, earlyCount: 4, hours: 3, roomRate: 0, roomName: "座位", roomRaw: 0, headRaw: 880, hostessRaw: 1560, hostessUnits: 6, fee: 10, credit: 0, total: 100, perPerson: 25, creditable: true, head: 800, itemsSum: 0, combos: [], skipped, voted: [], picked: Array.from({ length: n }, (_, i) => dish(i)) }, l: null });
  const html = planCard(mk(7, [dish(8)]), false);
  assert.equal((html.match(/class="dish-row/g) || []).length, 8);
  assert.match(html, /其餘 3 項餐點/);
  assert.match(html, /<details class="fee-note">/);
  assert.equal(planCard(mk(5), false).includes("dish-fold"), false);
});
