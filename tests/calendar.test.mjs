import { test } from "node:test";
import assert from "node:assert/strict";
import { dayOffGroups, normalizePerson } from "../core.js";
import { calendarHtml, calendarDetail } from "../view.js";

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
  assert.match(html, /20前不便 1/);
  assert.match(html, /皆可/);
});

test("calendarDetail lists names per group", () => {
  const html = calendarDetail("2027-01-05", dayOffGroups(people, "2027-01-05"), (n) => n);
  assert.match(html, /整天不行<\/b>：整天、零/);
  assert.match(html, /傍晚前/);
  assert.match(calendarDetail("", {}, (n) => n), /點日期/);
});
