import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MENU } from "../menu-data.js";
import { topPlans } from "../core.js";
import { top5Card, esc, planCard, validNick } from "../view.js";

const people = [{ nick: "a", budget: 1500, hours: 3, early: true, floor: "2", dishes: MENU.slice(0, 2).map((m) => m.id) }];

test("top5 card itemises the 10% service fee", () => {
  const p = topPlans(people, MENU, { hostess: 0 }, 5).find((x) => x.floor === "2");
  const html = top5Card(p, 0);
  assert.match(html, /服務費 10%/);
  assert.doesNotMatch(html, /最低節數待確認/);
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

test("validNick drops empty names but keeps 0", () => {
  assert.deepEqual(["", " ", "0", null, "小明", "A0"].filter(validNick), ["0", "小明", "A0"]);
});

test("runner-up combos are collapsed with a diff pill row and a full-menu toggle", () => {
  const it = (n) => ({ name: n, votes: 1, line: 100 });
  const base = { floor: "1", early: false, n: 2, cap: 500, earlyCount: 2, hours: 3, roomRate: 0, roomName: "座位", roomRaw: 0, headRaw: 0, hostessRaw: 0, hostessUnits: 0, fee: 0, credit: 0, total: 200, perPerson: 100, picked: [], skipped: [], voted: [], itemsSum: 0, head: 0 };
  const combos = [{ items: [it("A"), it("B")], votes: 3, total: 200, perPerson: 100 }, { items: ["A", "C", "D", "E", "F", "G", "H", "I"].map(it), votes: 2, total: 300, perPerson: 150 }];
  const html = planCard({ r: { ...base, combos }, l: null }, false);
  assert.match(html, /第 2 組/);
  assert.match(html, /展開完整菜單（8 項）/);
  assert.match(html, /差異/);
  // PR3: runner-ups sit inside one summary line that already shows each per-person figure
  assert.match(html, /<details class="combo-fold"><summary>其他高票組合（1 組[^<]*<small>第 2 組每人 150<\/small>/);
  assert.doesNotMatch(html, /<details class="dish-fold" open/);
  assert.equal((html.match(/<span class="tag">/g) || []).length, 6 + 8);
});

test("app.js counts each person's favourite date once", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(src, /new Set\(p\.prefDates \|\| \[\]\)\.forEach/);
});

test("app.js wiring: stored rows pass through normalizePerson", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(src, /people = rows\.filter\(\(r\) => r\.nick !== CONFIG_NICK\)\.map\(normalizePerson\)/);
});

test("top5Card folds dishes past 6, shows diff vs #1, marks credit, lines sum to total", () => {
  const dishes = MENU.slice(0, 10).map((m) => m.id);
  const people = [{ nick: "a", budget: 3000, hours: 3, early: true, floor: "2", dishes }];
  const plans = topPlans(people, MENU, { hostess: 0 }, 99).slice(0, 5);
  assert.ok(plans.length > 1);
  const big = plans.find((p) => p.items.length > 6);
  assert.ok(big, "need a plan with more than 6 dishes");
  const html = top5Card(big, 1, plans);
  const [before, after] = html.split('<details class="dish-fold">');
  assert.equal(before.split('<span class="tag">').length - 1, 6, "collapsed preview = 6 flat pills");
  assert.doesNotMatch(before, /cat-name/, "no category headings in the preview");
  const cats = [...after.matchAll(/class="cat-name">([^<]+)</g)].map((x) => x[1]);
  assert.ok(cats.length > 0);
  assert.equal(new Set(cats).size, cats.length, "each category heading appears once");
  assert.equal(after.split('<span class="tag">').length - 1, big.items.length, "expanded menu lists every dish");
  assert.ok(html.includes(`+${big.items.length - 6} 道 • 展開完整菜單`));
  assert.match(top5Card(plans[1], 1, plans), /class="top-diff" title="[^"]*">與 #1：/);
  assert.doesNotMatch(top5Card(plans[0], 0, plans), /top-diff/);
  assert.match(html, /fee-sep/);
  for (const p of plans) {
    assert.equal(p.roomRaw + p.headRaw + p.hostessRaw + p.foodRaw + p.drinkRaw + p.fee - (p.credit || 0), p.total);
    if (p.credit) assert.match(top5Card(p, 0, plans), /credit-pill">−/);
  }
});

test("top5Card marks 0-yuan fee rows so mobile CSS can hide them; real fees stay visible", () => {
  const people = [{ nick: "a", budget: 3000, hours: 3, early: true, floor: "2", dishes: MENU.slice(0, 4).map((m) => m.id) }];
  const p = topPlans(people, MENU, { hostess: 0 }, 5).find((x) => x.floor === "2");
  const html = top5Card(p, 0);
  assert.match(html, /<tr class="zero"><td>公關/);
  assert.doesNotMatch(html, /<tr class="zero"><td>餐點/);
  assert.match(readFileSync(new URL("../style.css", import.meta.url), "utf8"), /top-card tr\.zero \{ display: none; \}/);
});

test("planCard: 1F shows open table (no room fee) unless KTV room is on", () => {
  const base = { floor: "1", early: false, n: 2, cap: 500, earlyCount: 2, hours: 3, roomRate: 600, roomName: "1F KTV 包廂", roomRaw: 0, headRaw: 0, hostessRaw: 0, hostessUnits: 0, fee: 0, credit: 0, total: 200, perPerson: 100, picked: [], skipped: [], voted: [], itemsSum: 0, head: 0, combos: [] };
  assert.match(planCard({ r: { ...base, ktv: false }, l: null }, false), /開放桌（2 人）不收包廂費/);
  assert.doesNotMatch(planCard({ r: { ...base, ktv: true, roomRaw: 1800 }, l: null }, false), /不收包廂費/);
});

test("app.js wiring: 1F KTV toggle is UI-only and reaches both plan sources", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(src, /ktv: ktv1/);
  assert.match(src, /ktv: top5Cfg\.ktv/);
  assert.doesNotMatch(src, /store\.save\([^)]*ktv/);
});

test("Top 5 typed headcount: a number input feeds plan heads and stays UI-only", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(src, /id="top5Heads"/);
  assert.match(src, /heads: typedN/);
  assert.doesNotMatch(src, /data-top-date/);
  assert.doesNotMatch(src, /store\.save\([^)]*top5Cfg\.heads/);
});

test("app wires the Top 5 dish-count input to topPlans", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(src, /id="top5Dishes"/);
  assert.match(src, /dishes: top5Cfg\.dishes/);
  assert.match(src, /top5Cfg\.dishes\s*=/);
});

test("top5Card shows 'N 道（目標 K）' only when a dish-count target is set", () => {
  const ppl = [{ nick: "a", floor: "2", budget: 6000, dishes: ["F-ro"], offDates: {}, offWeek: {} }];
  const withK = topPlans(ppl, MENU, { hours: 3, hostess: 0, dishes: 2 }, 99)[0];
  assert.match(top5Card(withK, 0), /目標 2）/);
  const noK = topPlans(ppl, MENU, { hours: 3, hostess: 0 }, 99)[0];
  assert.doesNotMatch(top5Card(noK, 0), /目標/);
});
