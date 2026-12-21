import { test } from "node:test";
import assert from "node:assert/strict";
import { dayOffGroups, normalizePerson } from "../core.js";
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

test("calendarHtml shows counts per date and marks the picked one", () => {
  const html = calendarHtml(["2027-01-05", "2027-01-06"], (d) => dayOffGroups(people, d), "2027-01-05");
  assert.match(html, /data-cal="2027-01-05" aria-pressed="true"/);
  assert.match(html, /不行 3/);
  assert.match(html, /20前<span class="cal-long">不便<\/span> 1/);
  assert.match(html, /皆可/);
});

test("calendarDetail lists names per group", () => {
  const html = calendarDetail("2027-01-05", dayOffGroups(people, "2027-01-05"), (n) => n);
  assert.match(html, /整天不行<\/b>：<span class="nm nm-off">整天<\/span><span class="nm nm-off">零<\/span>/);
  assert.match(html, /傍晚前/);
  assert.match(calendarDetail("", {}, (n) => n), /點日期/);
});

test("calTier tints by share of heads out; calendar shows heart badge and legend", () => {
  assert.equal(calTier({ offN: 0, earlyN: 0 }, 10), "t0");
  assert.equal(calTier({ offN: 2, earlyN: 0 }, 10), "t1");
  assert.equal(calTier({ offN: 3, earlyN: 1 }, 10), "t2");
  assert.equal(calTier({ offN: 6, earlyN: 0 }, 10), "t3");
  const html = calendarHtml(["2027-01-05"], (d) => dayOffGroups(people, d), "", undefined, { total: 5, hearts: { "2027-01-05": 4 } });
  assert.match(html, /cal-day t3/);
  assert.match(html, /<i class="cal-heart"[^>]*>♡ 4<\/i>/);
  assert.match(html, /cal-legend/);
});

test("calendarDetail shows an attendee summary on the same headcount basis", () => {
  // 整天(1) + 零(2 heads) out all day, 傍晚前 early, 晚場 late => 5 heads, nobody free all slots
  const g = dayOffGroups(people, "2027-01-05");
  assert.match(calendarDetail("2027-01-05", g, (n) => n, undefined, 6), /全時段可出席 <b>1<\/b>／6 人/);
});

test("日期優先 wording: ranking labelled, one denominator, no bare 可成行時段", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(src, /最佳候選時段/);
  assert.doesNotMatch(src, /可成行時段/);
  assert.match(src, /\$\{bestDay\.out\}\/\$\{total\} 人不行/);
  assert.match(src, /class="pref-cap"/);
});
