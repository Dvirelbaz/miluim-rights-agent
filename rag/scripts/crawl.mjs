// Crawls all sources and writes the corpus: data/pages.json (one record per page, with its hash)
// and data/chunks.json (heading-based chunks + the site's hand-checked rights KB).
// Usage: node scripts/crawl.mjs [siteId ...]
import { writeFile, readFile } from 'node:fs/promises';
import { SITES, crawlSite, pageChunks } from '../src/crawl.js';
import { kbChunks } from '../src/kbchunks.js';

const want = process.argv.slice(2);
const sites = SITES.filter((s) => !want.length || want.includes(s.id));
const now = new Date().toISOString();
const t0 = Date.now();

let oldPages = [];
try { oldPages = JSON.parse(await readFile(new URL('../data/pages.json', import.meta.url), 'utf8')); } catch { /* first run */ }

const pages = [];
const chunks = [];
for (const site of sites) {
  console.log(`\n== ${site.name} (${site.id}): up to ${site.max} pages`);
  let n = 0;
  const got = await crawlSite(site, {
    onPage: (e) => {
      n += 1;
      const secs = ((Date.now() - t0) / 1000).toFixed(0);
      console.log(e.ok ? `  [${n}] ok  ${e.chars} chars, ${e.sections} sections – ${e.title}  (${secs}s)` : `  [${n}] ERR ${e.error} – ${decodeURI(e.url)}`);
    },
  });
  for (const p of got) {
    pages.push({ site: p.site, url: p.url, title: p.title, date: p.date, hash: p.hash, chars: p.chars, fetchedAt: now });
    chunks.push(...(await pageChunks(site, p.url, p, now)));
  }
}
// Keep pages of sites not crawled this run.
for (const p of oldPages) if (!sites.some((s) => s.id === p.site)) pages.push(p);

const kb = await kbChunks();
let old = [];
try { old = JSON.parse(await readFile(new URL('../data/chunks.json', import.meta.url), 'utf8')); } catch { /* first run */ }
const keep = old.filter((c) => c.site !== 'kb' && !sites.some((s) => s.id === c.site));
const all = [...keep, ...chunks, ...kb];

await writeFile(new URL('../data/pages.json', import.meta.url), JSON.stringify(pages, null, 1));
await writeFile(new URL('../data/chunks.json', import.meta.url), JSON.stringify(all, null, 1));
const bySite = all.reduce((m, c) => ((m[c.site] = (m[c.site] || 0) + 1), m), {});
console.log(`\nDONE in ${((Date.now() - t0) / 1000).toFixed(0)}s: ${pages.length} pages, ${all.length} chunks`, bySite);
