import test from "node:test";
import assert from "node:assert/strict";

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
