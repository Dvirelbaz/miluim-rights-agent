// miluim-rag Worker: a Hebrew tool-calling RAG agent for reservists' rights.
// Separate from the live site (Worker "miluim-rights"); it reuses that site's rules and KB.
//
//   POST /api/chat           { sid, message }  → text/event-stream (status / delta / reset / final)
//   POST /api/document       { sid, image }    → reads form 3010 (image already redacted in the browser)
//   POST /api/reset          { sid }           → forgets the conversation
//   POST /api/admin/ingest   { chunks, pages } → index chunks          (Bearer ADMIN_TOKEN)
//   POST /api/admin/refresh                    → run the scheduled refresh now (Bearer ADMIN_TOKEN)
//   POST /api/admin/rebuild-fts                → rebuild the keyword index from D1 (Bearer ADMIN_TOKEN)
//   POST /api/admin/unblock?host=…            → a person re-allows a host that refused us (Bearer ADMIN_TOKEN)
//   GET  /api/admin/status                     → corpus counts + recent changes (Bearer ADMIN_TOKEN)
//   POST /api/eval           { question, chain, mode, profile } → one answer as JSON (only with ALLOW_EVAL=1)

import { DurableObject } from 'cloudflare:workers';
import { runAgent } from './agent.js';
import { converse } from './conversation.js';
import { FIELDS } from './core/kb/fields.js';
import { upsertChunks, savePages, scheduledRefresh, rebuildFts } from './ingest.js';
import { readServiceImage, DATA_URL } from './vision.js';
import { sanitizeProfile } from './tools.js';
import { hybridSearch, vectorSearch, keywordSearch } from './search.js';
import { ftsQuery } from './text.js';
import { describePeriods } from '../public/service.js';
import { cleanPeriods } from './core/periods.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});
const SID = /^[a-zA-Z0-9-]{16,64}$/;
const DAILY_MESSAGES = 40; // per conversation – the free model quotas are shared by everyone
const IDLE_WIPE_MS = 24 * 3600 * 1000; // conversations are forgotten a day after the last message

async function readJSON(request, max) {
  const raw = await request.text();
  if (raw.length > max) throw Object.assign(new Error('too_long'), { status: 413 });
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('bad_request'), { status: 400 }); }
}

const isAdmin = (request, env) => !!env.ADMIN_TOKEN && request.headers.get('authorization') === `Bearer ${env.ADMIN_TOKEN}`;

// ───────── per-visitor daily limits ─────────
// A new conversation id is free to make, so the free model quotas are also guarded per network
// address. The address is never stored: only a salted hash (with the date) names the counter.
// Dvir, 26.11.2026: 5 form readings a day. Local testing may raise them (TEST_DOC_LIMIT in rag/.env),
// but only when ALLOW_EVAL=1 – which production never has – so the live site always keeps these.
const IP_LIMITS = { chat: 60, document: 5 };
// Local testing only (ALLOW_EVAL=1, never set on the live site): TEST_DOC_LIMIT / TEST_CHAT_LIMIT.
const TEST_LIMIT = { document: 'TEST_DOC_LIMIT', chat: 'TEST_CHAT_LIMIT' };
const limitFor = (env, kind) => (env.ALLOW_EVAL === '1' && Number(env[TEST_LIMIT[kind]]) > 0 ? Number(env[TEST_LIMIT[kind]]) : IP_LIMITS[kind]);
// Dvir, 26.11.2026: 200 messages a day for our own testing only; every other address keeps 60.
// Testing is recognized by a private key (secret TESTER_KEY), sent by the page as the header
// x-tester-key once it was opened with ?tester=<key>. No address is stored or allow-listed.
const TESTER_CHAT_LIMIT = 200;
function isTester(request, env) {
  const k = request.headers.get('x-tester-key') || '';
  const secret = env.TESTER_KEY || '';
  if (secret.length < 24 || k.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < k.length; i++) diff |= k.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}

export class IpLimiter extends DurableObject {
  async fetch(request) {
    const { kind, max } = await request.json();
    const used = (await this.ctx.storage.get(kind)) || 0;
    if (used >= max) return json({ ok: false, used });
    await this.ctx.storage.put(kind, used + 1);
    await this.ctx.storage.setAlarm(Date.now() + 2 * 24 * 3600 * 1000); // counters vanish after 2 days
    return json({ ok: true, used: used + 1 });
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

async function underIpLimit(request, env, kind, max = limitFor(env, kind)) {
  if (!env.LIMITER) return true;
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const day = new Date().toISOString().slice(0, 10);
  const data = new TextEncoder().encode(`${env.ADMIN_TOKEN || 'miluim-rag'}|${ip}|${day}`);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const r = await env.LIMITER.get(env.LIMITER.idFromName(hash)).fetch('https://limiter/', { method: 'POST', body: JSON.stringify({ kind, max }) });
  return (await r.json()).ok;
}

// ───────── one conversation ─────────
export class ChatSession extends DurableObject {
  async load() {
    return (await this.ctx.storage.get('state')) || { history: [], profile: {}, doc: null, day: '', count: 0 };
  }

  async save(state) {
    await this.ctx.storage.put('state', state);
    await this.ctx.storage.setAlarm(Date.now() + IDLE_WIPE_MS);
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }

  async fetch(request) {
    const url = new URL(request.url);
    const body = await request.json();
    if (url.pathname === '/reset') {
      await this.ctx.storage.deleteAll();
      return json({ ok: true });
    }
    const state = await this.load();
    if (url.pathname === '/document') {
      state.doc = body.reading;
      await this.save(state);
      return json({ ok: true });
    }
    // /chat
    const today = new Date().toISOString().slice(0, 10);
    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();
    const enc = new TextEncoder();
    const send = (ev) => writer.write(enc.encode(`data: ${JSON.stringify(ev)}\n\n`)).catch(() => {});
    const sse = () => new Response(readable, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' } });

    // The page resends a message when the connection dropped. If the first copy did arrive (only the
    // reply was lost), it is not handled twice – the saved reply is sent again.
    const mid = typeof body.mid === 'string' && /^[\w-]{8,64}$/.test(body.mid) ? body.mid : null;
    if (mid && state.last?.mid === mid) {
      const replay = (async () => {
        for (const ev of state.last.events || []) await send(ev);
        if (!state.last.done) await send({ type: 'error', code: 'cut' });
        await writer.close().catch(() => {});
      })();
      this.ctx.waitUntil(replay);
      return sse();
    }

    if (state.day !== today) { state.day = today; state.count = 0; }
    if (state.count >= (body.tester ? TESTER_CHAT_LIMIT : DAILY_MESSAGES)) return json({ error: 'daily_limit' }, 429);
    state.count += 1;

    // The reply is kept (without the streamed text pieces) so a resend can get it again.
    state.last = { mid, events: [], done: false };
    const emit = (ev) => {
      if (mid && ev.type !== 'delta' && ev.type !== 'status' && ev.type !== 'reset' && state.last.events.length < 40) state.last.events.push(ev);
      return send(ev);
    };
    const run = (async () => {
      try {
        await converse({ env: this.env, state, message: body.message, answer: body.answer, emit });
      } catch (e) {
        await emit({ type: 'error', code: e.code === 'quota' || e.code === 'rate_limited' ? 'busy' : e.code || 'error', detail: this.env.ALLOW_EVAL === '1' ? String(e.message).slice(0, 300) : undefined });
      } finally {
        state.last.done = true;
        await this.save(state);
        await writer.close().catch(() => {});
      }
    })();
    this.ctx.waitUntil(run);
    return sse();
  }
}

const stub = (env, sid) => env.CHAT.get(env.CHAT.idFromName(sid));

// ───────── routes ─────────
async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const post = request.method === 'POST';

  if (post && path === '/api/chat') {
    let b;
    try { b = await readJSON(request, 8000); } catch (e) { return json({ error: e.message }, e.status); }
    if (!SID.test(String(b.sid)) || !String(b.message || '').trim()) return json({ error: 'bad_request' }, 400);
    const tester = isTester(request, env);
    if (!(await underIpLimit(request, env, 'chat', tester ? TESTER_CHAT_LIMIT : undefined))) return json({ error: 'daily_limit' }, 429);
    // A button answer to an interview question: { field, value } or { field, skip: true }.
    const a = b.answer && typeof b.answer === 'object' && FIELDS[b.answer.field] ? { field: b.answer.field, ...(b.answer.skip ? { skip: true } : { value: b.answer.value }) } : undefined;
    return stub(env, b.sid).fetch('https://do/chat', { method: 'POST', body: JSON.stringify({ message: String(b.message).slice(0, 1500), answer: a, tester, mid: b.mid }) });
  }

  if (post && path === '/api/document') {
    let b;
    try { b = await readJSON(request, 4_500_000); } catch (e) { return json({ error: e.message }, e.status); }
    if (!SID.test(String(b.sid))) return json({ error: 'bad_request' }, 400);
    // A PDF with a text layer is parsed in the browser; only its periods (dates and day counts) arrive.
    const fromText = Array.isArray(b.periods) ? cleanPeriods(b.periods) : null;
    if (!fromText && !DATA_URL.test(String(b.image || ''))) return json({ error: 'bad_request' }, 400);
    // Reading an image uses the vision model (Workers AI quota shared with the classic agent).
    if (!fromText && !(await underIpLimit(request, env, 'document'))) return json({ error: 'daily_limit' }, 429);
    try {
      // Periods the person checked and corrected in the page ("confirmed") are taken as they are.
      const t0 = Date.now();
      const reading = fromText ? { periods: fromText, docType: b.confirmed ? 'טופס 3010 (אושר)' : 'מסמך PDF', totalDays: null, trusted: b.confirmed === true } : await readServiceImage(env, b.image);
      // One structured log line per reading: how it was read, never what it says.
      console.log(JSON.stringify({ event: 'document', source: fromText ? (b.confirmed ? 'confirmed' : 'pdf_text') : 'image', model: reading.model || null, score: reading.score ?? null, trusted: !!reading.trusted, periods: reading.periods.length, ms: Date.now() - t0 }));
      if (!reading.periods.length) throw Object.assign(new Error('no_periods'), { code: 'no_periods' });
      const clean = { periods: reading.periods, docType: reading.docType, totalDays: reading.totalDays, trusted: reading.trusted };
      await stub(env, b.sid).fetch('https://do/document', { method: 'POST', body: JSON.stringify({ reading: clean }) });
      return json({ ...clean, lines: describePeriods(clean.periods) });
    } catch (e) {
      return json({ error: e.code || 'error' }, e.code === 'busy' ? 503 : 422);
    }
  }

  if (post && path === '/api/reset') {
    let b;
    try { b = await readJSON(request, 500); } catch (e) { return json({ error: e.message }, e.status); }
    if (!SID.test(String(b.sid))) return json({ error: 'bad_request' }, 400);
    return stub(env, b.sid).fetch('https://do/reset', { method: 'POST', body: '{}' });
  }

  // Local evaluation only: one fresh conversation per question, full trace in the answer.
  if (post && path === '/api/eval') {
    if (env.ALLOW_EVAL !== '1') return json({ error: 'not_found' }, 404);
    const b = await readJSON(request, 20000);
    const state = { history: b.history || [], profile: sanitizeProfile(b.profile || {}), doc: b.doc || null };
    const t0 = Date.now();
    try {
      const out = await runAgent({ env, state, question: b.question, chainSpec: b.chain, mode: b.mode || env.AGENT_MODE });
      return json({ ...out, ms: Date.now() - t0, profile: state.profile });
    } catch (e) {
      return json({ error: e.code || 'error', detail: String(e.message).slice(0, 500), ms: Date.now() - t0 }, 502);
    }
  }

  if (path.startsWith('/api/admin/')) {
    if (!isAdmin(request, env)) return json({ error: 'forbidden' }, 403);
    if (post && path === '/api/admin/ingest') {
      const b = await readJSON(request, 3_000_000);
      const n = await upsertChunks(env, b.chunks || []);
      if (b.pages?.length) await savePages(env, b.pages);
      return json({ ok: true, chunks: n, pages: b.pages?.length || 0 });
    }
    // A person unblocks a host only after checking that the site allows our bot (src/polite.js).
    if (post && path === '/api/admin/unblock') {
      const host = url.searchParams.get('host') || '';
      await env.DB.prepare('UPDATE crawl_hosts SET blocked_at = NULL, reason = NULL WHERE host = ?1').bind(host).run();
      return json({ ok: true, host });
    }
    if (post && path === '/api/admin/rebuild-fts') return json({ ok: true, rows: await rebuildFts(env) });
    if (post && path === '/api/admin/refresh') return json({ results: await scheduledRefresh(env, { batch: Number(url.searchParams.get('batch')) || 8 }) });
    if (path === '/api/admin/debug-search') {
      const q = url.searchParams.get('q') || '';
      const [vec, kw] = await Promise.all([vectorSearch(env, q).catch((e) => String(e)), keywordSearch(env, q).catch((e) => String(e))]);
      const r = await env.AI.run('@cf/baai/bge-m3', { text: [q, 'בייביסיטר', 'תגמול מילואים'] });
      return json({ q, qcodes: [...q.slice(0, 3)].map((c) => c.charCodeAt(0)), fts: ftsQuery(q), vec, kw, embedShape: r.shape, keys: Object.keys(r), dims: r.data?.[0]?.length, first: r.data?.[0]?.slice(0, 4), second: r.data?.[1]?.slice(0, 4) });
    }
    if (path === '/api/admin/search') return json(await hybridSearch(env, url.searchParams.get('q') || '', { k: Number(url.searchParams.get('k')) || 6 }));
    if (path === '/api/admin/status') {
      const [c, p, ch, hosts] = await env.DB.batch([
        env.DB.prepare('SELECT site, COUNT(*) AS n FROM chunks GROUP BY site'),
        env.DB.prepare('SELECT status, COUNT(*) AS n FROM pages GROUP BY status'),
        env.DB.prepare('SELECT at, url, kind, detail FROM changes ORDER BY at DESC LIMIT 30'),
        env.DB.prepare('SELECT host, blocked_at, reason, last_request_at FROM crawl_hosts'),
      ]);
      return json({ chunks: c.results, pages: p.results, changes: ch.results, crawlHosts: hosts.results, vectorize: await env.VECTORIZE.describe().catch((e) => e.message) });
    }
  }

  if (path.startsWith('/api/')) return json({ error: 'not_found' }, 404);
  return env.ASSETS.fetch(request);
}

export default {
  fetch: (request, env) => handle(request, env).catch((e) => json({ error: 'server_error', detail: env.ALLOW_EVAL === '1' ? String(e.stack || e) : undefined }, 500)),
  scheduled: (event, env, ctx) => ctx.waitUntil(scheduledRefresh(env).then((r) => console.log('refresh', JSON.stringify(r.map((x) => [x.kind, x.url]))))),
};
