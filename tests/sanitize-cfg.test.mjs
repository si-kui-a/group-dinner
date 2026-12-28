import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeCfg, hostessExtra } from "../core.js";

test("valid config passes through", () => {
  assert.deepEqual(sanitizeCfg({ hostess: 0, early: true }), { early: true, hostess: 0 });
  assert.deepEqual(sanitizeCfg({ hostess: 3 }), { early: false, hostess: 3 });
});

test("hostile values fall back to defaults", () => {
  for (const bad of ["x", -1, 1.5, 1e9, NaN, {}, [], true]) {
    assert.equal(sanitizeCfg({ hostess: bad }).hostess, null, String(bad));
  }
  assert.equal(sanitizeCfg({ early: "yes" }).early, false);
  assert.deepEqual(sanitizeCfg(null), { early: false, hostess: null });
});

test("unsanitised hostile hostess leaks a string into the price math, sanitised does not", () => {
  assert.equal(hostessExtra("2", { hostess: "x" }), "x");
  assert.equal(hostessExtra("2", sanitizeCfg({ hostess: "x" })), hostessExtra("2", {}));
});

test("app.js poll() passes the shared config through sanitizeCfg", async () => {
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(new URL("../app.js", import.meta.url), "utf8"), /cfg = \{ \.\.\.cfg, \.\.\.sanitizeCfg\(c\) \}/);
});
