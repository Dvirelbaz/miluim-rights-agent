// Captures real footage of the live site (דיסקית, the RAG agent) for the promo, with a FAKE
// profile only. Runs in a throw-away headless Chrome profile (see lib/cdp.mjs) – never in anyone's
// own browser, so clearing this profile's storage touches nothing real.
//
//   node scripts/capture.mjs quick   → quick check (10 questions + "חזרה לשאלה הקודמת"), then the
//                                      work plan and its PDF page (takes: quick, plan, print)
//   node scripts/capture.mjs ask     → a free question answered from the official sources
//   node scripts/capture.mjs doc     → upload the FAKE form 3010: redaction preview, reading, table
//   node scripts/capture.mjs stills  → home (desktop, dark, phone)
//
// Output: public/footage/<take>.mp4 + public/footage/<take>/events.json + public/stills/*.png
import fs from "node:fs";
import path from "node:path";
import { launch, helpers, recorder, encode, sleep } from "./lib/cdp.mjs";

const SITE = "https://zchuyot-miluim.pages.dev/";
const ROOT = path.resolve(import.meta.dirname, "..");
const FOOT = path.join(ROOT, "public", "footage");
const STILLS = path.join(ROOT, "public", "stills");
const FFMPEG = path.join(ROOT, "node_modules", "@remotion", "compositor-win32-x64-msvc", "ffmpeg.exe");
// A made-up form (name "ישראל ישראלי", fake numbers) – never the real one in rag/eval/private/.
const FAKE_3010 = path.join(ROOT, "assets", "fake-3010-photo.jpg");
// The testers' key (rag/.env, never printed) raises the daily message limit for this throw-away browser.
try { process.loadEnvFile(path.resolve(ROOT, "..", ".env")); } catch { /* none */ }
const KEY = process.env.TESTER_KEY;

const take = process.argv[2] || "quick";
const log = (...a) => console.log(`[${new Date().toLocaleTimeString("he-IL")}] [${take}]`, ...a);

const cdp = await launch({ port: 9335 });
const h = helpers(cdp);
await h.viewport(1280, 720, 1.5);
await h.colorScheme("light");

async function freshSite() {
  await h.goto(SITE);
  await h.evaluate("localStorage.clear(); sessionStorage.clear(); true"); // throw-away profile only
  await h.goto(KEY ? `${SITE}?tester=${KEY}` : SITE);
  await sleep(1500);
}

const chips = () => h.evaluate("[...document.querySelectorAll('#suggest button')].map(b => b.textContent.trim())");
const idle = "document.querySelector('#status').hidden && !document.querySelector('#suggest').hidden";
const lastQuestion = () => h.evaluate("[...document.querySelectorAll('#log .msg.bot .q')].at(-1)?.textContent || ''");

async function clickWhere(rec, selector, text, label) {
  const p = await h.rectOf(selector, text);
  if (!p) throw new Error(`not found: ${selector} "${text}"`);
  await sleep(250);
  rec?.mark("click", { x: p.x, y: p.y, label: label || text });
  await h.mouseClick(p.x, p.y);
}
const chip = (rec, text, label) => clickWhere(rec, "#suggest button", text, label);

async function typeAndSend(rec, text, perChar = 95) {
  const p = await h.rectOf("#input");
  rec?.mark("click", { x: p.x, y: p.y, label: "input" });
  await h.mouseClick(p.x, p.y);
  await sleep(250);
  rec?.mark("type", { text });
  await h.typeText(text, perChar);
  await sleep(450);
  const s = await h.rectOf("#send");
  rec?.mark("click", { x: s.x, y: s.y, label: "send" });
  await h.mouseClick(s.x, s.y);
}

const waitIdle = async (ms = 60000) => { await h.waitFor(idle, ms); await sleep(1300); };

async function smoothScroll(target, by, ms = 2500) {
  const steps = Math.round(ms / 40);
  for (let i = 0; i < steps; i++) {
    await h.evaluate(`(${target ? `document.querySelector(${JSON.stringify(target)})` : "document.scrollingElement"}).scrollBy(0, ${by / steps}); true`);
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

// The quick check with a fake profile. One wrong answer on purpose, then "חזרה לשאלה הקודמת".
const ANSWERS = [
  [/רצף/, { chip: "21" }],
  [/ב-2026/, { type: "בערך 45 יום" }],
  [/צו 8/, { chip: "120" }],
  [/ב-2025/, { chip: "20", thenBack: "30" }],
  [/מדרג/, { chip: "גדוד לוחם" }],
  [/יום-יום/, { chip: "שכיר/ה" }],
  [/משפחתי/, { chip: "נשוי/אה" }],
  [/עד גיל 14/, { chip: "2" }],
  [/לומד/, { chip: "לא" }],
  [/מערך/, { chip: "מערך לוחם" }],
  [/הוצאות/, { multi: ["בייביסיטר", "פנסיון לחיות"] }],
];
const exactChip = (rec, label) => clickWhere(rec, "#suggest button", label); // includes() – labels here are unique

async function interview(rec) {
  let backDone = false;
  for (let i = 0; i < 16; i++) {
    await waitIdle();
    const c = await chips();
    if (c.some((t) => t.includes("לתכנית העבודה"))) return true;
    const q = await lastQuestion();
    const hit = ANSWERS.find(([re]) => re.test(q));
    const a = hit ? hit[1] : { chip: c[0] };
    log("Q:", q, "→", JSON.stringify(a));
    rec?.mark("question", { q, n: i });
    if (a.type) await typeAndSend(rec, a.type);
    else if (a.multi) {
      for (const m of a.multi) { await exactChip(rec, m); await sleep(700); }
      await sleep(500);
      await exactChip(rec, "סיימתי לבחור");
    } else if (a.thenBack && !backDone) {
      // answer, then go back and fix it
      const pick = c.find((t) => t === a.chip) ?? a.chip;
      await exactChip(rec, pick);
      await waitIdle();
      await sleep(900);
      rec?.mark("back");
      await exactChip(rec, "חזרה לשאלה הקודמת");
      backDone = true;
      await waitIdle();
      await sleep(700);
      rec?.mark("back-done");
      const c2 = await chips();
      await exactChip(rec, c2.find((t) => t === a.thenBack) ?? a.thenBack);
    } else {
      await exactChip(rec, c.find((t) => t === a.chip) ?? a.chip);
    }
    await sleep(300);
  }
  return false;
}

try {
  fs.mkdirSync(STILLS, { recursive: true });

  if (take === "quick") {
    await freshSite();
    await h.shot(path.join(STILLS, "home.png"));
    let rec = recorder(cdp, path.join(FOOT, "quick"));
    await rec.start({ maxWidth: 1920, maxHeight: 1080 });
    await sleep(1800);
    await chip(rec, "בדיקת זכאות מהירה");
    const done = await interview(rec);
    log("quick check finished:", done);
    await waitIdle();
    rec.mark("summary");
    await sleep(4000);
    await h.shot(path.join(STILLS, "summary.png"));
    await finish(rec, "quick");

    // ── the work plan ──
    rec = recorder(cdp, path.join(FOOT, "plan"));
    await rec.start({ maxWidth: 1920, maxHeight: 1080 });
    await sleep(800);
    await chip(rec, "לתכנית העבודה");
    await h.waitFor("document.querySelector('dialog.plan')?.open", 10000);
    rec.mark("plan-open");
    await sleep(2800);
    await h.shot(path.join(STILLS, "plan-top.png"));
    // mark the first application "בתהליך"
    await clickWhere(rec, "dialog.plan .pi .seg button", "בתהליך", "doing");
    rec.mark("doing");
    await sleep(2200);
    rec.mark("scroll");
    await smoothScroll("dialog.plan .plan-body", 900, 4500);
    await sleep(1200);
    // the "arrives by itself" part
    const autoY = await h.evaluate("(() => { const b = document.querySelector('dialog.plan .plan-body'); const a = b.querySelector('.pg.auto'); return a ? a.getBoundingClientRect().top - b.getBoundingClientRect().top - 20 : 0; })()");
    rec.mark("auto");
    if (autoY > 0) await smoothScroll("dialog.plan .plan-body", autoY, 3000);
    await sleep(2500);
    await h.shot(path.join(STILLS, "plan-auto.png"));
    await smoothScroll("dialog.plan .plan-body", -100000, 1500);
    await sleep(800);
    // "הורדה כ-PDF" opens a separate print page (recorded as its own take below)
    const p = await h.rectOf("dialog.plan [data-act=pdf]");
    rec.mark("click", { x: p.x, y: p.y, label: "pdf" });
    await sleep(1200);
    await finish(rec, "plan");

    // ── the PDF page (print.html reads the plan from this browser) ──
    await h.goto(`${SITE}print.html`);
    await sleep(2000);
    await h.shot(path.join(STILLS, "print-top.png"));
    rec = recorder(cdp, path.join(FOOT, "print"));
    await rec.start({ maxWidth: 1920, maxHeight: 1080 });
    await sleep(1500);
    await smoothScroll(null, 1400, 6000);
    await sleep(1500);
    await finish(rec, "print");
    await h.shot(path.join(STILLS, "print-full.png"), { full: true });
  }

  if (take === "ask") {
    await freshSite();
    const rec = recorder(cdp, path.join(FOOT, "ask"));
    await rec.start({ maxWidth: 1920, maxHeight: 1080 });
    await sleep(1500);
    await typeAndSend(rec, "עד מתי אפשר להגיש מענק עוסקים, ואיך מגישים?", 75);
    rec.mark("sent");
    await waitIdle(90000);
    rec.mark("answered");
    await sleep(2000);
    // glide up to the start of the answer, then down to its sources
    const top = await h.evaluate("(() => { const m = [...document.querySelectorAll('#log .msg.bot')].at(-1); return m.getBoundingClientRect().top - 90; })()");
    if (top < 0) await smoothScroll(null, top, 1500);
    await sleep(2500);
    rec.mark("sources");
    const down = await h.evaluate("document.scrollingElement.scrollHeight - innerHeight - scrollY");
    if (down > 0) await smoothScroll(null, down, 3500);
    await sleep(3000);
    await h.shot(path.join(STILLS, "ask-answer.png"));
    await finish(rec, "ask");
    log("answer:", (await h.evaluate("[...document.querySelectorAll('#log .msg.bot')].at(-1).innerText")).slice(0, 600));
  }

  if (take === "doc") {
    await freshSite();
    const rec = recorder(cdp, path.join(FOOT, "doc"));
    await rec.start({ maxWidth: 1920, maxHeight: 1080 });
    await sleep(1500);
    // the "📎 יש לי טופס 3010" button opens the file picker; the file is handed over directly
    const p = await h.rectOf("#suggest button", "יש לי טופס 3010");
    rec.mark("click", { x: p.x, y: p.y, label: "upload-chip" });
    await sleep(500);
    rec.mark("upload", { file: "fake-3010.jpg" });
    await h.setFile("#file", FAKE_3010);
    log("uploaded the fake 3010 – redacting in the browser…");
    await h.waitFor("!!document.querySelector('#log img.redacted')", 120000, 300);
    rec.mark("preview");
    await sleep(1200);
    // the redacted image (the FAKE form with its personal details blacked out) – for a close-up
    const src = await h.evaluate("document.querySelector('#log img.redacted').src");
    fs.writeFileSync(path.join(STILLS, "doc-redacted.jpg"), Buffer.from(src.split(",")[1], "base64"));
    // glide to the part of the preview where the table shows (the rest is black)
    await h.evaluate("(() => { const i = document.querySelector('#log img.redacted'); window.__y = i.getBoundingClientRect().top + i.offsetHeight * 0.5 - innerHeight * 0.45; return true; })()");
    const dy = await h.evaluate("window.__y");
    await smoothScroll(null, dy, 1600);
    rec.mark("preview-centred");
    await sleep(1200);
    await h.shot(path.join(STILLS, "doc-preview.png"));
    await sleep(2600);
    await clickWhere(rec, "#log .msg.bot .row-actions .yes", "לשלוח", "send-image");
    rec.mark("sent");
    await h.waitFor("!!document.querySelector('#log table.periods')", 120000, 300);
    rec.mark("table");
    log("periods:", await h.evaluate("document.querySelector('#log table.periods').closest('.bubble').innerText.slice(0, 400)"));
    await sleep(3500);
    await h.shot(path.join(STILLS, "doc-table.png"));
    await clickWhere(rec, "#log .msg.bot .row-actions .ok", "נכון", "confirm");
    rec.mark("confirmed");
    await waitIdle(90000);
    rec.mark("next");
    await sleep(3500);
    await h.shot(path.join(STILLS, "doc-next.png"));
    await finish(rec, "doc");
  }

  if (take === "stills") {
    await freshSite();
    await h.shot(path.join(STILLS, "home.png"));
    await h.colorScheme("dark");
    await sleep(800);
    await h.shot(path.join(STILLS, "home-dark.png"));
    await h.colorScheme("light");
    await h.viewport(390, 844, 3, true);
    await h.goto(SITE);
    await sleep(1500);
    await h.shot(path.join(STILLS, "mobile-home.png"));
    await chip(null, "בדיקת זכאות מהירה");
    await waitIdle();
    await sleep(800);
    await h.shot(path.join(STILLS, "mobile-question.png"));
  }
} catch (e) {
  console.error("FAILED:", e.message);
  process.exitCode = 1;
} finally {
  await cdp.close();
}
