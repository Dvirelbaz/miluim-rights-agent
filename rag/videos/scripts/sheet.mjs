// Debug helper: renders an HTML contact sheet to a JPEG.
//   node scripts/sheet.mjs <page.html> <out.jpg> [width] [height]
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { launch, helpers, sleep } from "./lib/cdp.mjs";

const [html, out, w = 2420, hh = 1650] = process.argv.slice(2);
const cdp = await launch({ port: 9339 });
const h = helpers(cdp);
await h.viewport(Number(w), Number(hh), 1);
await h.goto(pathToFileURL(path.resolve(html)).href);
await sleep(500);
const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 85 });
fs.writeFileSync(out, Buffer.from(data, "base64"));
await cdp.close();
