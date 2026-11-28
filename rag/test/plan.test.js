import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSummary, buildPlan, classify } from '../src/plan.js';
import { fixScript } from '../src/agent.js';
import { ELIGIBILITY_INTENT, EXTENDED_INTENT, AFFIRM, SELF_SERVICE, nextQuestion, startInterview, applyAnswer } from '../src/interview.js';

const profile = { days2026: 35, tier: 'A+', employment: 'employee', partner: 'married', kidsUnder14: 2, isStudent: false, tzav8Days: 379, days2025: 109, maxStreak2026: 30 };
const state = { profile, interview: { phase: 'quick', done: true } };

test('end of the quick questionnaire: short, no list of rights, offers more questions or the plan', () => {
  const text = buildSummary(state);
  assert.ok(text.split('\n').length <= 10, text);
  assert.doesNotMatch(text, /^- /m);
  assert.doesNotMatch(text, /ייתכן/);
  assert.match(text, /סיימנו את השאלון המקוצר/);
  assert.match(text, /להמשיך עוד \d+ שאלות/);
  const full = buildSummary({ profile, interview: { phase: 'all', done: true } });
  assert.match(full, /סיימנו את השאלון המלא/);
  assert.match(full, /תיפתח בעוד כמה שניות/);
  assert.doesNotMatch(full, /להמשיך עוד/);
});

test('the war-role question answers the 2025-role question too – never asked twice', () => {
  const st = { profile: { days2026: 45, tier: 'A+', employment: 'employee', partner: 'married', kidsUnder14: 2, isStudent: false, tzav8Days: 379, days2025: 90, expenses: [] }, interview: null };
  startInterview(st, 'quick');
  assert.equal(nextQuestion(st).field, 'combatLegacy');
  applyAnswer(st, '', { field: 'combatLegacy', value: 'combat' });
  assert.equal(st.profile.combat2025, 'combat');
  startInterview(st, 'all');
  const asked = [];
  for (let q = nextQuestion(st); q; q = nextQuestion(st)) { asked.push(q.field); applyAnswer(st, '', { field: q.field, skip: true }); }
  assert.ok(!asked.includes('combat2025'), asked.join(','));
});

test('plan: automatic payments are kept apart from what has to be done', () => {
  const plan = buildPlan(state);
  const ids = (list) => list.map((x) => x.id);
  assert.ok(ids(plan.automatic).includes('tagmul_nosaf'));
  assert.ok(ids(plan.automatic).includes('tagmul_nosaf_2025'));
  assert.ok(!plan.actions.some((a) => /^tagmul|_grant$|personal_expenses|fighter_wallet|btl_tagmul/.test(a.id)));
  // 2026 service: 1.5.2027; 2025 service: should already have arrived by 1.5.2026
  assert.match(plan.automatic.find((a) => a.id === 'tagmul_nosaf').label, /1\.5\.2027/);
  const p2025 = plan.automatic.find((a) => a.id === 'tagmul_nosaf_2025');
  assert.ok(p2025.paid && /1\.5\.2026/.test(p2025.label) && p2025.check);
  assert.ok(ids(plan.know).includes('job_protection'));
});

test('plan: actions most urgent first, each with steps, documents and the official form', () => {
  const plan = buildPlan(state);
  assert.ok(plan.actions.length >= 1);
  const first = plan.actions[0];
  assert.equal(first.urgent, true);
  assert.equal(first.due, '2026-12-31');
  assert.ok(first.link.startsWith('https://go.idf.il/'));
  assert.ok(first.steps.length && first.documents.length);
  assert.ok(plan.actions.every((a) => typeof a.steps[0] === 'string'));
  assert.ok(!plan.actions.some((a) => a.steps.some((s) => /פרטי חשבון הבנק מעודכנים/.test(s))));
  assert.ok(!JSON.stringify(plan).includes('תעודת זהות'));
});

test('classify: household grant (paid September 2026) is a payment to check, not a future one', () => {
  const items = classify({ ...profile, days2026: 50 });
  assert.equal(items.find((i) => i.right.id === 'household_grant').kind, 'paid');
});

test('foreign letters inside Hebrew words are fixed ("הی", "شכיר")', () => {
  assert.equal(fixScript('הی! אתה شכיר?'), 'הי! אתה שכיר?');
});

test('starting the check: quick, full, "כן" after the offer, talking about own service', () => {
  assert.ok(ELIGIBILITY_INTENT.test('בדיקת זכאות מהירה'));
  assert.ok(EXTENDED_INTENT.test('בוא נעבור על השאלון המלא'));
  assert.ok(EXTENDED_INTENT.test('שאלון מלא'));
  assert.ok(AFFIRM.test('כן'));
  assert.ok(AFFIRM.test('יאללה!'));
  assert.ok(!AFFIRM.test('כן, אבל מה זה מדרג?'));
  assert.ok(SELF_SERVICE.test('אני מילואימניק, עשיתי השנה הרבה מילואים'));
  assert.ok(!ELIGIBILITY_INTENT.test('מה מגיע לסטודנטים במילואים?'));
});

test('expenses question: several answers can be picked and sent together', () => {
  const st = { profile: { ...profile, combatLegacy: 'combat', isStudent: false }, interview: null };
  startInterview(st, 'quick');
  st.interview.asked = ['days2026', 'tier', 'employment', 'partner', 'kidsUnder14', 'isStudent', 'tzav8Days', 'combatLegacy', 'days2025'];
  const ev = nextQuestion(st);
  assert.equal(ev.field, 'expenses');
  assert.equal(ev.multi, true);
  assert.ok(ev.options.filter((o) => o.kind === 'toggle').length > 3);
  assert.ok(ev.options.some((o) => o.kind === 'confirm' && o.field === 'expenses'));
});

test('photo of 3010: only the table of periods is kept – single dates (issue, birth) do not count as rows', async () => {
  const { tableBand } = await import('../public/docs.js');
  const w = (text, y, x = 0) => ({ text, bbox: { x0: x, y0: y, x1: x + 80, y1: y + 20 } });
  const words = [
    w('ישראלי', 100), w('123456782', 140), w('תאריך', 180), w('26/11/2026', 180, 100), // header: one date only
    w('תאריך', 300), w('תחילה', 300, 100), // column titles
    w('22/12/2025', 340), w('30/01/2026', 340, 200), w('40', 340, 400),
    w('03/03/2026', 380), w('12/03/2026', 380, 200), w('10', 380, 400),
    w('050-1234567', 600),
  ];
  const band = tableBand(words, 800);
  assert.ok(band.top > 200 && band.top <= 300, `top ${band.top}`);
  assert.ok(band.bottom >= 400 && band.bottom < 600, `bottom ${band.bottom}`);
  assert.equal(tableBand(words.slice(0, 4), 800), null, 'no table → nothing to send');
});

test('3010 photo: a subject line with two dates is not the table – the personal details above the table stay black', async () => {
  const { tableBand } = await import('../public/docs.js');
  const w = (text, y, x = 0) => ({ text, bbox: { x0: x, y0: y, x1: x + 80, y1: y + 20 } });
  const words = [
    w('הנדון:', 100), w('01/02/2025', 100, 100), w('-', 100, 200), w('03/04/2025', 100, 300), // subject: two dates, no day count
    w('1234567', 160), w('ישראלי', 160, 120), w('ישראל', 160, 240), // made-up personal details
    w('מספר', 190), w('אישי', 190, 90), w('שם', 190, 200), w('משפחה', 190, 260),
    w('שירת/ה', 240), w('01/02/2025', 240, 100), w('03/04/2025', 240, 300), // another two-date sentence
    w('תאריך', 290), w('תחילה', 290, 90), // column titles
    w('01/02/2025', 320), w('03/04/2025', 320, 120), w('99.0', 320, 240), w('חירום', 320, 360),
  ];
  const band = tableBand(words, 800);
  assert.ok(band, 'table found');
  assert.ok(band.top > 210, `the details row (y=160–210) must be outside the visible band, top=${band.top}`);
  assert.ok(band.bottom >= 340, `the table row stays visible, bottom=${band.bottom}`);
});
