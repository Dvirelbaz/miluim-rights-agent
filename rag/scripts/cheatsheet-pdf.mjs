// Prints the cheat sheets (docs/cheatsheet/CHEATSHEET.{he,en}.html) to PDF with a headless Chrome
// that runs with a fresh, throw-away profile (the user's own Chrome and its data are never touched).
// Usage (from rag/): node scripts/cheatsheet-pdf.mjs   → docs/CHEATSHEET.he.pdf, docs/CHEATSHEET.en.pdf
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cheatsheet-pdf-'));
const port = 9356;
const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 80; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch { /* starting */ }
  await sleep(250);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((res) => { ws.onopen = res; });
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });

try {
  await send('Page.enable');
  for (const lang of ['he', 'en']) {
    const src = path.join(DOCS, 'cheatsheet', `CHEATSHEET.${lang}.html`);
    if (!fs.existsSync(src)) continue;
    await send('Page.navigate', { url: `file:///${src.replace(/\\/g, '/')}` });
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) {
      await sleep(400);
      try { ok = (await send('Runtime.evaluate', { expression: 'document.readyState === "complete" && document.fonts.status === "loaded"', returnByValue: true })).result.value === true; } catch { /* loading */ }
    }
    await sleep(500);
    const pdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
    const out = path.join(DOCS, `CHEATSHEET.${lang}.pdf`);
    fs.writeFileSync(out, Buffer.from(pdf.data, 'base64'));
    console.log(`${lang}: ${out} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
  }
} finally {
  ws.close();
  proc.kill();
  setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 1500);
}
