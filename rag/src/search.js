// Hybrid retrieval: Vectorize (bge-m3 embeddings) + D1 FTS5 keywords, merged with
// reciprocal rank fusion. Exact Hebrew terms ("מענק עוסקים", "צו 8") come in through FTS,
// paraphrases through the vectors.

import { ftsQuery, cleanHebrew } from './text.js';

export const EMBED_MODEL = '@cf/baai/bge-m3';
const RRF_K = 60;

export async function embed(env, texts) {
  const r = await env.AI.run(EMBED_MODEL, { text: texts });
  const data = r?.data || r?.response?.data;
  if (!Array.isArray(data) || data.length !== texts.length) throw new Error('embedding failed');
  return data;
}

// Text that gets embedded for a chunk: where it sits + what it says.
export const embedInput = (c) => `${c.title} › ${c.heading}\n${c.text}`.slice(0, 2000);

export async function vectorSearch(env, query, topK = 20) {
  const [vec] = await embed(env, [query]);
  const r = await env.VECTORIZE.query(vec, { topK, returnMetadata: 'none' });
  return (r.matches || []).map((m) => ({ id: m.id, score: m.score }));
}

export async function keywordSearch(env, query, topK = 20) {
  const q = ftsQuery(query);
  if (!q) return [];
  // bm25 weights per column: id (unindexed), head ×2, body ×1, stems ×1.5. Lower bm25 = better.
  const r = await env.DB.prepare(
    'SELECT id, bm25(chunks_fts, 0, 2.0, 1.0, 1.5) AS s FROM chunks_fts WHERE chunks_fts MATCH ?1 ORDER BY s LIMIT ?2',
  ).bind(q, topK).all();
  return (r.results || []).map((x) => ({ id: x.id, score: -x.s }));
}

export function rrf(lists, weights = []) {
  const score = new Map();
  lists.forEach((list, li) => {
    const w = weights[li] ?? 1;
    list.forEach((item, rank) => score.set(item.id, (score.get(item.id) || 0) + w / (RRF_K + rank + 1)));
  });
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([id, s]) => ({ id, score: s }));
}

// Returns the best passages, at most `perUrl` from one page so one long page can't crowd out
// the others. `sites` optionally limits to some sources.
export async function hybridSearch(env, query, { k = 6, perUrl = 2, sites } = {}) {
  const q = cleanHebrew(query).slice(0, 300);
  const [vec, kw] = await Promise.all([
    vectorSearch(env, q).catch((e) => { console.log('vector search failed', e.message); return []; }),
    keywordSearch(env, q).catch((e) => { console.log('keyword search failed', e.message); return []; }),
  ]);
  const fused = rrf([vec, kw]);
  if (!fused.length) return [];
  const ids = fused.slice(0, 30).map((x) => x.id);
  const rows = await env.DB.prepare(
    `SELECT id, url, site, source, title, heading, topic, date, text FROM chunks WHERE id IN (${ids.map(() => '?').join(',')})`,
  ).bind(...ids).all();
  const byId = new Map((rows.results || []).map((r) => [r.id, r]));
  const perPage = {};
  const out = [];
  for (const f of fused) {
    const c = byId.get(f.id);
    if (!c || (sites && !sites.includes(c.site))) continue;
    perPage[c.url] = (perPage[c.url] || 0) + 1;
    if (perPage[c.url] > perUrl) continue;
    out.push({ ...c, score: Number(f.score.toFixed(4)), via: [vec.some((v) => v.id === c.id) && 'vector', kw.some((v) => v.id === c.id) && 'keyword'].filter(Boolean) });
    if (out.length >= k) break;
  }
  return out;
}
