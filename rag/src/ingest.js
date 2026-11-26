// Writing chunks to the two indexes, and the scheduled refresh that keeps them current.

import { embed, embedInput } from './search.js';
import { indexText, stemText, sha1 } from './text.js';
import { SITES, extractPage, pageChunks, pageUrl, fetchUrl } from './crawl.js';
import { createPoliteFetch, WEEK_MS } from './polite.js';
import { kbChunks } from './kbchunks.js';

const EMBED_BATCH = 25;

const ftsInsert = (env, c) => env.DB.prepare('INSERT INTO chunks_fts (id, head, body, stems) VALUES (?1, ?2, ?3, ?4)')
  .bind(c.id, indexText(`${c.title} ${c.heading}`), indexText(c.text), stemText(`${c.heading}
${c.text}`));

// Rebuilds the keyword index from the chunks table (after a tokenizer change), no re-embedding.
export async function rebuildFts(env) {
  const rows = (await env.DB.prepare('SELECT id, title, heading, text FROM chunks').all()).results || [];
  await env.DB.prepare('DELETE FROM chunks_fts').run();
  for (let i = 0; i < rows.length; i += 50) await env.DB.batch(rows.slice(i, i + 50).map((c) => ftsInsert(env, c)));
  return rows.length;
}

export async function upsertChunks(env, chunks) {
  const now = new Date().toISOString();
  for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
    const batch = chunks.slice(i, i + EMBED_BATCH);
    const vectors = await embed(env, batch.map(embedInput));
    await env.VECTORIZE.upsert(batch.map((c, j) => ({ id: c.id, values: vectors[j], metadata: { url: c.url, site: c.site } })));
    const stmts = [];
    for (const c of batch) {
      stmts.push(env.DB.prepare(
        'INSERT OR REPLACE INTO chunks (id, url, site, source, title, heading, topic, date, text, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)',
      ).bind(c.id, c.url, c.site, c.source, c.title, c.heading, c.topic, c.date, c.text, now));
      stmts.push(env.DB.prepare('DELETE FROM chunks_fts WHERE id = ?1').bind(c.id));
      stmts.push(ftsInsert(env, c));
    }
    await env.DB.batch(stmts);
  }
  return chunks.length;
}

export async function removeChunks(env, ids) {
  if (!ids.length) return 0;
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    await env.VECTORIZE.deleteByIds(part);
    await env.DB.batch(part.flatMap((id) => [
      env.DB.prepare('DELETE FROM chunks WHERE id = ?1').bind(id),
      env.DB.prepare('DELETE FROM chunks_fts WHERE id = ?1').bind(id),
    ]));
  }
  return ids.length;
}

export async function savePages(env, pages) {
  const stmts = pages.map((p) => env.DB.prepare(
    `INSERT INTO pages (url, site, title, hash, date, status, checked_at, changed_at) VALUES (?1,?2,?3,?4,?5,'ok',?6,?6)
     ON CONFLICT(url) DO UPDATE SET title=?3, hash=?4, date=?5, status='ok', checked_at=?6`,
  ).bind(p.url, p.site, p.title, p.hash, p.date, p.fetchedAt || new Date().toISOString()));
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
}

const logChange = (env, url, kind, detail = '') =>
  env.DB.prepare('INSERT INTO changes (at, url, kind, detail) VALUES (?1, ?2, ?3, ?4)').bind(new Date().toISOString(), url, kind, String(detail).slice(0, 500));

// One page: re-fetch (politely), compare the content hash, and replace its chunks only when it
// changed. Pages that link onward queue the new reserve-duty pages they link to.
export async function refreshPage(env, site, url, politeFetch) {
  const now = new Date().toISOString();
  const path = decodeURI(new URL(url).pathname);
  let html;
  try {
    html = await politeFetch(fetchUrl(site, path), { expect: site.api ? 'json' : 'html' });
  } catch (e) {
    if (e.code === 'too_soon') return { url, kind: 'too_soon' };
    await env.DB.batch([
      env.DB.prepare('UPDATE pages SET status = ?2, checked_at = ?3 WHERE url = ?1').bind(url, `${e.code || 'error'}: ${String(e.message).slice(0, 90)}`, now),
      logChange(env, url, e.code === 'blocked' ? 'blocked' : 'error', e.message),
    ]);
    return { url, kind: e.code || 'error', detail: e.message };
  }
  const page = extractPage(site, url, html);
  if (/^הקפאה:/.test(page.title)) return { url, kind: 'frozen' };
  if (site.depth > 0 && page.links.length) await queueLinks(env, site, page.links);
  const text = page.sections.map((s) => `${s.heading}\n${s.lines.join('\n')}`).join('\n');
  const hash = await sha1(text);
  const old = await env.DB.prepare('SELECT hash FROM pages WHERE url = ?1').bind(url).first();
  if (old && old.hash === hash) {
    await env.DB.prepare("UPDATE pages SET status = 'ok', checked_at = ?2 WHERE url = ?1").bind(url, now).run();
    return { url, kind: 'same' };
  }
  const chunks = page.sections.length ? await pageChunks(site, url, page, now) : [];
  const before = await env.DB.prepare('SELECT id FROM chunks WHERE url = ?1 AND site = ?2').bind(url, site.id).all();
  const keep = new Set(chunks.map((c) => c.id));
  await removeChunks(env, (before.results || []).map((r) => r.id).filter((id) => !keep.has(id)));
  if (chunks.length) await upsertChunks(env, chunks);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO pages (url, site, title, hash, date, status, checked_at, changed_at) VALUES (?1,?2,?3,?4,?5,'ok',?6,?6)
       ON CONFLICT(url) DO UPDATE SET title=?3, hash=?4, date=?5, status='ok', checked_at=?6, changed_at=?6`,
    ).bind(url, site.id, page.title, hash, page.date, now),
    logChange(env, url, old?.hash ? 'changed' : 'new', `${page.title}: ${chunks.length} chunks`),
  ]);
  return { url, kind: old?.hash ? 'changed' : 'new', chunks: chunks.length };
}

async function queueLinks(env, site, links) {
  const known = await env.DB.prepare('SELECT COUNT(*) AS n FROM pages WHERE site = ?1').bind(site.id).first();
  const room = Math.max(0, site.max + 20 - (known?.n || 0));
  const stmts = links.slice(0, room).map((p) => env.DB.prepare(
    "INSERT OR IGNORE INTO pages (url, site, title, status, checked_at) VALUES (?1, ?2, '', 'queued', NULL)",
  ).bind(pageUrl(site, p), site.id));
  if (stmts.length) await env.DB.batch(stmts);
}

// The crawl guard's state in D1 (see src/polite.js): per-host block flag and request time,
// per-URL last fetch (the once-a-week rule).
export function d1GuardStore(env) {
  return {
    getHost: (host) => env.DB.prepare('SELECT blocked_at AS blockedAt, reason, last_request_at AS lastRequestAt FROM crawl_hosts WHERE host = ?1').bind(host).first(),
    setHost: async (host, p) => {
      await env.DB.prepare(
        `INSERT INTO crawl_hosts (host, blocked_at, reason, last_request_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(host) DO UPDATE SET blocked_at = COALESCE(?2, blocked_at), reason = COALESCE(?3, reason), last_request_at = COALESCE(?4, last_request_at)`,
      ).bind(host, p.blockedAt ?? null, p.reason ?? null, p.lastRequestAt ?? null).run();
    },
    lastFetched: async (url) => (await env.DB.prepare('SELECT fetched_at FROM fetch_log WHERE url = ?1').bind(url).first())?.fetched_at || null,
    markFetched: async (url, iso) => {
      await env.DB.prepare('INSERT INTO fetch_log (url, fetched_at) VALUES (?1, ?2) ON CONFLICT(url) DO UPDATE SET fetched_at = ?2').bind(url, iso).run();
    },
  };
}

// The hand-checked KB ships with the code: re-index it when its content hash changes (after a deploy).
export async function refreshKb(env) {
  const chunks = await kbChunks();
  const hash = await sha1(JSON.stringify(chunks.map((c) => [c.id, c.text, c.url])));
  const old = await env.DB.prepare("SELECT hash FROM pages WHERE url = 'kb://rights'").first();
  if (old && old.hash === hash) return { kind: 'same' };
  const before = await env.DB.prepare("SELECT id FROM chunks WHERE site = 'kb'").all();
  const keep = new Set(chunks.map((c) => c.id));
  await removeChunks(env, (before.results || []).map((r) => r.id).filter((id) => !keep.has(id)));
  await upsertChunks(env, chunks);
  await savePages(env, [{ url: 'kb://rights', site: 'kb', title: 'מאגר הזכויות', hash, date: chunks[0]?.date }]);
  await logChange(env, 'kb://rights', old ? 'changed' : 'new', `${chunks.length} chunks`).run();
  return { kind: old ? 'changed' : 'new', chunks: chunks.length };
}

// Scheduled refresh (daily cron). Each run re-checks a small batch of pages not checked for a
// week (oldest first), through the polite fetcher: ≥10 s between requests to a host, each page at
// most once a week, and a site that refuses us is stopped and recorded, never retried.
export async function scheduledRefresh(env, { batch = 8 } = {}) {
  const results = [await refreshKb(env).then((r) => ({ url: 'kb://rights', ...r }))];
  const politeFetch = createPoliteFetch(d1GuardStore(env), { log: (e) => console.log('crawl guard', JSON.stringify(e)) });
  const cutoff = new Date(Date.now() - WEEK_MS).toISOString();
  const due = await env.DB.prepare(
    "SELECT url, site FROM pages WHERE site != 'kb' AND (checked_at IS NULL OR checked_at < ?1) ORDER BY checked_at LIMIT ?2",
  ).bind(cutoff, batch).all();
  const stopped = new Set();
  for (const row of due.results || []) {
    const site = SITES.find((s) => s.id === row.site);
    if (!site || stopped.has(site.id)) continue;
    const r = await refreshPage(env, site, row.url, politeFetch);
    results.push(r);
    if (r.kind === 'blocked') stopped.add(site.id);
  }
  return results;
}
