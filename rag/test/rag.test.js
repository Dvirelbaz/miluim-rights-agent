import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokens, ftsQuery, redactPII, cleanHebrew } from '../src/text.js';
import { htmlToLines, linesToSections, chunkSection, pageDate } from '../src/crawl.js';
import { rrf } from '../src/search.js';
import { guard } from '../src/agent.js';
import { Citations, sanitizeProfile, runTool } from '../src/tools.js';
import { score } from '../src/evalscore.js';

test('tokens strip Hebrew prefixes and abbreviation quotes', () => {
  const t = tokens('המילואים ושמ"פ בצה״ל');
  assert.ok(t.includes('מילואים'));
  assert.ok(t.includes('שמפ'));
  assert.ok(t.includes('צהל'));
  assert.ok(t.includes('המילואים'));
});

test('FTS query keeps exact phrases like "מענק עוסקים" and "צו 8"', () => {
  const q = ftsQuery('מה זה מענק עוסקים בצו 8?');
  assert.match(q, /stems : "ענק עוסקים"/);
  assert.match(q, /"8"/);
  assert.ok(!/"מה"/.test(q), 'stopword dropped');
});

test('redactPII hides IDs and phones but never dates', () => {
  const s = redactPII('ת"ז 123456782, נייד 052-1234567, שירתתי 03/04/2026 עד 20/04/2026, 020512024');
  assert.ok(!s.includes('123456782'));
  assert.ok(!s.includes('052-1234567'));
  assert.ok(s.includes('03/04/2026') && s.includes('20/04/2026'));
});

test('cleanHebrew removes niqqud and unifies gershayim', () => {
  assert.equal(cleanHebrew('צה״ל  שָׁלוֹם'), 'צה"ל שלום');
});

test('HTML → heading sections, boilerplate dropped, raw newlines are spaces', () => {
  const html = '<h2><span class="mw-headline">בקצרה</span></h2><p>שורה\nאחת ארוכה מספיק כדי להיות תוכן אמיתי של סעיף.</p><ul><li>פריט ראשון בעל תוכן</li></ul><h2>ראו גם</h2><ul><li>קישור</li></ul>';
  const secs = linesToSections(htmlToLines(html), 'כותרת');
  assert.equal(secs.length, 1);
  assert.equal(secs[0].heading, 'בקצרה');
  assert.equal(secs[0].lines[0], 'שורה אחת ארוכה מספיק כדי להיות תוכן אמיתי של סעיף.');
});

test('long sections split with one line of overlap', () => {
  const lines = Array.from({ length: 20 }, (_, i) => `שורה ${i} ${'א'.repeat(100)}`);
  const parts = chunkSection({ heading: 'h', lines }, { size: 500 });
  assert.ok(parts.length > 3);
  assert.equal(parts[1].split('\n')[0], parts[0].split('\n').at(-1));
});

test('kolzchut "updated on" date', () => {
  assert.equal(pageDate('עודכן לאחרונה ב־10:46, 30 באוגוסט 2026.'), '2026-08-30');
});

test('RRF prefers items found by both searches', () => {
  const out = rrf([[{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }]]);
  assert.equal(out[0].id, 'b');
});

test('guard keeps valid citations, renumbers, drops invented ones', () => {
  const c = new Citations();
  c.add({ url: 'https://x/1', title: 'one' });
  c.add({ url: 'https://x/2', title: 'two' });
  const g = guard('סכום 328.76 ₪ ליום [2]. עוד עובדה [7].', c, 'min 328.76 per day');
  assert.equal(g.text, 'סכום 328.76 ₪ ליום [1]. עוד עובדה.');
  assert.equal(g.sources.length, 1);
  assert.equal(g.sources[0].url, 'https://x/2');
  assert.equal(g.ungrounded.length, 0);
});

test('guard flags an answer with no source as unsure, and ungrounded amounts', () => {
  const g = guard('מגיע לך 9,999 ₪.', new Citations(), 'nothing');
  assert.ok(g.unsure);
  assert.match(g.text, /לא בטוח/);
  assert.deepEqual(g.ungrounded, ['9,999']);
});

test('guard does not flag a clarifying question or a decline', () => {
  assert.equal(guard('כמה ימי מילואים עשית השנה?', new Citations(), '').unsure, false);
  assert.equal(guard('אני יכולה לעזור רק בשאלות על זכויות מילואים.', new Citations(), '').unsure, false);
});

test('profile sanitizing keeps only known fields and values', () => {
  assert.deepEqual(sanitizeProfile({ days2026: '45', tier: 'A+', employment: 'boss', idNumber: '123', isStudent: 'כן' }), { days2026: 45, tier: 'A+', isStudent: true });
});

test('check_eligibility: amounts come from the engine', async () => {
  const state = { profile: {} };
  const out = await runTool('check_eligibility', { days2026: 45, tier: 'A+', employment: 'employee', partner: 'married', kidsUnder14: 2 }, { env: {}, state, cites: new Citations() });
  const nosaf = out.eligible.find((e) => e.id === 'tagmul_nosaf');
  assert.match(nosaf.amount, /5,808/);
  assert.ok(nosaf.refs.length);
  assert.equal(state.profile.days2026, 45);
});

test('read_document applies the 3010 periods to the profile (raise only)', async () => {
  const state = { profile: { days2026: 5 }, doc: { periods: [{ from: '01/03/2026', to: '20/03/2026', days: 20, tzav8: false }], trusted: true } };
  const out = await runTool('read_document', {}, { env: {}, state, cites: new Citations() });
  assert.equal(out.days_by_year[2026], 20);
  assert.equal(state.profile.days2026, 20);
});

test('eval scoring', () => {
  const q = { expect: 'answer', must: [['328.76'], ['1,730.33']], sources: ['btl.gov.il'] };
  const ok = score(q, { text: 'בין 328.76 ל-1730.33 ₪', sources: [{ url: 'https://www.btl.gov.il/x' }] });
  assert.ok(ok.pass);
  const bad = score(q, { text: 'בין 328.76 ל-1730.33 ₪', sources: [] });
  assert.equal(bad.citation, false);
});

test('guard writes thousands with a comma ("5 808 ₪" → "5,808 ₪")', () => {
  const g = guard('תגמול נוסף כ 5 808 ₪ ועוד 1 245 ₪ [1]', (() => { const c = new Citations(); c.add({ url: 'https://x' }); return c; })(), '5,808 1,245');
  assert.match(g.text, /5,808 ₪/);
  assert.match(g.text, /1,245 ₪/);
  assert.equal(g.ungrounded.length, 0);
});

test('guard understands 【n†…】 citations and recognizes polite refusals', () => {
  const c = new Citations();
  c.add({ url: 'https://a' });
  c.add({ url: 'https://b' });
  const g = guard('מינימום 328.76 ₪ ליום【2†text】 ועוד【1】.', c, '328.76');
  assert.equal(g.sources.length, 2);
  assert.match(g.text, /\[1\].*\[2\]/);
  const d = guard('מצטער, אינני יכול לעזור בנושא זה. [1]', c, '');
  assert.equal(d.declined, true);
  assert.equal(d.unsure, false);
  assert.equal(d.sources.length, 0);
  assert.ok(!/לא בטוח/.test(d.text));
});

test('profile: "בגדוד לוחם" (with a prefix) means tier A+', async () => {
  const { extractProfile } = await import('../src/profile.js');
  const p = extractProfile('עשיתי 45 ימים השנה בגדוד לוחם, נשוי עם 2 ילדים קטנים');
  assert.deepEqual(p, { days2026: 45, tier: 'A+', partner: 'married', kidsUnder14: 2 });
});

test('cut-off answers are caught: mid-word, no stop reason, unusual stop – complete answers are not', async () => {
  const { isCutOff } = await import('../src/llm.js');
  const a = (text, finishReason = 'stop', toolCalls = []) => ({ text, finishReason, toolCalls });
  assert.equal(isCutOff(a('תנאי הסף לקבלת מענק לעצמאים ובעלי עס'), true), true); // seen in CI
  assert.equal(isCutOff(a('אני'), true), true);
  assert.equal(isCutOff(a('תנאי הסף הם 21 ימים ברצף או 30 ימים במצטבר [1].', null), true), true); // stream ended early
  assert.equal(isCutOff(a('תנאי הסף הם 21 ימים ברצף או 30 ימים במצטבר [1].', 'length'), true), true);
  assert.equal(isCutOff(a('תנאי הסף הם 21 ימים ברצף או 30 ימים במצטבר [1].'), true), false);
  assert.equal(isCutOff(a('', 'tool_calls', [{ name: 'search_sources' }]), true), false);
  assert.equal(isCutOff(a('שלום! במה אפשר לעזור?', null), false), false); // Workers AI reports no stop reason
});
