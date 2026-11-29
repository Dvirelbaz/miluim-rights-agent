// Walks the live site once (headless, throw-away profile, FAKE answers) and logs every question,
// its buttons and a screenshot, so the capture script can be written against the real flow.
//   node scripts/explore.mjs  → out/explore/*.png + log on stdout
import fs from "node:fs";
import path from "node:path";
import { launch, helpers, sleep } from "./lib/cdp.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "out", "explore");
fs.mkdirSync(OUT, { recursive: true });
// The testers' key raises the daily message limit for this throw-away browser only. Never printed.
try { process.loadEnvFile(path.resolve(ROOT, "..", ".env")); } catch { /* none */ }
const KEY = process.env.TESTER_KEY;
const SITE = "https://zchuyot-miluim.pages.dev/";

const cdp = await launch({ port: 9334 });
const h = helpers(cdp);
await h.viewport(1280, 720, 1.5);
await h.colorScheme("light");
await h.goto(KEY ? `${SITE}?tester=${KEY}` : SITE);
await sleep(1500);
let n = 0;
const snap = async (name) => h.shot(path.join(OUT, `${String(n++).padStart(2, "0")}-${name}.png`));
await snap("home");

const chips = () => h.evaluate("[...document.querySelectorAll('#suggest button')].map(b => b.textContent.trim())");
const idle = "document.querySelector('#status').hidden && !document.querySelector('#suggest').hidden";
const lastQ = () => h.evaluate(`(() => { const q = [...document.querySelectorAll('#log .msg.bot')].at(-1); return q ? q.innerText : ''; })()`);
const clickChip = (re) => h.evaluate(`(() => { const b = [...document.querySelectorAll('#suggest button')].find(b => ${re}.test(b.textContent)); if (!b) return false; b.click(); return b.textContent; })()`);
const type = async (text) => h.evaluate(`(() => { const i = document.querySelector('#input'); i.value = ${JSON.stringify(text)}; document.querySelector('#form').requestSubmit(); return true; })()`);

await clickChip("/בדיקת זכאות מהירה/");
const RULES = [
  [/ב-2026/, { type: "בערך 45 יום" }],
  [/צו 8/, { type: "בערך 120" }],
  [/ב-2025/, { type: "30" }],
  [/מדרג/, { chip: /א'\+|גדוד/ }],
  [/יום-יום|תעסוק/, { chip: /שכיר/ }],
  [/משפחתי/, { chip: /נשוי/ }],
  [/עד גיל 14/, { chip: /^2/ }],
  [/לומד|סטודנט/, { chip: /^לא/ }],
  [/מערך/, { chip: /לוחם/ }],
  [/הוצאות/, { multi: [/בייביסיטר|שמרטף/, /פנסיון|כלב/] }],
  [/רצף/, { chip: /./ }],
];
let prevQ = "";
for (let step = 0; step < 16; step++) {
  await h.waitFor(idle, 60000).catch(() => {});
  await sleep(600);
  const q = await lastQ();
  const c = await chips();
  console.log(`\n### step ${step}\n${q}\nCHIPS: ${c.join(" | ")}`);
  await snap(`q${step}`);
  if (!/שאלה \d+ מתוך/.test(q)) break;
  if (q === prevQ) { console.log("STUCK – same question twice, stopping"); break; }
  prevQ = q;
  const qText = await h.evaluate("[...document.querySelectorAll('#log .msg.bot .q')].at(-1)?.textContent || ''");
  const rule = RULES.find(([re]) => re.test(qText));
  const act = rule?.[1] || { chip: /./ };
  if (act.type) await type(act.type);
  else if (act.multi) {
    for (const re of act.multi) await clickChip(String(re));
    await sleep(300);
    await snap(`q${step}-picked`);
    await clickChip("/סיימתי/");
  } else console.log("CLICK:", await clickChip(String(act.chip)));
  await sleep(800);
}
await snap("summary");
const finalText = await lastQ();
console.log("\n### summary\n" + finalText);
fs.writeFileSync(path.join(OUT, "summary.txt"), finalText);
await cdp.close();
