import { test } from "node:test";
import assert from "node:assert/strict";
import { dayOffGroups, normalizePerson, splitTwoGroups } from "../core.js";
import { calendarHtml, calendarDetail, calTier } from "../view.js";

const ALL = ["noon", "early", "eve"];
const people = [
  normalizePerson({ nick: "整天", offDates: { "2027-01-05": ALL } }),
  normalizePerson({ nick: "傍晚前", offDates: { "2027-01-05": ["early"] } }),
  normalizePerson({ nick: "晚場", offDates: { "2027-01-05": ["eve"] } }),
  normalizePerson({ nick: "零", extra: 1, offWeek: { 2: ALL } }), // 2027-01-05 is a Tuesday
];

test("dayOffGroups splits whole-day / before-20 / after-20 and counts heads", () => {
  const g = dayOffGroups(people, "2027-01-05");
  assert.deepEqual(g.off, ["整天", "零"]);
  assert.equal(g.offN, 3);
  assert.deepEqual(g.early, ["傍晚前"]);
  assert.deepEqual(g.late, ["晚場"]);
  assert.equal(dayOffGroups(people, "2027-01-06").offN, 0);
});

test("calendarHtml shows counts, marks the picked date, heart badge and Top 5 rank", () => {
  const html = calendarHtml(["2027-01-05", "2027-01-06"], (d) => dayOffGroups(people, d), "2027-01-05", undefined, { total: 5, hearts: { "2027-01-05": 4 }, rank: { "2027-01-05": 1 } });
  assert.match(html, /data-cal="2027-01-05" aria-pressed="true"/);
  assert.match(html, /不行 3/);
  assert.match(html, /皆可/);
  assert.match(html, /<i class="cal-heart"[^>]*>♡ 4<\/i>/);
  assert.match(html, /<i class="cal-rank" aria-label="第 1 名">№1<\/i>/);
  assert.equal((html.match(/cal-rank/g) || []).length, 1);
});

test("calendarDetail lists names per group; calTier tints by share out", () => {
  const html = calendarDetail("2027-01-05", dayOffGroups(people, "2027-01-05"), (n) => n);
  assert.match(html, /整天不行<\/b>：<span class="nm nm-off">整天<\/span><span class="nm nm-off">零<\/span>/);
  assert.match(calendarDetail("", {}, (n) => n), /點日期/);
  assert.equal(calTier({ offN: 0, earlyN: 0 }, 10), "t0");
  assert.equal(calTier({ offN: 2, earlyN: 0 }, 10), "t1");
  assert.equal(calTier({ offN: 6, earlyN: 0 }, 10), "t3");
});

const D = "2027-01-05";
const only = (nick, free) => normalizePerson({ nick, offDates: { [D]: ALL.filter((s) => s !== free) } });

test("splitTwoGroups splits into two groups with their own common ranges", () => {
  const r = splitTwoGroups([only("甲", "noon"), only("乙", "noon"), only("丙", "eve"), only("丁", "eve")], [D]);
  assert.equal(r.groups.length, 2);
  const [a, b] = r.groups;
  assert.deepEqual(a.nicks, ["甲", "乙"]);
  assert.deepEqual(a.days, [{ date: D, ranges: [[13, 18]], hearts: 0 }]);
  assert.deepEqual(b.nicks, ["丙", "丁"]);
  assert.deepEqual(b.days, [{ date: D, ranges: [[20, 23]], hearts: 0 }]);
  assert.deepEqual(r.leftOut, []);
});

test("splitTwoGroups lists people with no free slot and refuses tiny or huge pools", () => {
  const r = splitTwoGroups([only("甲", "noon"), only("乙", "eve"), normalizePerson({ nick: "全不行", offDates: { [D]: ALL } })], [D]);
  assert.deepEqual(r.leftOut, ["全不行"]);
  assert.equal(r.groups.length, 2);
  assert.equal(splitTwoGroups([only("甲", "noon")], [D]), null);
  const many = Array.from({ length: 19 }, (_, i) => only(`p${i}`, "noon"));
  assert.equal(splitTwoGroups(many, [D]), null);
});

test("results show the split box and no longer the date-first block", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(src, /class="split-box"/);
  assert.doesNotMatch(src, /date-first|最佳候選時段|pref-cap/);
});

// ---- organizer / hearts / evenness / pricing ----
const D2 = "2027-01-06";
const free = (nick, map, extra = {}) => normalizePerson({ nick, ...extra, offDates: Object.fromEntries([D, D2].map((d) => [d, ALL.filter((s) => !(map[d] || []).includes(s))])) });

test("splitTwoGroups puts the organizer in both groups", () => {
  const ppl = [free("Fina", { [D]: ["noon", "eve"] }), only("乙", "noon"), only("丙", "eve"), only("丁", "eve")];
  const r = splitTwoGroups(ppl, [D], { organizer: "fina" });
  assert.equal(r.organizer, "Fina");
  assert.equal(r.groups.length, 2);
  r.groups.forEach((g) => assert.equal(g.nicks[0], "Fina"));
  assert.deepEqual(r.groups.map((g) => g.heads), [2, 3]);
  assert.deepEqual(r.leftOut, []);
});

test("splitTwoGroups organizer edge cases: blocked, missing, unreachable person", () => {
  const ppl = [only("甲", "noon"), only("乙", "eve"), normalizePerson({ nick: "主", offDates: { [D]: ALL } })];
  const blocked = splitTwoGroups(ppl, [D], { organizer: "主" });
  assert.equal(blocked.organizerBlocked, true);
  assert.deepEqual(blocked.groups, []);
  const missing = splitTwoGroups(ppl.slice(0, 2), [D], { organizer: "不存在" });
  assert.equal(missing.organizerMissing, true);
  const mid = splitTwoGroups([free("主", { [D]: ["noon"] }), only("甲", "noon"), only("乙", "eve"), only("丙", "noon")], [D], { organizer: "主" });
  assert.deepEqual(mid.leftOut, ["乙"]);
});

test("splitTwoGroups prefers even groups and honours hearts", () => {
  const ppl = ["甲", "乙", "丙", "丁"].map((n, i) => only(n, i < 2 ? "noon" : "eve"));
  assert.deepEqual(splitTwoGroups(ppl, [D]).groups.map((g) => g.heads), [2, 2]);
  // two valid pairings on two days; hearts decide which day each group meets
  const h = [
    free("甲", { [D]: ["noon"], [D2]: ["noon"] }, { prefDates: [D2] }),
    free("乙", { [D]: ["noon"], [D2]: ["noon"] }, { prefDates: [D2] }),
    free("丙", { [D]: ["eve"], [D2]: ["eve"] }),
    free("丁", { [D]: ["eve"], [D2]: ["eve"] }),
  ];
  const r = splitTwoGroups(h, [D, D2]);
  assert.equal(r.groups[0].hearts, 2);
  assert.equal(r.groups[0].days.find((d) => d.date === D2).hearts, 2);
});

test("splitTwoGroups counts extra heads and refuses 3+ cliques", () => {
  const r = splitTwoGroups([only("甲", "noon"), normalizePerson({ nick: "乙", extra: 2, offDates: { [D]: ["early", "eve"] } }), only("丙", "eve"), only("丁", "eve")], [D]);
  assert.equal(r.groups.reduce((s, g) => s + g.heads, 0), 6);
  const three = splitTwoGroups([only("甲", "noon"), only("乙", "early"), only("丙", "eve")], [D]);
  assert.equal(three.relaxed, true); // nobody shares a slot: two single slots reach the most people instead
  assert.equal(three.groups.length, 2);
  assert.equal(three.leftOut.length, 1);
});

test("splitTwoGroups prices each group when a menu is given", async () => {
  const { MENU } = await import("../menu-data.js");
  const ppl = [only("甲", "noon"), only("乙", "noon"), only("丙", "eve"), only("丁", "eve")];
  const r = splitTwoGroups(ppl, [D], { menu: MENU, cfg: {} });
  assert.equal(r.groups.length, 2);
  const [a, b] = r.groups;
  assert.equal(a.plan.mode, "noon");
  assert.equal(b.plan.mode, "late");
  assert.ok(a.plan.perPerson > 0 && b.plan.perPerson > 0);
});

test("splitTwoGroups can repeat extra people in both groups, only when free together", () => {
  const ppl = [free("Fina", { [D]: ["noon", "eve"] }), free("戊", { [D]: ["noon", "eve"] }), only("乙", "noon"), only("丙", "eve"), only("丁", "eve")];
  const r = splitTwoGroups(ppl, [D], { organizer: "Fina", extras: ["戊"] });
  assert.deepEqual(r.shared, ["Fina", "戊"]);
  assert.deepEqual(r.extrasDropped, []);
  r.groups.forEach((g) => assert.deepEqual(g.nicks.slice(0, 2), ["Fina", "戊"]));
  assert.ok(r.candidates.includes("戊"));
  r.groups.forEach((g) => assert.ok(Array.isArray(g.slots) && g.slots.length));
});

test("splitTwoGroups drops an extra who shares no slot with the organizer", () => {
  const ppl = [only("Fina", "noon"), only("戊", "eve"), only("乙", "noon"), only("丙", "eve")];
  const r = splitTwoGroups(ppl, [D], { organizer: "Fina", extras: ["戊", "不存在"] });
  assert.deepEqual(r.shared, ["Fina"]);
  assert.deepEqual(r.extrasDropped, ["戊"]);
});

test("bestSplitDays clips ranges to the cheapest plan's window and keeps hearts first", async () => {
  const { bestSplitDays } = await import("../core.js");
  const days = [
    { date: "2027-01-05", ranges: [[13, 23]], hearts: 0 },
    { date: "2027-01-06", ranges: [[20, 23]], hearts: 0 },
    { date: "2027-01-07", ranges: [[13, 20]], hearts: 2 },
  ];
  const noon = bestSplitDays({ plan: { mode: "noon" }, days }, 2);
  assert.deepEqual(noon.map((d) => [d.date, d.ranges]), [["2027-01-07", [[13, 18]]], ["2027-01-05", [[13, 18]]]]);
  const early = bestSplitDays({ plan: { mode: "early" }, days }, 5);
  assert.deepEqual(early.map((d) => d.date), ["2027-01-07", "2027-01-05"]); // 01-06 has nothing before 20:00
  assert.equal(bestSplitDays({ days }, 5).length, 3);
});

test("each split group lists its own Top 5 plans, limited to its members and shared slots", async () => {
  const { groupTopPlans } = await import("../core.js");
  const { MENU } = await import("../menu-data.js");
  const mk = (nick, free, dishes) => normalizePerson({ nick, budget: 1500, hours: 3, floor: "2", dishes, offDates: { [D]: ALL.filter((s) => s !== free) } });
  const people = [mk("甲", "eve", [MENU[0].id]), mk("乙", "eve", [MENU[1].id]), mk("丙", "noon", [MENU[2].id]), mk("丁", "noon", [MENU[3].id])];
  const r = splitTwoGroups(people, [D], { menu: MENU, cfg: {} });
  assert.equal(r.groups.length, 2);
  for (const g of r.groups) {
    const top = groupTopPlans(g, people, MENU, {}, 5);
    assert.ok(top.length > 0 && top.length <= 5);
    assert.ok(top.every((p) => p.n === g.heads), "plans are sized to the group, not everyone");
    if (!g.slots.includes("noon") && !g.slots.includes("early")) assert.ok(top.every((p) => !p.early && !p.noon));
  }
  assert.deepEqual(groupTopPlans({ nicks: ["沒這個人"], slots: [] }, people, MENU), []);
});

test("splitTwoGroups falls back to two best single slots when no group shares a slot for all members", () => {
  const some = (nick, free) => normalizePerson({ nick, offDates: { [D]: ALL.filter((s) => !free.includes(s)) } });
  const r = splitTwoGroups([some("甲", ["noon"]), some("乙", ["early"]), some("丙", ["eve"]), some("丁", ["noon", "early"])], [D]);
  assert.equal(r.relaxed, true);
  assert.equal(r.groups.length, 2);
  assert.equal(r.groups.reduce((t, g) => t + g.heads, 0), 3); // most heads reachable: 3 of 4 (one slot pair cannot reach everyone)
  assert.equal(r.leftOut.length, 1);
  r.groups.forEach((g) => assert.equal(g.days.length, 1));
  assert.notEqual(r.groups[0].days[0].ranges[0][0], r.groups[1].days[0].ranges[0][0]);
});

test("splitTwoGroups strict split is not marked relaxed", () => {
  assert.equal(splitTwoGroups([only("甲", "noon"), only("乙", "noon"), only("丙", "eve"), only("丁", "eve")], [D]).relaxed, false);
});
