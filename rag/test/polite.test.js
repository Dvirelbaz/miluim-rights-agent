import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPoliteFetch, memoryStore, checkAllowed, robotsAllows, BOT_UA, MIN_DELAY_MS } from '../src/polite.js';

const KZ = 'https://www.kolzchut.org.il/he/' + encodeURIComponent('תגמול_נוסף_לחיילי_מילואים');
const API = 'https://www.miluim.idf.il/api/v1/Articles?path=' + encodeURI('/articles-list/מדיניות-2026/');

// A fake network that records every request.
function fakeNet(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const r = handler(url, init) || { status: 200, body: '<html>ok</html>' };
    return new Response(r.body ?? '', { status: r.status, headers: r.headers || {} });
  };
  return { calls, fetchImpl };
}
const fastClock = () => { let t = Date.parse('2026-11-26T10:00:00Z'); return { now: () => t, wait: async (ms) => { t += ms; } }; };

test('only allowlisted public pages; personal areas refused without a request', () => {
  assert.ok(checkAllowed(KZ));
  assert.ok(checkAllowed(API));
  for (const bad of [
    'https://www.miluim.idf.il/auth',
    'https://www.miluim.idf.il/personalzone/personal-details',
    'https://www.miluim.idf.il/api/v2/Personal',
    'https://www.miluim.idf.il/api/v1/Shared/Header',
    'http://www.kolzchut.org.il/he/x',
    'https://www.kolzchut.org.il/he/מיוחד:חיפוש',
    'https://evil.example.com/he/x',
  ]) assert.throws(() => checkAllowed(bad), { code: 'not_allowed' }, bad);
});

test('identifies as a bot, GET only, no cookies, no automatic redirects', async () => {
  const net = fakeNet(() => null);
  const clock = fastClock();
  const pf = createPoliteFetch(memoryStore(), { fetchImpl: net.fetchImpl, ...clock });
  await pf(KZ);
  const page = net.calls.at(-1);
  assert.equal(page.init.method, 'GET');
  assert.equal(page.init.headers['user-agent'], BOT_UA);
  assert.match(BOT_UA, /bot/);
  assert.equal(page.init.redirect, 'manual');
  assert.equal(page.init.credentials, 'omit');
  assert.ok(!('cookie' in page.init.headers));
});

test('at least MIN_DELAY_MS between requests to the same host', async () => {
  const net = fakeNet(() => null);
  const clock = fastClock();
  const times = [];
  const pf = createPoliteFetch(memoryStore(), { fetchImpl: async (u, i) => { times.push(clock.now()); return net.fetchImpl(u, i); }, ...clock });
  await pf(KZ);
  await pf(KZ.replace('%D7%A0%D7%95%D7%A1%D7%A3', '%D7%9E%D7%99%D7%95%D7%97%D7%93'));
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= MIN_DELAY_MS);
});

test('each page at most once a week', async () => {
  const net = fakeNet(() => null);
  const pf = createPoliteFetch(memoryStore(), { fetchImpl: net.fetchImpl, ...fastClock() });
  await pf(KZ);
  const n = net.calls.length;
  await assert.rejects(pf(KZ), { code: 'too_soon' });
  assert.equal(net.calls.length, n, 'no request made');
});

test('a refusal blocks the host for good: no retry, no further requests', async () => {
  for (const refusal of [{ status: 403 }, { status: 429 }, { status: 200, body: '<title>Just a moment...</title>' }, { status: 200, body: 'Request unsuccessful. Incapsula incident ID: 1' }]) {
    const net = fakeNet((u) => (u.endsWith('robots.txt') ? { status: 404 } : refusal));
    const store = memoryStore();
    const pf = createPoliteFetch(store, { fetchImpl: net.fetchImpl, ...fastClock() });
    await assert.rejects(pf(KZ), { code: 'blocked' });
    const n = net.calls.length;
    await assert.rejects(pf(KZ.replace('נוסף', 'x')), { code: 'blocked' });
    assert.equal(net.calls.length, n, `no request after ${JSON.stringify(refusal)}`);
    assert.ok((await store.getHost('www.kolzchut.org.il')).blockedAt);
  }
});

test('an API that answers the identified bot with 400 counts as a refusal', async () => {
  const net = fakeNet((u) => (u.endsWith('robots.txt') ? { status: 404 } : { status: 400, body: '{"title":"Bad Request"}' }));
  const store = memoryStore();
  const pf = createPoliteFetch(store, { fetchImpl: net.fetchImpl, ...fastClock() });
  await assert.rejects(pf(API, { expect: 'json' }), { code: 'blocked' });
  assert.match((await store.getHost('www.miluim.idf.il')).reason, /400/);
});

test('robots.txt is respected', async () => {
  assert.equal(robotsAllows('User-agent: *\nDisallow: /he/', '/he/x'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /he/\nAllow: /he/x', '/he/x'), true);
  assert.equal(robotsAllows('User-agent: miluim-rag-bot\nDisallow: /\n\nUser-agent: *\nDisallow:', '/he/x'), false);
  assert.equal(robotsAllows('', '/anything'), true);
  const net = fakeNet((u) => (u.endsWith('robots.txt') ? { status: 200, body: 'User-agent: *\nDisallow: /he/' } : null));
  const pf = createPoliteFetch(memoryStore(), { fetchImpl: net.fetchImpl, ...fastClock() });
  await assert.rejects(pf(KZ), { code: 'not_allowed' });
  assert.equal(net.calls.length, 1, 'only robots.txt was read');
});

test('redirects are re-checked: another host or a private path is refused', async () => {
  const net = fakeNet((u) => (u.endsWith('robots.txt') ? { status: 404 } : { status: 302, headers: { location: encodeURI('https://www.kolzchut.org.il/he/מיוחד:כניסה') } }));
  const pf = createPoliteFetch(memoryStore(), { fetchImpl: net.fetchImpl, ...fastClock() });
  await assert.rejects(pf(KZ), { code: 'not_allowed' });
});

test('miluim article JSON: collapsible items become sections, links are kept', async () => {
  const { SITES, extractPage } = await import('../src/crawl.js');
  const site = SITES.find((s) => s.id === 'miluim');
  const body = JSON.stringify({
    title: 'קרן הסיוע למשרתי המילואים',
    content: [
      { textComponent: { text: '<p>פתיח קצר על קרן הסיוע ועל אופן ההגשה של בקשות.</p>' } },
      { linkComponent: { link: { name: 'להגשת בקשה', url: 'https://go.idf.il/AidFund' } } },
      { collapseComponent: { content: [{ collapseItemComponent: { text: 'טיפול בילדים (בייביסיטר)', content: [{ textComponent: { text: '<p>עד 100 ש"ח ליום, עם קבלות ופרטי נותן השירות.</p>' } }] } }] } },
    ],
  });
  const page = extractPage(site, 'https://www.miluim.idf.il/articles-list/x/', body);
  assert.equal(page.title, 'קרן הסיוע למשרתי המילואים');
  const baby = page.sections.find((s) => s.heading === 'טיפול בילדים (בייביסיטר)');
  assert.ok(baby && /100/.test(baby.lines.join(' ')));
  assert.ok(page.sections[0].lines.some((l) => l.includes('https://go.idf.il/AidFund')));
});
