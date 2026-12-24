// A named import that the target module no longer exports is a SyntaxError in the browser
// and blanks the whole page, while unit tests that never load app.js still pass.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SKIP = new Set(["config.js", "store.js"]); // config.js is git-ignored, store.js needs it
test("every named import in the entry modules exists in its source module", async () => {
  for (const f of ["app.js", "view.js", "store.js", "share-card.js"]) {
    const src = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"\.\/([\w.-]+\.js)"/g)) {
      if (SKIP.has(m[2])) continue;
      const mod = await import("../" + m[2]);
      for (const raw of m[1].split(",")) {
        const name = raw.trim().split(/\s+as\s+/)[0];
        if (name) assert.ok(name in mod, `${f} imports ${name} but ${m[2]} does not export it`);
      }
    }
  }
});
