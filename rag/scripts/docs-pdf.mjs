// Builds shareable PDFs of the architecture document in docs/ (ARCHITECTURE.{he,en}.md).
// Markdown → HTML (marked) with the Mermaid diagrams drawn, printed by a headless Chrome that runs
// with a fresh, throw-away profile (the user's own Chrome and its data are never touched).
// Usage (from rag/): node scripts/docs-pdf.mjs   → docs/{ARCHITECTURE,OVERVIEW}.{he,en}.pdf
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
    .replace(/\[(ARCHITECTURE|OVERVIEW)\.(he|en)\.md\]\((?:ARCHITECTURE|OVERVIEW)\.(?:he|en)\.md\)/g, (_, n, l) => `${n}.${l}.pdf`)
    .replace(/```mermaid\n([\s\S]*?)```/g, (_, code) => `\n<pre class="mermaid">${esc(code)}</pre>\n`);
  return `<!doctype html>
<html lang="${lang}" dir="${rtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<title>${esc((md.match(/^# (.+)$/m) || [])[1] || 'Diskit')}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;700&family=JetBrains+Mono:wght@400&display=swap" rel="stylesheet">
<style>
  /* The site's "coffee and caramel" palette: espresso headings, caramel accents, cream panels. */
  @page { size: A4; margin: 16mm 15mm 18mm; }
  body { font: 10.3pt/1.55 Rubik, Arial, sans-serif; color: #2a1d15; margin: 0; }
  h1 { font-size: 22pt; color: #4a2c19; margin: 0 0 4pt; line-height: 1.2; }
  h2 { font-size: 14.5pt; color: #6b4226; border-bottom: 1.5pt solid #ead8c3; padding-bottom: 3pt; margin: 20pt 0 6pt; break-after: avoid; }
  h3 { font-size: 11.8pt; color: #8a4b22; margin: 12pt 0 4pt; break-after: avoid; }
  p, li { margin: 3pt 0; }
  ul, ol { margin: 3pt 0 6pt; padding-${rtl ? 'right' : 'left'}: 18pt; padding-${rtl ? 'left' : 'right'}: 0; }
  blockquote { margin: 8pt 0 10pt; padding: 7pt 11pt; background: #fbf3ea; border-${rtl ? 'right' : 'left'}: 3pt solid #c0682e; color: #4a3527; border-radius: 4pt; }
  blockquote p { margin: 1pt 0; }
  hr { display: none; }
  code { font-family: 'JetBrains Mono', Consolas, monospace; font-size: 8.6pt; background: #f6eee5; padding: 0 3pt; border-radius: 3pt; direction: ltr; unicode-bidi: isolate; }
  pre { direction: ltr; text-align: left; background: #fbf7f2; border: 1pt solid #ead8c3; border-radius: 6pt; padding: 8pt 10pt; font-size: 8pt; line-height: 1.45; overflow: hidden; white-space: pre-wrap; break-inside: avoid; }
  pre code { background: none; padding: 0; font-size: inherit; }
  pre.mermaid { background: #fff; border: 1pt solid #ead8c3; text-align: center; padding: 6pt; }
  pre.mermaid svg { max-width: 100%; height: auto; max-height: 235mm; }
  table { width: 100%; border-collapse: collapse; margin: 6pt 0 10pt; font-size: 9.3pt; break-inside: auto; }
  tr { break-inside: avoid; }
  th, td { border: 1pt solid #e8d9c8; padding: 4pt 6pt; vertical-align: top; text-align: start; }
  th { background: #f4e6d6; color: #4a2c19; font-weight: 700; }
  tr:nth-child(even) td { background: #fdfaf6; }
  a { color: #a3521f; text-decoration: none; }
  strong { font-weight: 700; }
  /* Cover page: title, subtitle and the document-control table; then the contents on a page of its own. */
  .cover { min-height: 255mm; display: flex; flex-direction: column; justify-content: center; break-after: page; }
  .cover .band { height: 9mm; border-radius: 4pt; background: linear-gradient(120deg, #e9a85a, #cf7436); margin-bottom: 14mm; }
  .cover h1 { font-size: 30pt; }
  .cover h2 { border: 0; font-size: 17pt; color: #c0682e; margin: 0 0 12mm; }
  .cover table { font-size: 10pt; }
  .cover table thead { display: none; }
  .cover td:first-child { width: 32%; background: #f4e6d6; }
  .toc { break-after: page; }
  .toc ol, .toc ul { font-size: 11.5pt; line-height: 1.9; padding-${rtl ? 'right' : 'left'}: 28pt; }
  .chapter-1 { break-before: page; }
  /* "Architecture invariant" notes stand out as a small boxed callout. */
  p.invariant { background: #fdf3e7; border: 1pt solid #ecc9a3; border-${rtl ? 'right' : 'left'}: 3pt solid #c0682e; border-radius: 4pt; padding: 5pt 9pt; margin: 6pt 0 10pt; break-inside: avoid; }
</style>
</head>
<body>
<div id="doc"></div>
<script src="https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js"></script>
<script>
  const doc = document.getElementById('doc');
  doc.innerHTML = marked.parse(${JSON.stringify(body)});
  // Everything before the first rule is the cover; between the first and second rule, the contents.
  const parts = [[]];
  for (const node of [...doc.childNodes]) { if (node.nodeName === 'HR') parts.push([]); else parts[parts.length - 1].push(node); }
  const wrap = (nodes, cls) => { const s = document.createElement('section'); s.className = cls; nodes.forEach((n) => s.appendChild(n)); return s; };
  if (parts.length > 2) {
    const cover = wrap(parts[0], 'cover');
    const band = document.createElement('div'); band.className = 'band'; cover.prepend(band);
    doc.replaceChildren(cover, wrap(parts[1], 'toc'), ...parts.slice(2).flat());
    doc.querySelector('.toc ~ h2')?.classList.add('chapter-1');
  }
  for (const s of doc.querySelectorAll('p > strong:first-child')) {
    if (/^(חוק ארכיטקטורה|Architecture invariant)/.test(s.textContent)) s.parentElement.classList.add('invariant');
  }
  mermaid.initialize({ startOnLoad: false, theme: 'base', fontFamily: 'Arial, sans-serif', themeVariables: { fontFamily: 'Arial, sans-serif', fontSize: '14px', primaryColor: '#f8ecdf', primaryBorderColor: '#c0682e', primaryTextColor: '#2a1d15', lineColor: '#8a5a3a', secondaryColor: '#fdf7f0', tertiaryColor: '#fffaf5', clusterBkg: '#fdf8f3', clusterBorder: '#d9b99a', edgeLabelBackground: '#ffffff', actorBkg: '#f8ecdf', actorBorder: '#c0682e', noteBkgColor: '#fbf3ea' }, flowchart: { htmlLabels: false, wrappingWidth: 260, padding: 12 },
    // Sequence diagrams: wrapped messages and tight columns, so a full pipeline still reads at A4 width.
    sequence: { wrap: true, mirrorActors: false, actorMargin: 30, width: 104, height: 44, boxMargin: 6, messageMargin: 24, messageFontSize: 16, actorFontSize: 15, noteFontSize: 15 } });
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

// Version and date come from the document-control table at the top of the Markdown.
const meta = (md) => ({
  version: (md.match(/\*\*(?:גרסת מסמך|Document version)\*\* \| ([^|\n]+)/) || [])[1]?.trim() || '',
  date: (md.match(/\*\*(?:תאריך|Date)\*\* \| ([^|\n]+)/) || [])[1]?.trim() || '',
});
const FOOTER_TITLE = {
  ARCHITECTURE: { he: 'דיסקית – מסמך ארכיטקטורה', en: 'Diskit – architecture document' },
  OVERVIEW: { he: 'דיסקית – סקירת ארכיטקטורה', en: 'Diskit – architecture overview' },
};
const footer = (name, lang, { version, date }) => `<div style="font: 8px Arial, sans-serif; color: #9a8573; width: 100%; padding: 0 15mm; display: flex; justify-content: space-between; direction: ${lang === 'he' ? 'rtl' : 'ltr'};">
  <span>${FOOTER_TITLE[name][lang]} · ${lang === 'he' ? 'גרסה' : 'version'} ${version} · ${date}</span>
  <span style="direction: ltr;"><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;

const { send, close } = await chrome();
try {
  for (const [name, lang] of ['ARCHITECTURE'].flatMap((n) => [[n, 'he'], [n, 'en']])) {
    const html = path.join(os.tmpdir(), `${name}.${lang}.html`);
    const md = fs.readFileSync(path.join(DOCS, `${name}.${lang}.md`), 'utf8');
    fs.writeFileSync(html, page(md, lang));
    await send('Page.navigate', { url: `file:///${html.replace(/\\/g, '/')}` });
    let ok = false;
    for (let i = 0; i < 60 && !ok; i++) {
      await sleep(500);
      try { ok = (await send('Runtime.evaluate', { expression: 'window.__ready', awaitPromise: true, returnByValue: true })).result.value === true; } catch { /* loading */ }
    }
    if (!ok) throw new Error(`${name}.${lang}: page did not finish rendering`);
    const svgs = (await send('Runtime.evaluate', { expression: 'document.querySelectorAll("pre.mermaid svg").length', returnByValue: true })).result.value;
    const pdf = await send('Page.printToPDF', {
      printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
      headerTemplate: '<div></div>', footerTemplate: footer(name, lang, meta(md)),
    });
    const out = path.join(DOCS, `${name}.${lang}.pdf`);
    fs.writeFileSync(out, Buffer.from(pdf.data, 'base64'));
    console.log(`${name}.${lang}: ${out} (${svgs} diagrams, ${Math.round(fs.statSync(out).size / 1024)} KB)`);
  }
} finally {
  close();
}
