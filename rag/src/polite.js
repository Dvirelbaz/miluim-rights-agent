// The only way the crawler talks to other sites. Rules (Dvir, 26.11.2026):
//   1. Public pages only: an allowlist of hosts and paths; anything personal (login, personal
//      zone, forms) is refused before a request is made. GET only, no cookies, no credentials.
//   2. At most once a week per page, and slowly: ≥ MIN_DELAY_MS between requests to a host.
//   3. Always identified as a bot (BOT_UA), never as a browser; robots.txt is respected.
//   4. Any sign of refusal (403/429/challenge page/unexpected answer) stops that host for good:
//      it is recorded as blocked and no further request is made until a person reviews it and
//      runs the explicit unblock command. No retries, no other headers, no proxies, no browser.
//
// `store` keeps the state: { getHost(host), setHost(host, patch), lastFetched(url), markFetched(url, iso) }
// – a JSON file in Node (scripts/guard-store.mjs), D1 tables in the Worker (src/ingest.js).

export const BOT_UA = 'miluim-rag-bot/1.0 (+https://miluim-rights.dvir-elbaz.workers.dev; non-commercial assistant for reservists\' rights; weekly, slow; stops when refused)';
export const MIN_DELAY_MS = 10_000;
export const WEEK_MS = 7 * 24 * 3600 * 1000;

// Public paths we may read, per host. Everything else is refused without a request.
export const ALLOW = {
  'www.btl.gov.il': [/^\/benefits\/Reserve_Service\/(?:[A-Za-z]+\/)?Pages\/[^?#]+\.aspx$/i],
  'www.kolzchut.org.il': [/^\/he\/[^:?#]+$/],
  // Only the article-content call the public article pages make (GET, no login).
  'www.miluim.idf.il': [/^\/api\/v1\/Articles\?path=\/articles-list\/[^/?&#]+\/$/],
};
// Never, even if a rule above were mistaken.
const DENY = /auth|login|signin|personal|milforms|payslip|entitlement|summon|\/api\/v[23]\/|account|user|token|password/i;

// What a refusal looks like besides the status code.
const CHALLENGE = /Request unsuccessful\. Incapsula|Incapsula incident ID|Attention Required! \| Cloudflare|<title>Just a moment\.\.\.<\/title>|cf-browser-verification|g-recaptcha|hcaptcha|captcha-delivery/i;
const BLOCK_STATUS = new Set([401, 402, 403, 407, 429, 451, 503]);

export class NotAllowed extends Error { constructor(m) { super(m); this.code = 'not_allowed'; } }
export class TooSoon extends Error { constructor(m) { super(m); this.code = 'too_soon'; } }
export class Blocked extends Error { constructor(m) { super(m); this.code = 'blocked'; } }

export function checkAllowed(url) {
  let u;
  try { u = new URL(url); } catch { throw new NotAllowed(`bad url ${url}`); }
  if (u.protocol !== 'https:') throw new NotAllowed(`not https: ${url}`);
  const rules = ALLOW[u.hostname];
  const path = decodeURIComponent(u.pathname) + decodeURIComponent(u.search);
  if (!rules) throw new NotAllowed(`host not on the allowlist: ${u.hostname}`);
  if (DENY.test(path)) throw new NotAllowed(`private/personal path refused: ${path}`);
  if (!rules.some((re) => re.test(path))) throw new NotAllowed(`path not on the allowlist: ${path}`);
  return u;
}

// Minimal robots.txt: the group for our bot name, else "*"; longest matching rule wins.
export function robotsAllows(robotsTxt, path, agent = 'miluim-rag-bot') {
  const groups = [];
  let cur = null;
  for (const raw of String(robotsTxt).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^(user-agent|allow|disallow)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(m[2].toLowerCase());
    } else if (cur) {
      cur.rules.push({ allow: key === 'allow', path: m[2] });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.toLowerCase().includes(a)));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
  let best = null;
  for (const r of rules) {
    if (!r.path) continue; // "Disallow:" (empty) allows everything
    const prefix = r.path.replace(/\*.*$/, '').replace(/\$$/, '');
    if (path.startsWith(prefix) && (!best || prefix.length > best.len)) best = { allow: r.allow, len: prefix.length };
  }
  return best ? best.allow : true;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createPoliteFetch(store, { log = () => {}, now = () => Date.now(), wait = sleep, fetchImpl = fetch } = {}) {
  const robotsCache = new Map();

  async function gate(host) {
    const h = (await store.getHost(host)) || {};
    if (h.blockedAt) throw new Blocked(`${host} is blocked since ${h.blockedAt} (${h.reason}); a person must review and unblock it`);
    const last = h.lastRequestAt ? Date.parse(h.lastRequestAt) : 0;
    const gap = last + MIN_DELAY_MS - now();
    if (gap > 0) await wait(gap);
    await store.setHost(host, { lastRequestAt: new Date(now()).toISOString() });
  }

  async function block(host, reason) {
    await store.setHost(host, { blockedAt: new Date(now()).toISOString(), reason });
    log({ type: 'blocked', host, reason });
    throw new Blocked(`${host} refused us (${reason}) – stopped, will not retry`);
  }

  // One GET with the bot identity, no cookies, redirects not followed automatically.
  async function rawGet(u, accept) {
    await gate(u.hostname);
    return fetchImpl(u.href, {
      method: 'GET',
      headers: { 'user-agent': BOT_UA, accept, 'accept-language': 'he' },
      redirect: 'manual',
      credentials: 'omit',
      signal: AbortSignal.timeout(30_000),
    });
  }

  async function robots(u) {
    if (robotsCache.has(u.hostname)) return robotsCache.get(u.hostname);
    const r = await rawGet(new URL('/robots.txt', u), 'text/plain');
    let txt = '';
    if (BLOCK_STATUS.has(r.status)) await block(u.hostname, `robots.txt HTTP ${r.status}`);
    if (r.status === 200) txt = await r.text();
    if (CHALLENGE.test(txt)) await block(u.hostname, 'challenge page instead of robots.txt');
    robotsCache.set(u.hostname, txt);
    return txt;
  }

  // expect: 'html' | 'json'. Returns the body text; throws NotAllowed / TooSoon / Blocked / Error.
  return async function politeFetch(url, { expect = 'html', hops = 0 } = {}) {
    const u = checkAllowed(url);
    const last = await store.lastFetched(u.href);
    if (last && now() - Date.parse(last) < WEEK_MS) throw new TooSoon(`fetched ${last}; at most once a week`);
    const path = u.pathname + u.search;
    if (!robotsAllows(await robots(u), path)) throw new NotAllowed(`robots.txt disallows ${path}`);

    const r = await rawGet(u, expect === 'json' ? 'application/json' : 'text/html');
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get('location');
      if (!loc || hops >= 2) throw new Error(`redirect without target (HTTP ${r.status})`);
      const next = new URL(loc, u);
      if (next.hostname !== u.hostname) throw new NotAllowed(`redirect to another host: ${next.hostname}`);
      return politeFetch(next.href, { expect, hops: hops + 1 }); // re-checked against the allowlist
    }
    if (BLOCK_STATUS.has(r.status)) await block(u.hostname, `HTTP ${r.status}`);
    const body = await r.text();
    if (CHALLENGE.test(body)) await block(u.hostname, 'challenge / bot-check page');
    if (expect === 'json') {
      // An API that answers browsers but not an identified bot is a refusal too.
      if (r.status !== 200 && r.status !== 404) await block(u.hostname, `API answered HTTP ${r.status} to the identified bot`);
      if (r.status === 200) {
        try { JSON.parse(body); } catch { await block(u.hostname, 'API returned something other than JSON'); }
      }
    }
    if (r.status === 404) throw new Error('HTTP 404');
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    await store.markFetched(u.href, new Date(now()).toISOString());
    return body;
  };
}

// In-memory store (tests, dry runs).
export function memoryStore(seed = {}) {
  const hosts = new Map(Object.entries(seed.hosts || {}));
  const fetched = new Map(Object.entries(seed.fetched || {}));
  return {
    getHost: async (h) => hosts.get(h) || null,
    setHost: async (h, patch) => { hosts.set(h, { ...(hosts.get(h) || {}), ...patch }); },
    lastFetched: async (u) => fetched.get(u) || null,
    markFetched: async (u, iso) => { fetched.set(u, iso); },
    dump: () => ({ hosts: Object.fromEntries(hosts), fetched: Object.fromEntries(fetched) }),
  };
}
