// Every local module reachable from the entry scripts must be copied by the Pages workflow,
// otherwise the live site 404s on an import and the whole page breaks.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");

test("pages.yml copies every locally imported module", () => {
  const seen = new Set();
  const queue = ["app.js"];
  while (queue.length) {
    const f = queue.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of read(f).matchAll(/from\s+"\.\/([\w.-]+\.js)"/g)) queue.push(m[1]);
  }
  const cp = read(".github/workflows/pages.yml").match(/^\s*cp ([^\n]+) _site\//m);
  assert.ok(cp, "cp line not found in pages.yml");
  const copied = new Set(cp[1].trim().split(/\s+/));
  for (const f of seen) assert.ok(copied.has(f), f + " is imported but not deployed");
});

test("stamp_version tags every local import, script and stylesheet", async () => {
  const { stamp } = await import("../tools/stamp_version.mjs");
  const v = "abc123";
  const js = stamp('import { a } from "./core.js";\nconst c = await import("./config.js").then(x => x);', v, false);
  assert.match(js, /from "\.\/core\.js\?v=abc123"/);
  assert.match(js, /import\("\.\/config\.js\?v=abc123"\)/);
  const html = stamp('<link rel="stylesheet" href="style.css"><script type="module" src="app.js"></script>', v, true);
  assert.match(html, /href="style\.css\?v=abc123"/);
  assert.match(html, /src="app\.js\?v=abc123"/);
  // no local reference may be left unstamped in the real files
  for (const f of ["app.js", "store.js", "view.js", "share-card.js"]) {
    const left = stamp(read(f), v, false).match(/(?:from\s+|import\(\s*)"\.\/[\w.-]+\.js"/g);
    assert.equal(left, null, f + " has an unstamped import");
  }
  const idx = stamp(read("index.html"), v, true);
  assert.equal(idx.match(/(?:src|href)="[\w.-]+\.(?:js|css)"/g), null, "index.html has an unstamped asset");
});

test("pages.yml stamps the built site with the commit sha", () => {
  const yml = read(".github/workflows/pages.yml");
  assert.match(yml, /node tools\/stamp_version\.mjs _site "\$\{GITHUB_SHA::7\}"/);
});
