import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");

test("both plan filter rows carry the shared plan-filter class", () => {
  assert.equal((app.match(/class="chips plan-filter"/g) || []).length, 2);
});

test("plan-filter pills are 36px, nowrap, and swipe on phones", () => {
  assert.match(css, /\.chips\.plan-filter \.chip \{[^}]*height: 36px[^}]*white-space: nowrap/);
  assert.match(css, /max-width: 639px\) \{\s*\.chips\.plan-filter \{ flex-wrap: nowrap; overflow-x: auto/);
});

test("the duplicate 原價 note is gone and the recommend line uses a pill", () => {
  assert.ok(!app.includes("不限時間，無半價。"));
  assert.match(app, /<span class="st st-miss">\$\{slots5\[0\]\.lostHeads\} 人不行<\/span>/);
});
