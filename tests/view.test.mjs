import test from "node:test";
import assert from "node:assert/strict";
import { MENU } from "../menu-data.js";
import { topPlans } from "../core.js";
import { top5Card, esc } from "../view.js";

const people = [{ nick: "a", budget: 1500, hours: 3, early: true, floor: "2", dishes: MENU.slice(0, 2).map((m) => m.id) }];

test("top5 card itemises the 10% service fee and flags 2F minimum as unconfirmed", () => {
  const p = topPlans(people, MENU, { hostess: 0 }, 5).find((x) => x.floor === "2");
  const html = top5Card(p, 0);
  assert.match(html, /服務費 10%/);
  assert.match(html, /最低節數待確認/);
});

test("esc escapes markup", () => assert.equal(esc('<a href="x">'), "&lt;a href=&quot;x&quot;&gt;"));
