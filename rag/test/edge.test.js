// Edge cases from Dvir's phone round (28.11.2026): no reserve days at all, numbers in words,
// and going back after a 3010 filled the day counts. None of these reach the AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { converse } from '../src/conversation.js';
import { neverServed, startInterview, nextQuestion, ack } from '../src/interview.js';
import { LINKS, SOURCES } from '../src/core/kb/sources.js';

const run = async (state, message, answer) => {
  const events = [];
  await converse({ env: {}, state, message, answer, emit: (e) => events.push(e), chainSpec: '' });
  return events;
};

test('"לא עשיתי מילואים בכלל" is caught; "לא עשיתי מילואים השנה" is not', () => {
  for (const t of ['לא עשיתי ימי מילואים בכלל', 'לא עשיתי מילואים בכלל', 'בכלל לא עשיתי מילואים', 'אף פעם לא עשיתי מילואים',
    'מעולם לא שירתתי במילואים', 'אין לי ימי מילואים בכלל', 'לא שירתתי בכלל', 'אני לא במילואים', 'לא יצאתי למילואים בכלל']) {
    assert.ok(neverServed(t), t);
  }
  for (const t of ['לא עשיתי מילואים השנה', 'לא עשיתי מילואים ב-2026 בכלל', 'עשיתי 45 ימי מילואים', 'לא יודע']) {
    assert.ok(!neverServed(t), t);
  }
});

test('no reserve days at all, in the middle of the check: ends at once, says why, mentions regular / career service', async () => {
  const s = { profile: {}, history: [] };
  startInterview(s);
  nextQuestion(s);
  const ev = await run(s, 'לא עשיתי ימי מילואים בכלל');
  assert.ok(!ev.some((e) => e.type === 'question'), 'no more questions');
  const final = ev.find((e) => e.type === 'final');
  assert.match(final.text, /לא היו לך ימי מילואים/);
  assert.match(final.text, /סדיר או קבע/);
  assert.ok(!ev.some((e) => e.type === 'plan'), 'no plan when nothing applies');
  assert.deepEqual([s.profile.days2026, s.profile.tzav8Days, s.profile.days2025], [0, 0, 0]);
});

test('no reserve days at all, before the check started: the same ending', async () => {
  const s = { profile: {}, history: [] };
  const ev = await run(s, 'אף פעם לא עשיתי מילואים');
  assert.match(ev.find((e) => e.type === 'final').text, /לא היו לך ימי מילואים/);
});

test('0 days in 2026: the check goes on, and says why', async () => {
  const s = { profile: {}, history: [] };
  startInterview(s);
  nextQuestion(s);
  const ev = await run(s, '0');
  const q = ev.find((e) => e.type === 'question');
  assert.equal(q.field, 'tzav8Days');
  assert.match(q.ack, /ימי המלחמה ו-2025/);
  assert.match(ack('days2026', 0), /לא עשיתי מילואים בכלל/);
});

test('a number in words, longer than three words: "ארבע מאות וחמש עשרה" = 415 war days', async () => {
  const s = { profile: { days2026: 20 }, history: [] };
  startInterview(s);
  s.interview.asked = ['days2026'];
  assert.equal(nextQuestion(s).field, 'tzav8Days');
  const ev = await run(s, 'ארבע מאות וחמש עשרה');
  assert.equal(s.profile.tzav8Days, 415);
  assert.ok(ev.some((e) => e.type === 'question' && e.field !== 'tzav8Days'));
});

test('going back after a 3010 undoes the numbers the form filled', async () => {
  const s = { profile: {}, history: [], doc: { periods: [{ from: '01/03/2026', to: '30/03/2026', days: 30, tzav8: false }] } };
  await run(s, 'העליתי טופס 3010');
  assert.equal(s.profile.days2026, 30);
  await run(s, 'חזרה לשאלה הקודמת');
  assert.equal(s.profile.days2026, undefined);
});

test('quick check: the follow-ups on the expenses are counted, the number never repeats or runs past the total', async () => {
  const { applyAnswer } = await import('../src/interview.js');
  const s = { profile: { days2026: 40, tzav8Days: 100, days2025: 40, tier: 'A', employment: 'employee', partner: 'married', kidsUnder14: 2, isStudent: true, combatLegacy: 'combat' }, history: [] };
  startInterview(s);
  s.interview.asked = Object.keys(s.profile);
  s.interview.steps = Object.keys(s.profile).map((f) => [f]);
  const seen = [];
  let q = nextQuestion(s);
  while (q) {
    const [, n, of] = /שאלה (\d+) מתוך (\d+)/.exec(q.kicker).map(Number);
    seen.push([q.field, n, of]);
    assert.ok(n <= of, q.kicker);
    applyAnswer(s, '', q.field === 'expenses' ? { field: 'expenses', value: ['babysitter', 'camps', 'tutoring'] } : { field: q.field, skip: true });
    q = nextQuestion(s);
  }
  assert.equal(seen[0][0], 'expenses');
  assert.deepEqual(seen.map((x) => x[1]), [10, 11, 12, 13], JSON.stringify(seen));
  assert.equal(seen.at(-1)[2], 13);
});

test('the links given out: the tax refund page and the Keren regulations point at pages that exist', () => {
  assert.equal(LINKS.taxPersonal, 'https://www.gov.il/he/service/itc135');
  assert.ok(SOURCES.takanon2026.url.startsWith('https://www.miluim.idf.il/api/v1/Media/'));
  for (const u of [...Object.values(LINKS), ...Object.values(SOURCES).map((x) => x.url)]) assert.ok(!/api\.miluim|itc-refund-request/.test(u), u);
});

// The 40-day daily grants: day 31 (the IDF policy page) vs. day 41 (Kol Zchut). The engine pays from
// day 31 and shows the day-41 estimate beside it, only when the two differ.
test('40-day grants: paid from day 31, with the day-41 reading shown next to it', async () => {
  const { RIGHTS } = await import('../src/core/kb/rights.js');
  const personal = RIGHTS.find((r) => r.id === 'personal_expenses');
  const p = { days2026: 50, tzav8Days: 0, tier: 'A+' };
  const text = personal.amount(p);
  assert.match(text, /^כ-920 ₪ \(46 ₪ × 20 ימים/);
  assert.match(text, /מהיום ה-41 – כ-460 ₪/);
  // After the war days every 2026 day is past day 41: one figure only.
  assert.doesNotMatch(personal.amount({ days2026: 20, tzav8Days: 100, tier: 'A+' }), /ה-41/);
});
