// Small UTF-8-safe client for the local Worker (Windows curl mangles Hebrew arguments).
//   node scripts/ask.mjs search "מענק עוסקים"           → hybrid search results
//   node scripts/ask.mjs chat "כמה מקבלים על כביש 6?" [--chain spec] [--mode tools]  → one agent answer
import { readFile } from 'node:fs/promises';

const [cmd, text, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []));
const base = opt.base || 'http://127.0.0.1:8788';
const vars = await readFile(new URL('../.dev.vars', import.meta.url), 'utf8');
const token = /^ADMIN_TOKEN=(.+)$/m.exec(vars)?.[1]?.trim();

if (cmd === 'search') {
  const r = await fetch(`${base}/api/admin/search?q=${encodeURIComponent(text)}&k=${opt.k || 6}`, { headers: { authorization: `Bearer ${token}` } });
  for (const h of await r.json()) console.log(h.score.toFixed(4), h.via.join('+').padEnd(14), h.site.padEnd(8), `${h.title.slice(0, 55)} › ${h.heading.slice(0, 45)}`);
} else if (cmd === 'chat') {
  const r = await fetch(`${base}/api/eval`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: text, chain: opt.chain, mode: opt.mode }) });
  const out = await r.json();
  if (out.error) { console.log('ERROR', out); process.exit(1); }
  console.log(out.text, '\n');
  for (const s of out.sources) console.log(`[${s.n}] ${s.title} – ${decodeURI(s.url)}`);
  console.log(`\nmodel=${out.model} tools=${out.tools.join('+')} ms=${out.ms} tokens=${JSON.stringify(out.usage)} unsure=${out.unsure}`);
  for (const t of out.trace) if (t.type === 'fallback') console.log('fallback:', t.model, t.error);
} else {
  console.log('usage: node scripts/ask.mjs search|chat "text"');
}
