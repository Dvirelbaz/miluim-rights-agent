// Renders the finished videos to out/*.mp4 (bundles once, prints progress).
//   node scripts/render.mjs            → all videos
//   node scripts/render.mjs Promo      → just one (by composition id)
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "out");
const VIDEOS = [
  ["Promo", "promo-zchuyot-bamiluim.mp4"],
  ["A-HowItWorks", "explainer-a-how-it-works.mp4"],
  ["B-Architecture", "explainer-b-architecture.mp4"],
  ["C-Documents", "explainer-c-documents.mp4"],
  ["D-KnowledgeBase", "explainer-d-knowledge-base.mp4"],
  ["E-ArchitectureDoc", "explainer-e-architecture-doc.mp4"],
];
const only = process.argv.slice(2);
const stamp = () => new Date().toLocaleTimeString("he-IL");

fs.mkdirSync(OUT, { recursive: true });
const LOG = path.join(OUT, "render.log");
fs.writeFileSync(LOG, "");
const log0 = console.log;
console.log = (...a) => {
  log0(...a);
  fs.appendFileSync(LOG, a.join(" ") + "\n");
};
console.log(`[${stamp()}] bundling…`);
const serveUrl = await bundle({ entryPoint: path.join(ROOT, "src", "index.ts") });

for (const [id, file] of VIDEOS) {
  if (only.length && !only.includes(id)) continue;
  const composition = await selectComposition({ serveUrl, id });
  const secs = (composition.durationInFrames / composition.fps).toFixed(1);
  console.log(`[${stamp()}] ▶ ${id}: ${composition.durationInFrames} frames (${secs}s) → out/${file}`);
  const t0 = Date.now();
  let lastPct = -10;
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    crf: 20,
    audioCodec: "aac",
    audioBitrate: "192k",
    imageFormat: "jpeg",
    jpegQuality: 92,
    outputLocation: path.join(OUT, file),
    overwrite: true,
    onProgress: ({ progress, renderedFrames, stitchStage }) => {
      const pct = Math.floor(progress * 100);
      if (pct >= lastPct + 10) {
        lastPct = pct - (pct % 10);
        const el = (Date.now() - t0) / 1000;
        const eta = progress > 0.02 ? Math.round(el / progress - el) : "?";
        console.log(`[${stamp()}]   ${id} ${pct}% · ${renderedFrames} frames · ${stitchStage} · ETA ${eta}s`);
      }
    },
  });
  const mb = (fs.statSync(path.join(OUT, file)).size / 1e6).toFixed(1);
  console.log(`[${stamp()}] ✓ ${id} done in ${Math.round((Date.now() - t0) / 1000)}s · ${mb} MB`);
}
console.log(`[${stamp()}] all done`);
