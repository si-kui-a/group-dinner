import test from "node:test";
import assert from "node:assert/strict";
import { cardModel, BRIEF_MAX } from "../share-card.js";

const item = (id, name, cat, kind = "food") => ({ id, name, cat, kind });
const plan = {
  floor: "2", early: true, hours: 3, label: "範例", total: 1000, perPerson: 250,
  roomRaw: 300, headRaw: 200, hostessRaw: 0, foodRaw: 250, drinkRaw: 150, fee: 90, credit: 100,
  items: [item("a", "炸雞", "小點"), item("b", "薯條", "小點"), item("c", "啤酒", "啤酒", "drink")],
};
const slot = { text: "1/2（週六）18:00–21:00", lostHeads: 1, total: 4, nicks: ["小明", "阿華＋1"], notEarly: ["阿華"] };
const opts = { floorName: "2F KTV", earlyLabel: "20:00 前完食", statusText: "符合區間" };

test("lists every dish grouped by category, half-price mark only on early food", () => {
  const m = cardModel(slot, plan, { ...opts, showNicks: false });
  assert.deepEqual(m.groups, [{ cat: "小點", names: ["炸雞 ½", "薯條 ½"] }, { cat: "啤酒", names: ["啤酒"] }]);
});
test("nicknames hidden by default, shown only when asked", () => {
  const off = cardModel(slot, plan, { ...opts, showNicks: false });
  assert.equal(off.nicks, ""); assert.equal(off.late, "");
  assert.ok(!JSON.stringify(off).includes("小明"));
  const on = cardModel(slot, plan, { ...opts, showNicks: true });
  assert.equal(on.nicks, "不行：小明、阿華＋1"); assert.equal(on.late, "20:00 前未到：阿華");
});
test("attendance text and credit row", () => {
  const m = cardModel(slot, plan, { ...opts, showNicks: false });
  assert.equal(m.attend, "3／4 人可");
  assert.deepEqual(m.rows.at(-1), ["人頭費抵餐飲", -100]);
  assert.equal(cardModel({ ...slot, lostHeads: 0 }, plan, { ...opts, showNicks: false }).attend, "全員可");
});
const many = { ...plan, items: Array.from({ length: 12 }, (_, i) => item("f" + i, "dish" + i, i < 6 ? "catA" : "catB")) };
test("card lists both attending and blocked nicknames when shown, neither when hidden", () => {
  const s = { ...slot, canNicks: ["amy", "bob"] };
  const on = cardModel(s, plan, { ...opts, showNicks: true });
  assert.ok(on.canNicks.includes("amy") && on.canNicks.includes("bob"));
  assert.ok(on.nicks.includes(slot.nicks[0]));
  const off = cardModel(s, plan, { ...opts, showNicks: false });
  assert.equal(off.canNicks, ""); assert.ok(!JSON.stringify(off).includes("amy"));
  assert.equal(cardModel(slot, plan, { ...opts, showNicks: true }).canNicks, "");
});
test("brief menu caps dishes with a +N pill; full keeps every category", () => {
  const b = cardModel(slot, many, { ...opts, showNicks: false });
  assert.equal(b.brief, true); assert.equal(b.more, 12 - BRIEF_MAX);
  assert.equal(b.groups.length, 1); assert.equal(b.groups[0].names.length, BRIEF_MAX);
  const f = cardModel(slot, many, { ...opts, showNicks: false, menu: "full" });
  assert.equal(f.brief, false); assert.equal(f.more, 0);
  assert.deepEqual(f.groups.map((g) => g.cat), ["catA", "catB"]);
  const small = cardModel(slot, plan, { ...opts, showNicks: false });
  assert.equal(small.more, 0); assert.equal(small.groups.length, 2);
});

test("canvas palette fallback stays equal to the style.css variables it mirrors", async () => {
  const { readFileSync } = await import("node:fs");
  const { PALETTE_FALLBACK, PALETTE_VARS } = await import("../share-card.js");
  const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");
  for (const [key, name] of Object.entries(PALETTE_VARS)) {
    const m = css.match(new RegExp(name + ":\\s*(#[0-9a-fA-F]{3,8})"));
    assert.ok(m, name + " missing in style.css");
    assert.equal(PALETTE_FALLBACK[key].toLowerCase(), m[1].toLowerCase(), key + " (" + name + ")");
  }
});
