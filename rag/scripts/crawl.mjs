// Crawls the sources through the crawl guard (src/polite.js) and writes the corpus:
// data/pages.json (one record per page) and data/chunks.json (heading chunks + the site's KB).
//
//   node scripts/crawl.mjs [siteId ...]      crawl (pages read in the last week are kept as they are)
//   node scripts/crawl.mjs --from-cache      re-extract from data/cache/ without any request
//   node scripts/crawl.mjs --status          show the guard: blocked hosts, pages per week
//   node scripts/crawl.mjs --unblock <host>  a person, after checking why a site refused us
//
// Guard rules: allowlisted public pages only, each at most once a week, ≥10 s between requests to
// a host, identified as a bot, and a refusal stops that site for good (no retries, no workaround).
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { SITES, crawlSite, pageChunks, extractPage } from '../src/crawl.js';
import { kbChunks } from '../src/kbchunks.js';
import { createPoliteFetch, MIN_DELAY_MS, BOT_UA } from '../src/polite.js';
import { sha1 } from '../src/text.js';
import { fileGuardStore } from './guard-store.mjs';

const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const store = await fileGuardStore();
const data = (f) => new URL(`../data/${f}`, import.meta.url);
const readJSON = async (f, d) => { try { return JSON.parse(await readFile(data(f), 'utf8')); } catch { return d; } };

if (flag('--status')) {
  const st = store.state();
  console.log('hosts:', JSON.stringify(st.hosts, null, 1));
  const week = Date.now() - 7 * 86400000;
  console.log('pages fetched in the last 7 days:', Object.values(st.fetched).filter((t) => Date.parse(t) > week).length, 'of', Object.keys(st.fetched).length);
  process.exit(0);
}
if (flag('--unblock')) {
  const host = argv[argv.indexOf('--unblock') + 1];
  await store.unblock(host);
  console.log(`unblocked ${host} – only do this after checking that the site allows our bot`);
  process.exit(0);
}

const fromCache = flag('--from-cache');
const want = argv.filter((a) => !a.startsWith('--'));
const sites = SITES.filter((s) => !want.length || want.includes(s.id));
const now = new Date().toISOString();
const t0 = Date.now();
await mkdir(data('cache/'), { recursive: true });
const cacheFile = async (url) => data(`cache/${(await sha1(url)).slice(0, 24)}.txt`);

const oldPages = await readJSON('pages.json', []);
const oldChunks = await readJSON('chunks.json', []);
const pages = new Map(oldPages.map((p) => [p.url, p]));
const chunksByUrl = new Map();
for (const c of oldChunks.filter((x) => x.site !== 'kb')) (chunksByUrl.get(c.url) || chunksByUrl.set(c.url, []).get(c.url)).push(c);

console.log(fromCache ? 'Re-extracting from data/cache (no requests).' : `Bot: ${BOT_UA}\nAt least ${MIN_DELAY_MS / 1000}s between requests to a host; pages read in the last week are skipped.`);
const counts = {};
for (const site of sites) {
  const c = (counts[site.id] = { fetched: 0, skippedWeek: 0, refused: 0, errors: 0 });
  console.log(`\n== ${site.name} (${site.id}): up to ${site.max} pages`);
  let got = [];
  if (fromCache) {
    for (const p of oldPages.filter((x) => x.site === site.id)) {
      try {
        const raw = await readFile(await cacheFile(p.url), 'utf8');
        const page = extractPage(site, p.url, raw);
        got.push({ ...p, ...page });
      } catch { /* not cached: keep the old chunks */ }
    }
  } else {
    let n = 0;
    got = await crawlSite(site, {
      politeFetch: createPoliteFetch(store, { log: (e) => console.log(`  !! ${e.type}: ${e.host} – ${e.reason}`) }),
      onRaw: async (url, raw) => writeFile(await cacheFile(url), raw),
      onPage: (e) => {
        n += 1;
        const secs = ((Date.now() - t0) / 1000).toFixed(0);
        if (e.ok) c.fetched += 1;
        else if (e.code === 'too_soon') c.skippedWeek += 1;
        else if (e.code === 'blocked' || e.code === 'not_allowed') c.refused += 1;
        else c.errors += 1;
        if (e.code === 'too_soon') return; // quiet: expected for pages read this week
        console.log(e.ok ? `  [${n}] ok  ${e.chars} chars, ${e.sections} sections – ${e.title}  (${secs}s)` : `  [${n}] ${e.code || 'ERR'} ${e.error} – ${decodeURI(e.url)}  (${secs}s)`);
      },
    });
  }
  for (const p of got) {
    const text = p.sections.map((s) => `${s.heading}\n${s.lines.join('\n')}`).join('\n');
    pages.set(p.url, { site: p.site || site.id, url: p.url, title: p.title, date: p.date, hash: await sha1(text), chars: text.length, fetchedAt: p.fetchedAt || now });
    chunksByUrl.set(p.url, await pageChunks(site, p.url, p, now));
  }
  console.log(`  -> ${site.id}: ${JSON.stringify(c)}`);
}

const all = [...[...chunksByUrl.values()].flat(), ...(await kbChunks())];
await writeFile(data('pages.json'), JSON.stringify([...pages.values()], null, 1));
await writeFile(data('chunks.json'), JSON.stringify(all, null, 1));
const bySite = all.reduce((m, x) => ((m[x.site] = (m[x.site] || 0) + 1), m), {});
console.log(`\nDONE in ${((Date.now() - t0) / 1000).toFixed(0)}s: ${pages.size} pages, ${all.length} chunks`, bySite);
const blocked = Object.entries(store.state().hosts).filter(([, h]) => h.blockedAt);
if (blocked.length) console.log('BLOCKED (not retried):', blocked.map(([h, v]) => `${h}: ${v.reason}`).join('; '));
