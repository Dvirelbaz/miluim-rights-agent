// Renders the MADE-UP form 3010 (assets/fake-3010.html) to a sharp photo-like JPEG for the video.
//   node scripts/make-fake-3010.mjs → assets/fake-3010-photo.jpg + public/stills/fake-3010-paper.jpg
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { launch, helpers, sleep } from "./lib/cdp.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const cdp = await launch({ port: 9337 });
const h = helpers(cdp);
await h.viewport(1400, 980, 1.5);
await h.goto(pathToFileURL(path.join(ROOT, "assets", "fake-3010.html")).href);
await sleep(500);
const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 90 });
fs.writeFileSync(path.join(ROOT, "assets", "fake-3010-photo.jpg"), Buffer.from(data, "base64"));
// the paper alone, for the "flying paper" shot
const r = await h.evaluate("(() => { const b = document.querySelector('.paper').getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; })()");
const shot = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 90, clip: { ...r, scale: 1 } });
fs.writeFileSync(path.join(ROOT, "public", "stills", "fake-3010-paper.jpg"), Buffer.from(shot.data, "base64"));
console.log("✓ assets/fake-3010-photo.jpg, public/stills/fake-3010-paper.jpg");
await cdp.close();
