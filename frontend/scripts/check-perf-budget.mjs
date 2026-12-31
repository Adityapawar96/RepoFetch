/**
 * Performance budget gate for frontend production builds (`frontend/dist`).
 * Fails with exit code 1 if any tracked bundle or font metric exceeds budget.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, "..", "dist");

const BUDGETS = [
  { name: "Entry JS (gzip)", maxKb: 105, kind: "entryJsGzip" },
  { name: "Entry CSS (gzip)", maxKb: 18, kind: "entryCssGzip" },
  { name: "Entry total incl. preloaded fonts (gzip)", maxKb: 175, kind: "entryTotalGzip" },
  { name: "WorkspaceApp lazy chunk (gzip)", maxKb: 90, kind: "chunkGzip", prefix: "WorkspaceApp-" },
  { name: "AuthGate lazy chunk (gzip)", maxKb: 60, kind: "chunkGzip", prefix: "AuthGate-" },
  { name: "CodeViewer lazy chunk (gzip)", maxKb: 80, kind: "chunkGzip", prefix: "CodeViewer-" },
  { name: "Largest single JS chunk (gzip)", maxKb: 125, kind: "maxJsChunkGzip" },
  { name: "All font files total (raw)", maxKb: 320, kind: "fontsRaw" },
];

if (!fs.existsSync(DIST_DIR)) {
  console.error(`dist/ not found at ${DIST_DIR}. Run \`npm run build\` first.`);
  process.exit(1);
}

const files = [];
function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full);
    else {
      const buf = fs.readFileSync(full);
      const rel = path.relative(DIST_DIR, full).replace(/\\/g, "/");
      files.push({
        rel,
        base: path.basename(ent.name),
        ext: path.extname(ent.name).toLowerCase(),
        bytes: buf.length,
        gzipBytes: zlib.gzipSync(buf).length,
      });
    }
  }
}
walk(DIST_DIR);

const html = fs.readFileSync(path.join(DIST_DIR, "index.html"), "utf8");
const preloadHrefs = [...html.matchAll(/<link[^>]+href="\/(assets\/[^"]+)"/gi)].map((m) => m[1]);
const scriptHrefs = [...html.matchAll(/<script[^>]+src="\/(assets\/[^"]+)"/gi)].map((m) => m[1]);
const entrySet = new Set([...preloadHrefs, ...scriptHrefs]);

const byRel = new Map(files.map((f) => [f.rel, f]));
const entryJsGzip = [...entrySet]
  .map((r) => byRel.get(r))
  .filter((f) => f && f.ext === ".js")
  .reduce((a, b) => a + b.gzipBytes, 0);
const entryCssGzip = [...entrySet]
  .map((r) => byRel.get(r))
  .filter((f) => f && f.ext === ".css")
  .reduce((a, b) => a + b.gzipBytes, 0);
const entryFontBytes = [...entrySet]
  .map((r) => byRel.get(r))
  .filter((f) => f && f.ext === ".woff2")
  .reduce((a, b) => a + b.bytes, 0);
const entryTotalGzip = entryJsGzip + entryCssGzip + entryFontBytes;
const fontsRaw = files.filter((f) => [".woff2", ".woff", ".ttf", ".otf"].includes(f.ext)).reduce((a, b) => a + b.bytes, 0);
const maxJsChunkGzip = Math.max(0, ...files.filter((f) => f.ext === ".js").map((f) => f.gzipBytes));

let failed = false;
console.log("RepoFetch Performance Budget Check");
console.log("----------------------------------");
for (const b of BUDGETS) {
  let bytes = 0;
  if (b.kind === "entryJsGzip") bytes = entryJsGzip;
  else if (b.kind === "entryCssGzip") bytes = entryCssGzip;
  else if (b.kind === "entryTotalGzip") bytes = entryTotalGzip;
  else if (b.kind === "maxJsChunkGzip") bytes = maxJsChunkGzip;
  else if (b.kind === "fontsRaw") bytes = fontsRaw;
  else if (b.kind === "chunkGzip") {
    const match = files.find((f) => f.base.startsWith(b.prefix) && f.ext === ".js");
    if (!match) {
      console.error(`FAIL  ${b.name}: chunk matching ${b.prefix}*.js not found`);
      failed = true;
      continue;
    }
    bytes = match.gzipBytes;
  }

  const kb = bytes / 1024;
  const ok = kb <= b.maxKb;
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"}  ${b.name.padEnd(42)} ${kb.toFixed(1).padStart(6)} KB / ${b.maxKb.toFixed(0)} KB`);
}

if (failed) {
  console.error("\nPerformance budget check FAILED.");
  process.exit(1);
}
console.log("\nAll performance budgets PASSED.");
