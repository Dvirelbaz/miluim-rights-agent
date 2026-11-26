// Builds shareable PDFs of the architecture documents (docs/ARCHITECTURE.{he,en}.md):
// Markdown → HTML (marked) with the Mermaid diagrams drawn, printed by a headless Chrome that runs
// with a fresh, throw-away profile (the user's own Chrome and its data are never touched).
// Usage (from rag/): node scripts/docs-pdf.mjs   → docs/ARCHITECTURE.he.pdf, docs/ARCHITECTURE.en.pdf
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
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function page(md, lang) {
  const rtl = lang === 'he';
  // Mermaid blocks become <pre class="mermaid"> (escaped – Mermaid decodes them itself).
  const body = md
    .replace(/flowchart LR/g, 'flowchart TB')
    // the link to the other language's Markdown file names its PDF here
    .replace(/\[ARCHITECTURE\.(he|en)\.md\]\(ARCHITECTURE\.(?:he|en)\.md\)/g, (_, l) => `ARCHITECTURE.${l}.pdf`)
    .replace(/```mermaid\n([\s\S]*?)```/g, (_, code) => `\n<pre class="mermaid">${esc(code)}</pre>\n`);
  return `<!doctype html>
<html lang="${lang}" dir="${rtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<title>${rtl ? 'דיסקית – מסמך ארכיטקטורה' : 'Diskit – architecture'}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;700&family=JetBrains+Mono:wght@400&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: 16mm 14mm 18mm; }
  body { font: 10.5pt/1.55 Rubik, Arial, sans-serif; color: #151a2d; margin: 0; }
  h1 { font-size: 21pt; color: #4338ca; margin: 0 0 6pt; line-height: 1.25; }
  h2 { font-size: 14.5pt; color: #4338ca; border-bottom: 1.5pt solid #e4e6f1; padding-bottom: 3pt; margin: 18pt 0 6pt; break-after: avoid; }
  h3 { font-size: 12pt; margin: 12pt 0 4pt; break-after: avoid; }
  p, li { margin: 3pt 0; }
  ul, ol { margin: 3pt 0 6pt; padding-${rtl ? 'right' : 'left'}: 18pt; padding-${rtl ? 'left' : 'right'}: 0; }
  blockquote { margin: 0 0 10pt; padding: 6pt 10pt; background: #f1ecff; border-${rtl ? 'right' : 'left'}: 3pt solid #7c3aed; color: #3b3f55; border-radius: 4pt; }
  blockquote p { margin: 1pt 0; }
  hr { display: none; }
  code { font-family: 'JetBrains Mono', Consolas, monospace; font-size: 8.8pt; background: #f1f2f8; padding: 0 3pt; border-radius: 3pt; unicode-bidi: isolate; }
  pre { direction: ltr; text-align: left; background: #f6f7fc; border: 1pt solid #e4e6f1; border-radius: 6pt; padding: 8pt 10pt; font-size: 8pt; line-height: 1.45; overflow: hidden; white-space: pre-wrap; break-inside: avoid; }
  pre code { background: none; padding: 0; font-size: inherit; }
  pre.mermaid { background: #fff; border: 1pt solid #e4e6f1; text-align: center; padding: 6pt; }
  pre.mermaid svg { max-width: 100%; height: auto; max-height: 230mm; }
  table { width: 100%; border-collapse: collapse; margin: 6pt 0 10pt; font-size: 9.5pt; break-inside: auto; }
  tr { break-inside: avoid; }
  th, td { border: 1pt solid #dfe2ee; padding: 4pt 6pt; vertical-align: top; text-align: start; }
  th { background: #eef0fa; font-weight: 700; }
  tr:nth-child(even) td { background: #fafbfe; }
  a { color: #5b3fe0; text-decoration: none; }
  strong { font-weight: 700; }
</style>
</head>
<body>
<div id="doc"></div>
<script src="https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js"></script>
<script>
  document.getElementById('doc').innerHTML = marked.parse(${JSON.stringify(body)});
  mermaid.initialize({ startOnLoad: false, theme: 'neutral', fontFamily: 'Arial, sans-serif', themeVariables: { fontFamily: 'Arial, sans-serif', fontSize: '14px' }, flowchart: { htmlLabels: false, wrappingWidth: 260, padding: 12 } });
  window.__ready = (async () => { await document.fonts.ready; await mermaid.run({ querySelector: 'pre.mermaid' }); return true; })();
</script>
</body>
</html>`;
}

async function chrome() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-pdf-'));
  const port = 9355;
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
  await send('Page.enable');
  const close = () => { ws.close(); proc.kill(); setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 1500); };
  return { send, close };
}

const footer = (lang) => `<div style="font: 8px Arial, sans-serif; color: #8a90a6; width: 100%; padding: 0 14mm; display: flex; justify-content: space-between; direction: ${lang === 'he' ? 'rtl' : 'ltr'};">
  <span>${lang === 'he' ? 'דיסקית – מסמך ארכיטקטורה · 26.11.2026' : 'Diskit – architecture · 26.11.2026'}</span>
  <span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;

const { send, close } = await chrome();
try {
  for (const lang of ['he', 'en']) {
    const html = path.join(os.tmpdir(), `ARCHITECTURE.${lang}.html`);
    fs.writeFileSync(html, page(fs.readFileSync(path.join(DOCS, `ARCHITECTURE.${lang}.md`), 'utf8'), lang));
    await send('Page.navigate', { url: `file:///${html.replace(/\\/g, '/')}` });
    let ok = false;
    for (let i = 0; i < 60 && !ok; i++) {
      await sleep(500);
      try { ok = (await send('Runtime.evaluate', { expression: 'window.__ready', awaitPromise: true, returnByValue: true })).result.value === true; } catch { /* loading */ }
    }
    if (!ok) throw new Error(`${lang}: page did not finish rendering`);
    const svgs = (await send('Runtime.evaluate', { expression: 'document.querySelectorAll("pre.mermaid svg").length', returnByValue: true })).result.value;
    const pdf = await send('Page.printToPDF', {
      printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
      headerTemplate: '<div></div>', footerTemplate: footer(lang),
    });
    const out = path.join(DOCS, `ARCHITECTURE.${lang}.pdf`);
    fs.writeFileSync(out, Buffer.from(pdf.data, 'base64'));
    console.log(`${lang}: ${out} (${svgs} diagrams, ${Math.round(fs.statSync(out).size / 1024)} KB)`);
  }
} finally {
  close();
}
