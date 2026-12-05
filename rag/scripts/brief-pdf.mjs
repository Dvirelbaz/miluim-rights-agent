// Builds the 3-page architecture brief (docs/brief/architecture.{he,en}.md) as PDFs – the same pipeline as
// docs-pdf.mjs in a dense layout: Markdown → HTML (marked), Mermaid drawn in the page, printed by a
// headless Chrome with a fresh, throw-away profile (the user's own Chrome and its data are never touched).
// Usage (from rag/): node scripts/brief-pdf.mjs   → docs/brief/architecture.{he,en}.pdf (prints the page count)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'brief');
const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const TITLE = { he: 'דיסקית – סקירת ארכיטקטורה', en: 'Diskit – architecture overview' };

function page(md, lang) {
  const rtl = lang === 'he';
  const start = rtl ? 'right' : 'left';
  const end = rtl ? 'left' : 'right';
  const body = md
    // the link to the other language's Markdown is dropped in print
    .replace(/ · \[(English|עברית)\]\(architecture\.(he|en)\.md\)/g, '')
    .replace(/```mermaid\n([\s\S]*?)```/g, (_, code) => `\n<pre class="mermaid">${esc(code)}</pre>\n`);
  return `<!doctype html>
<html lang="${lang}" dir="${rtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<title>${TITLE[lang]}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;700&family=JetBrains+Mono:wght@400&display=swap" rel="stylesheet">
<style>
  /* The site's "coffee and caramel" palette, in a dense layout that fits three A4 pages. */
  @page { size: A4; margin: 10mm 12mm 12mm; }
  body { font: 8.9pt/1.42 Rubik, Arial, sans-serif; color: #2a1d15; margin: 0; }
  .band { height: 3.5mm; border-radius: 3pt; background: linear-gradient(120deg, #e9a85a, #cf7436); margin-bottom: 4mm; }
  h1 { font-size: 17pt; color: #4a2c19; margin: 0; line-height: 1.2; }
  h1 + h2 { border: 0; font-size: 11.5pt; color: #c0682e; margin: 0 0 3pt; padding: 0; }
  h2 { font-size: 11.2pt; color: #6b4226; border-bottom: 1.2pt solid #ead8c3; padding-bottom: 2pt; margin: 9pt 0 4pt; break-after: avoid; }
  p, li { margin: 2pt 0; }
  ul, ol { margin: 2pt 0 4pt; padding-${start}: 15pt; padding-${end}: 0; }
  blockquote { margin: 5pt 0 6pt; padding: 5pt 9pt; background: #fbf3ea; border-${start}: 3pt solid #c0682e; color: #4a3527; border-radius: 4pt; }
  blockquote p { margin: 2pt 0; }
  code { font-family: 'JetBrains Mono', Consolas, monospace; font-size: 7.9pt; background: #f6eee5; padding: 0 2.5pt; border-radius: 3pt; direction: ltr; unicode-bidi: isolate; }
  pre.mermaid { background: #fff; border: 1pt solid #ead8c3; border-radius: 6pt; text-align: center; padding: 4pt; margin: 4pt 0 6pt; break-inside: avoid; direction: ltr; }
  pre.mermaid svg { max-width: 100%; height: auto; max-height: 82mm; }
  table { width: 100%; border-collapse: collapse; margin: 3pt 0 6pt; font-size: 8.3pt; }
  tr { break-inside: avoid; }
  th, td { border: 1pt solid #e8d9c8; padding: 2.5pt 5pt; vertical-align: top; text-align: start; }
  th { background: #f4e6d6; color: #4a2c19; font-weight: 700; }
  tr:nth-child(even) td { background: #fdfaf6; }
  strong { font-weight: 700; }
  /* The key-figures strip: a header-only table right after the summary. */
  table.stats { margin: 4pt 0 2pt; }
  table.stats th { background: #4a2c19; color: #fff; text-align: center; font-size: 8.6pt; padding: 4pt 3pt; border-color: #4a2c19; }
</style>
</head>
<body>
<div class="band"></div>
<div id="doc"></div>
<script src="https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js"></script>
<script>
  const doc = document.getElementById('doc');
  doc.innerHTML = marked.parse(${JSON.stringify(body)});
  for (const t of doc.querySelectorAll('table')) if (!t.querySelector('tbody tr')) t.classList.add('stats');
  mermaid.initialize({ startOnLoad: false, theme: 'base', fontFamily: 'Arial, sans-serif', themeVariables: { fontFamily: 'Arial, sans-serif', fontSize: '16px', primaryColor: '#f8ecdf', primaryBorderColor: '#c0682e', primaryTextColor: '#2a1d15', lineColor: '#8a5a3a', secondaryColor: '#fdf7f0', tertiaryColor: '#fffaf5', clusterBkg: '#fdf8f3', clusterBorder: '#d9b99a', edgeLabelBackground: '#ffffff' }, flowchart: { htmlLabels: false, wrappingWidth: 220, padding: 8, nodeSpacing: 28, rankSpacing: 34 } });
  window.__ready = (async () => { await document.fonts.ready; await mermaid.run({ querySelector: 'pre.mermaid' }); return true; })();
</script>
</body>
</html>`;
}

const footer = (lang) => `<div style="font: 8px Arial, sans-serif; color: #9a8573; width: 100%; padding: 0 12mm; display: flex; justify-content: space-between; direction: ${lang === 'he' ? 'rtl' : 'ltr'};">
  <span>${TITLE[lang]}</span><span style="direction: ltr;"><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'brief-pdf-'));
const port = 9358;
const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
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
    const md = fs.readFileSync(path.join(DIR, `architecture.${lang}.md`), 'utf8');
    const html = path.join(os.tmpdir(), `architecture.${lang}.html`);
    fs.writeFileSync(html, page(md, lang));
    await send('Page.navigate', { url: `file:///${html.replace(/\\/g, '/')}` });
    let ok = false;
    for (let i = 0; i < 60 && !ok; i++) {
      await sleep(500);
      try { ok = (await send('Runtime.evaluate', { expression: 'window.__ready', awaitPromise: true, returnByValue: true })).result.value === true; } catch { /* loading */ }
    }
    if (!ok) throw new Error(`architecture.${lang}: page did not finish rendering`);
    const svgs = (await send('Runtime.evaluate', { expression: 'document.querySelectorAll("pre.mermaid svg").length', returnByValue: true })).result.value;
    const pdf = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<div></div>', footerTemplate: footer(lang) });
    const bytes = Buffer.from(pdf.data, 'base64');
    const out = path.join(DIR, `architecture.${lang}.pdf`);
    fs.writeFileSync(out, bytes);
    const pages = (bytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    console.log(`architecture.${lang}: ${out} (${pages} pages, ${svgs} diagrams, ${Math.round(bytes.length / 1024)} KB)`);
  }
} finally {
  ws.close();
  proc.kill();
  setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 1500);
}
