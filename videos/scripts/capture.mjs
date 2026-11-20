// Captures real footage of the live site for the videos, with a FAKE profile only.
// Runs in a throw-away headless Chrome profile (see lib/cdp.mjs) – never in anyone's browser.
//
//   node scripts/capture.mjs quick   → chat: 7-question quick check (+ stills, mobile stills)
//   node scripts/capture.mjs plan    → action plan, form preview, "כבר הגשתי"
//   node scripts/capture.mjs doc     → upload the fake form 3010, vision model reads it
//
// Output: public/footage/<take>.mp4 + public/footage/<take>/events.json + public/stills/*.png
import fs from "node:fs";
import path from "node:path";
import { launch, helpers, recorder, encode, sleep } from "./lib/cdp.mjs";

const SITE = "https://miluim-rights.dvir-elbaz.workers.dev/";
const ROOT = path.resolve(import.meta.dirname, "..");
const FOOT = path.join(ROOT, "public", "footage");
const STILLS = path.join(ROOT, "public", "stills");
const FFMPEG = path.join(ROOT, "node_modules", "@remotion", "compositor-win32-x64-msvc", "ffmpeg.exe");
const FAKE_3010 = path.resolve(ROOT, "..", "test", "fixtures", "fake-3010.jpg");

// Fake answers, matched on the question text. `type` = typed as free text, `click` = chip.
const ANSWERS = [
  [/ימי מילואים עשית/, { type: "בערך 45 יום" }],
  [/מדרג/, { type: "גדוד לוחם" }],
  [/ביום-יום|תעסוקתי/, { click: "שכיר" }],
  [/תפקיד|לוחם\/ת|קרבי/, { click: "לוחם" }],
  [/המצב המשפחתי/, { click: "נשוי" }],
  [/עד גיל 14/, { click: "2" }],
  [/עד גיל 18/, { click: "2" }],
  [/לומד\/ת/, { click: "לא" }],
  [/צו 8/, { type: "בערך 120" }],
];

const take = process.argv[2] || "quick";
if (process.argv[3] === "encode") {
  const ev = JSON.parse(fs.readFileSync(path.join(FOOT, take, "events.json"), "utf8"));
  await encode(FFMPEG, path.join(FOOT, take), path.join(FOOT, `${take}.mp4`), ev.duration);
  console.log("encoded", take);
  process.exit(0);
}
const log = (...a) => console.log(`[${new Date().toLocaleTimeString("he-IL")}] [${take}]`, ...a);

const cdp = await launch();
const h = helpers(cdp);
await h.viewport(1280, 720, 1.5);
await h.colorScheme("light");

async function freshSite() {
  await h.goto(SITE);
  await h.evaluate("localStorage.clear(); sessionStorage.clear(); true");
  await h.goto(SITE);
  await sleep(1200);
}

const chips = () => h.evaluate("[...document.querySelectorAll('#suggest button')].map(b => b.textContent.trim())");
const idle = "!document.querySelector('#chat .typing') && document.querySelectorAll('#suggest button').length > 0";
const lastAgentText = () => h.evaluate(`(() => { const q = [...document.querySelectorAll('#chat > *')].reverse().find(n => !n.className.includes('me') && !n.querySelector('.me')); return q ? q.innerText : ''; })()`);

async function clickWhere(rec, selector, text, label) {
  const p = await h.rectOf(selector, text);
  if (!p) throw new Error(`not found: ${selector} "${text}"`);
  await sleep(250);
  rec?.mark("click", { x: p.x, y: p.y, label: label || text });
  await h.mouseClick(p.x, p.y);
}

async function typeAnswer(rec, text) {
  const p = await h.rectOf("#msg");
  rec?.mark("click", { x: p.x, y: p.y, label: "msg" });
  await h.mouseClick(p.x, p.y);
  await sleep(200);
  rec?.mark("type", { text });
  await h.typeText(text, 110);
  await sleep(350);
  const s = await h.rectOf("#composer .send");
  rec?.mark("click", { x: s.x, y: s.y, label: "send" });
  await h.mouseClick(s.x, s.y);
}

// Answers questions until the quick check is over (or `max` answers).
async function interview(rec, max = 12) {
  for (let i = 0; i < max; i++) {
    await h.waitFor(idle, 30000);
    await sleep(1700);
    const c = await chips();
    if (c.some((t) => t.includes("לתוכנית שלי"))) return true;
    const q = await lastAgentText();
    // only the question itself: skip the "✓ …" confirmation and the "שאלה X מתוך Y" kicker
    const line = q.split("\n").map((s) => s.trim()).find((s) => s.endsWith("?") && !s.startsWith("✓")) || q;
    const hit = ANSWERS.find(([re]) => re.test(line));
    const ans = hit ? hit[1] : { click: c[0] };
    log("Q:", q.split("\n").slice(0, 3).join(" | ").slice(0, 90), "→", JSON.stringify(ans));
    rec?.mark("answer", { q: line, mode: ans.type ? "type" : "click", value: ans.type || ans.click });
    if (ans.type) await typeAnswer(rec, ans.type);
    else await clickWhere(rec, "#suggest button", ans.click);
    await sleep(400);
  }
  return false;
}

async function smoothScroll(by, ms = 2500) {
  const steps = Math.round(ms / 40);
  for (let i = 0; i < steps; i++) {
    await h.evaluate(`window.scrollBy(0, ${by / steps}); true`);
    await sleep(40);
  }
}

async function finish(rec, name) {
  const { end, frames } = await rec.stop();
  log(`recorded ${frames.length} frames, ${end.toFixed(1)}s – encoding`);
  await encode(FFMPEG, path.join(FOOT, name), path.join(FOOT, `${name}.mp4`), end);
  log(`→ public/footage/${name}.mp4`);
  for (const f of ["frames", "frames.json", "concat.txt"]) fs.rmSync(path.join(FOOT, name, f), { recursive: true, force: true });
}

try {
  fs.mkdirSync(STILLS, { recursive: true });

  if (take === "quick") {
    await freshSite();
    await h.shot(path.join(STILLS, "home.png"));
    const rec = recorder(cdp, path.join(FOOT, "quick"));
    await rec.start({ maxWidth: 1920, maxHeight: 1080 });
    await sleep(1500);
    await clickWhere(rec, "#suggest button", "בואו נתחיל");
    const done = await interview(rec);
    log("quick check finished:", done);
    await h.waitFor(idle, 20000);
    await sleep(3500);
    await h.shot(path.join(STILLS, "chat-finish.png"));
    await finish(rec, "quick");

  }

  if (take === "plan") {
    await freshSite();
    await clickWhere(null, "#suggest button", "בואו נתחיל");
    await interview(null);
    await h.waitFor(idle, 20000);
    await sleep(1000);
    await h.evaluate("window.scrollTo(0, 0); true");
    const rec = recorder(cdp, path.join(FOOT, "plan"));
    await rec.start({ maxWidth: 1920, maxHeight: 1080 });
    await sleep(800);
    await clickWhere(rec, "nav.tabs button", "התוכנית שלי");
    await sleep(2500);
    rec.mark("section", { label: "top" });
    await smoothScroll(520, 3000);
    await sleep(1200);
    // field-by-field form preview of the first application
    rec.mark("section", { label: "form" });
    await clickWhere(rec, ".action-cta .btn.primary", "הכנת הטופס");
    await sleep(2500);
    await smoothScroll(700, 4000);
    await sleep(1500);
    await smoothScroll(-700, 1500);
    await sleep(500);
    // "כבר הגשתי" removes the item from the plan
    rec.mark("section", { label: "done" });
    await clickWhere(rec, ".action-cta .btn.ghost", "כבר הגשתי");
    await sleep(3500);
    await h.shot(path.join(STILLS, "plan-after-done.png"));
    await finish(rec, "plan");
    // the plan, as stills (desktop full page + mobile)
    await clickWhere(null, "nav.tabs button", "התוכנית שלי");
    await sleep(1500);
    await h.evaluate("window.scrollTo(0, 0); true");
    await h.shot(path.join(STILLS, "plan-top.png"));
    await h.shot(path.join(STILLS, "plan-full.png"), { full: true });
    await h.viewport(390, 844, 3, true);
    await h.evaluate("window.scrollTo(0, 0); true");
    await sleep(800);
    await h.shot(path.join(STILLS, "mobile-plan.png"));
    await clickWhere(null, "nav.tabs button", "בדיקה");
    await sleep(800);
    await h.shot(path.join(STILLS, "mobile-chat.png"));

  }

  if (take === "doc") {
    await freshSite();
    const rec = recorder(cdp, path.join(FOOT, "doc"));
    await rec.start({ maxWidth: 1920, maxHeight: 1080 });
    await sleep(1500);
    // Glide down to the chat first: otherwise the upload makes the site jump-scroll,
    // which looks like a cut once the footage is sped up.
    const down = await h.evaluate("document.documentElement.scrollHeight - innerHeight - scrollY");
    if (down > 0) await smoothScroll(down, 1800);
    await sleep(1000);
    rec.mark("scrolled");
    const p = await h.rectOf("#attach");
    rec.mark("click", { x: p.x, y: p.y, label: "attach" });
    await sleep(400);
    rec.mark("upload", { file: "fake-3010.jpg" });
    await h.setFile("#file", FAKE_3010);
    log("uploaded fake 3010, waiting for the reading…");
    await h.waitFor("document.querySelector('#chat').innerText.includes('קראתי את המסמך')", 120000, 300);
    rec.mark("read-done");
    log("document read:", await h.evaluate("document.querySelector('#chat').innerText.split(String.fromCharCode(10)).filter(l => l.includes('זיהיתי') || l.includes('טווח כולל')).join(' | ')"));
    await h.waitFor(idle, 60000);
    await sleep(2500);
    await h.shot(path.join(STILLS, "doc-result.png"));
    rec.mark("followups");
    const done = await interview(rec);
    log("follow-up questions finished:", done);
    await sleep(3000);
    await finish(rec, "doc");
    await h.shot(path.join(STILLS, "doc-finish.png"));
  }
} catch (e) {
  console.error("FAILED:", e.message);
  process.exitCode = 1;
} finally {
  await cdp.close();
}
