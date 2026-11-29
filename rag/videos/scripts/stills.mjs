// Renders preview stills of a composition at chosen seconds (bundles once).
//   node scripts/stills.mjs Promo 1 5.5 12 …     → out/preview/Promo-<sec>.jpg
//   SCALE=1 for full resolution (default 0.5)
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const [id, ...args] = process.argv.slice(2);
const out = path.join(ROOT, "out", "preview");
fs.mkdirSync(out, { recursive: true });

const serveUrl = await bundle({ entryPoint: path.join(ROOT, "src", "index.ts") });
const composition = await selectComposition({ serveUrl, id });
const secs = args.map(Number);
for (const s of secs) {
  const frame = Math.min(composition.durationInFrames - 1, Math.round(s * composition.fps));
  const file = path.join(out, `${id}-${s}.jpg`);
  await renderStill({ composition, serveUrl, output: file, frame, imageFormat: "jpeg", scale: Number(process.env.SCALE || 0.5), overwrite: true });
  console.log(`✓ ${id} @ ${s}s → out/preview/${path.basename(file)}`);
}
