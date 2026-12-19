// Property test for the "top 5 date + slot" ranking: random rooms are checked against an
// independent brute-force oracle written straight from the rules (not from core.js code).
import test from "node:test";
import assert from "node:assert/strict";
import { SLOTS, FINISH_BY, availability, topSlots, isBlocked, heads } from "../core.js";

// Small seeded PRNG so a failure is reproducible.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const DATES = Array.from({ length: 21 }, (_, i) => `2027-01-${String(i + 2).padStart(2, "0")}`);
const WD = (d) => new Date(`${d}T00:00:00`).getDay();

function randomPerson(r, i) {
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const p = { nick: `n${i}`, extra: Math.floor(r() * 4), early: r() < 0.5, offDates: {}, offWeek: {}, prefDates: [] };
  for (let k = Math.floor(r() * 5); k > 0; k--) {
    const d = pick(DATES);
    p.offDates[d] = SLOTS.filter(() => r() < 0.5).map((s) => s.id);
  }
  if (r() < 0.4) p.offWeek[Math.floor(r() * 7)] = SLOTS.filter(() => r() < 0.5).map((s) => s.id);
  // Duplicates on purpose: stored data comes from other people's browsers and is not normalised.
  for (let k = Math.floor(r() * 8); k > 0; k--) p.prefDates.push(pick(DATES));
  return p;
}

// Oracle: attendance first, then hearts (one per person per date), then the tie-breaks of the spec.
function oracle(people, limit, beforeHour) {
  const total = people.reduce((s, p) => s + 1 + Math.min(9, p.extra), 0);
  const w = (p) => 1 + Math.min(9, p.extra);
  const hearts = (d) => people.reduce((s, p) => s + (new Set(p.prefDates).has(d) ? w(p) : 0), 0);
  const lostAt = (d, sl) => people.reduce((s, p) => s + (p.offDates[d]?.includes(sl.id) || p.offWeek[WD(d)]?.includes(sl.id) ? w(p) : 0), 0);
  const dayLost = (d) => SLOTS.reduce((s, sl) => s + lostAt(d, sl), 0);
  const all = [];
  for (const d of DATES) for (const sl of SLOTS) if (sl.start < beforeHour) all.push({ d, sl, att: total - lostAt(d, sl), h: hearts(d), dl: dayLost(d) });
  all.sort((a, b) => b.att - a.att || b.h - a.h || a.dl - b.dl || a.d.localeCompare(b.d) || SLOTS.indexOf(a.sl) - SLOTS.indexOf(b.sl));
  return all.slice(0, limit).map((x) => [x.d, x.sl.id, x.att, x.h]);
}

test("topSlots matches the brute-force oracle on 400 random rooms (1-30 people, companions, duplicate hearts)", () => {
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed);
    const people = Array.from({ length: 1 + Math.floor(r() * 30) }, (_, i) => randomPerson(r, i));
    for (const before of [Infinity, FINISH_BY]) {
      const got = topSlots(availability(people, DATES), people, 5, before).map((x) => [x.date, x.slot, x.attendees, x.hearts]);
      assert.deepEqual(got, oracle(people, 5, before), `seed ${seed}, beforeHour ${before}`);
    }
  }
});

test("topSlots: every figure on a result agrees with isBlocked, and nobody is counted twice", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const r = rng(seed * 7);
    const people = Array.from({ length: 1 + Math.floor(r() * 20) }, (_, i) => randomPerson(r, i));
    const total = people.reduce((s, p) => s + heads(p), 0);
    for (const x of topSlots(availability(people, DATES), people, 63)) {
      const blocked = people.filter((p) => isBlocked(p, x.date, x.slot));
      assert.deepEqual([...x.blocked].sort(), blocked.map((p) => p.nick).sort(), `seed ${seed}`);
      assert.equal(x.lostHeads, blocked.reduce((s, p) => s + heads(p), 0));
      assert.equal(x.attendees, total - x.lostHeads);
      assert.ok(x.hearts <= total, `hearts ${x.hearts} must never exceed the head count ${total} (seed ${seed})`);
    }
  }
});

test("topSlots: result does not depend on the order people arrive in", () => {
  for (let seed = 1; seed <= 100; seed++) {
    const r = rng(seed * 13);
    const people = Array.from({ length: 2 + Math.floor(r() * 15) }, (_, i) => randomPerson(r, i));
    const shuffled = [...people].sort(() => r() - 0.5);
    const key = (ps) => topSlots(availability(ps, DATES), ps, 5).map((x) => [x.date, x.slot, x.attendees, x.hearts]);
    assert.deepEqual(key(shuffled), key(people), `seed ${seed}`);
  }
});

test("topSlots: a heart never beats one more attendee, even when someone hearts the same day twice", () => {
  const a = { nick: "a", offDates: {}, offWeek: {}, prefDates: [] };
  const b = { nick: "b", offDates: { "2027-01-02": ["noon"] }, offWeek: {}, prefDates: ["2027-01-02", "2027-01-02", "2027-01-02", "2027-01-02"] };
  const top = topSlots(availability([a, b], DATES), [a, b], 3);
  assert.deepEqual(top.map((x) => [x.date, x.slot, x.attendees]), [["2027-01-02", "early", 2], ["2027-01-02", "eve", 2], ["2027-01-03", "noon", 2]]);
  assert.ok(top.every((x) => x.hearts <= 2));
});

test("topSlots: one person, nobody, and a one-date room do not crash", () => {
  assert.deepEqual(topSlots(availability([], DATES), [], 5).map((x) => x.attendees), [0, 0, 0, 0, 0]);
  const solo = { nick: "s", offDates: {}, offWeek: {}, prefDates: [] };
  assert.equal(topSlots(availability([solo], ["2027-01-02"]), [solo], 5).length, 3);
  assert.deepEqual(topSlots([], [solo], 5), []);
});
