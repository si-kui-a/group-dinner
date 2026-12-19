import test from "node:test";
import assert from "node:assert/strict";
import { fabState, EDGE } from "../scroll-fab.js";

test("short page shows no buttons", () => {
  assert.deepEqual(fabState(0, 800, 800 + EDGE), { top: false, bottom: false });
});
test("at top: only down; at bottom: only up; middle: both", () => {
  assert.deepEqual(fabState(0, 800, 3000), { top: false, bottom: true });
  assert.deepEqual(fabState(2200, 800, 3000), { top: true, bottom: false });
  assert.deepEqual(fabState(1000, 800, 3000), { top: true, bottom: true });
});

test("mountScrollFab builds two labelled buttons and hides the one at the edge", async () => {
  const { mountScrollFab } = await import("../scroll-fab.js");
  const mk = () => {
    const el = { children: [], dataset: {}, attrs: {}, hidden: false, listeners: {} };
    el.setAttribute = (k, v) => { el.attrs[k] = v; };
    el.appendChild = (c) => { el.children.push(c); };
    el.addEventListener = (t, f) => { el.listeners[t] = f; };
    el.querySelector = (sel) => el.children.find((c) => sel.includes('"' + c.dataset.fab + '"'));
    return el;
  };
  const body = mk();
  const doc = { body, documentElement: { scrollHeight: 3000 }, getElementById: () => null, createElement: mk };
  const win = { scrollY: 0, innerHeight: 800, addEventListener() {}, setInterval() {}, matchMedia: () => ({ matches: false }) };
  mountScrollFab(doc, win);
  const box = body.children[0];
  assert.equal(box.children.length, 2);
  assert.equal(box.children[0].attrs["aria-label"], "回到頂部");
  assert.equal(box.children[0].hidden, true);   // already at top
  assert.equal(box.children[1].hidden, false);  // can go down
});
