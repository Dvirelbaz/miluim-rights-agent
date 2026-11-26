// Writing chunks to the two indexes, and the scheduled refresh that keeps them current.

import { embed, embedInput } from './search.js';
import { indexText, stemText, sha1 } from './text.js';
import { SITES, fetchHtml, extractPage, pageChunks, pageUrl } from './crawl.js';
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

// One page: re-fetch, compare the content hash, and replace its chunks only when it changed.
export async function refreshPage(env, site, url) {
  const now = new Date().toISOString();
  let html;
  try {
    html = await fetchHtml(url);
  } catch (e) {
    await env.DB.batch([
      env.DB.prepare('UPDATE pages SET status = ?2, checked_at = ?3 WHERE url = ?1').bind(url, String(e.message).slice(0, 100), now),
      logChange(env, url, 'error', e.message),
    ]);
    return { url, kind: 'error' };
  }
  const page = extractPage(site, url, html);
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
    logChange(env, url, old ? 'changed' : 'new', `${page.title}: ${chunks.length} chunks`),
  ]);
  return { url, kind: old ? 'changed' : 'new', chunks: chunks.length };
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

// Scheduled refresh. The Free plan allows 50 outbound fetches per run, so each run re-checks a
// small batch of the pages not checked for 6 days (oldest first) and looks at one seed page per
// site for new links. Run daily, every page is re-checked about once a week.
export async function scheduledRefresh(env, { batch = 8 } = {}) {
  const results = [await refreshKb(env).then((r) => ({ url: 'kb://rights', ...r }))];
  const cutoff = new Date(Date.now() - 6 * 86400000).toISOString();
  const due = await env.DB.prepare(
    "SELECT url, site FROM pages WHERE site != 'kb' AND (checked_at IS NULL OR checked_at < ?1) ORDER BY checked_at LIMIT ?2",
  ).bind(cutoff, batch).all();
  for (const row of due.results || []) {
    const site = SITES.find((s) => s.id === row.site);
    if (site) results.push(await refreshPage(env, site, row.url));
  }
  // Discovery: new pages linked from a seed (rotating by day) are queued as never-checked.
  const day = Math.floor(Date.now() / 86400000);
  for (const site of SITES) {
    const seed = site.seeds[day % site.seeds.length];
    try {
      const page = extractPage(site, pageUrl(site, seed), await fetchHtml(pageUrl(site, seed)));
      const known = await env.DB.prepare('SELECT COUNT(*) AS n FROM pages WHERE site = ?1').bind(site.id).first();
      const room = Math.max(0, site.max + 20 - (known?.n || 0));
      const stmts = page.links.slice(0, room).map((p) => env.DB.prepare(
        "INSERT OR IGNORE INTO pages (url, site, title, status, checked_at) VALUES (?1, ?2, '', 'queued', NULL)",
      ).bind(pageUrl(site, p), site.id));
      if (stmts.length) await env.DB.batch(stmts);
    } catch (e) {
      results.push({ url: seed, kind: 'error', detail: e.message });
    }
  }
  return results;
}
