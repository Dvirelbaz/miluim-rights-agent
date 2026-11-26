// Sends data/chunks.json + data/pages.json to a running Worker, which embeds and indexes them.
// Usage: node scripts/ingest.mjs [baseUrl] [--site id]   (default http://127.0.0.1:8788; token from .dev.vars)
import { readFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const siteArg = args.includes('--site') ? args[args.indexOf('--site') + 1] : null;
const base = args.find((a) => a.startsWith('http')) || 'http://127.0.0.1:8788';
const vars = await readFile(new URL('../.dev.vars', import.meta.url), 'utf8');
const token = process.env.ADMIN_TOKEN || /^ADMIN_TOKEN=(.+)$/m.exec(vars)?.[1]?.trim();
const chunks = JSON.parse(await readFile(new URL('../data/chunks.json', import.meta.url), 'utf8')).filter((c) => !siteArg || c.site === siteArg);
const pages = JSON.parse(await readFile(new URL('../data/pages.json', import.meta.url), 'utf8')).filter((p) => !siteArg || p.site === siteArg);
const BATCH = 50;
const t0 = Date.now();
for (let i = 0; i < chunks.length; i += BATCH) {
  const body = { chunks: chunks.slice(i, i + BATCH), pages: i === 0 ? pages : [] };
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(`${base}/api/admin/ingest`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const out = await r.text();
    if (r.ok) { console.log(`[${Math.min(i + BATCH, chunks.length)}/${chunks.length}] ok ${out} (${((Date.now() - t0) / 1000).toFixed(0)}s)`); break; }
    console.log(`[${i}] HTTP ${r.status} attempt ${attempt}: ${out.slice(0, 200)}`);
    if (attempt >= 3) process.exit(1);
    await new Promise((res) => setTimeout(res, 3000 * attempt));
  }
}
console.log('DONE', chunks.length, 'chunks');
