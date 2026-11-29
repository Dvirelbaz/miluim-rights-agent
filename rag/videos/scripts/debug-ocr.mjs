// Debug: runs the site's own OCR steps on the FAKE 3010 (throw-away headless profile) and prints
// the words Tesseract found and the table band the site computes.
import fs from "node:fs";
import path from "node:path";
import { launch, helpers, sleep } from "./lib/cdp.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const img = process.argv[2] || path.join(ROOT, "assets", "fake-3010-photo.jpg");
const dataUrl = `data:image/jpeg;base64,${fs.readFileSync(img).toString("base64")}`;
const cdp = await launch({ port: 9338 });
const h = helpers(cdp);
await h.goto("https://zchuyot-miluim.pages.dev/");
await sleep(1000);
await cdp.send("Runtime.evaluate", { expression: `window.__IMG = ${JSON.stringify(dataUrl)}; true` });
const out = await h.evaluate(`(async () => {
  const docs = await import('/docs.js');
  await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
  const im = new Image(); im.src = window.__IMG; await im.decode();
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0);
  const k = Math.min(3, Math.max(1, 2400 / c.width));
  const big = document.createElement('canvas'); big.width = Math.round(c.width * k); big.height = Math.round(c.height * k);
  const bx = big.getContext('2d'); bx.imageSmoothingQuality = 'high'; bx.drawImage(c, 0, 0, big.width, big.height);
  const worker = await Tesseract.createWorker('heb+eng', 1);
  const { data } = await worker.recognize(big, {}, { text: true, blocks: true });
  await worker.terminate();
  const words = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) words.push({ text: w.text, bbox: { x0: w.bbox.x0 / k, y0: w.bbox.y0 / k, x1: w.bbox.x1 / k, y1: w.bbox.y1 / k } });
  return { size: [c.width, c.height, k], band: docs.tableBand(words, c.height), digits: words.filter(w => /\\d/.test(w.text)).map(w => w.text + '@' + Math.round(w.bbox.y0)).join('  '), text: data.text.slice(0, 900) };
})()`);
console.log(JSON.stringify(out, null, 1));
await cdp.close();
