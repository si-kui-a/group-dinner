// Cache-busting for the Pages deploy: appends ?v=<version> to every local module import,
// the entry <script> and the stylesheet <link>, so a browser never mixes old and new files.
// Usage: node tools/stamp_version.mjs DIR VERSION
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const IMPORT = /((?:from\s+|import\(\s*)")(\.\/[\w.-]+\.js)(")/g;
const TAG = /((?:src|href)=")([\w.-]+\.(?:js|css))(")/g;

export function stamp(text, version, isHtml) {
  const q = "?v=" + version;
  const out = text.replace(IMPORT, (_, a, f, c) => a + f + q + c);
  return isHtml ? out.replace(TAG, (_, a, f, c) => a + f + q + c) : out;
}

if (process.argv[1] && process.argv[1].endsWith("stamp_version.mjs")) {
  const [dir, version] = process.argv.slice(2);
  if (!dir || !/^[\w.-]+$/.test(version || "")) throw new Error("usage: stamp_version.mjs DIR VERSION");
  for (const f of readdirSync(dir)) {
    if (!/\.(js|html)$/.test(f)) continue;
    const p = join(dir, f);
    writeFileSync(p, stamp(readFileSync(p, "utf8"), version, f.endsWith(".html")));
  }
}
