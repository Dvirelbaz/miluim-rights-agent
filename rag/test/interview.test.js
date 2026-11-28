import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startInterview, nextQuestion, applyAnswer, ELIGIBILITY_INTENT, afterSummaryOptions } from '../src/interview.js';
import { QUICK } from '../src/core/engine.js';

const fresh = () => ({ profile: {}, history: [] });

test('"חזרה לשאלה הקודמת" undoes the last answer (and what was copied from it) and asks it again', async () => {
  const { BACK_RE, goBack } = await import('../src/interview.js');
  const s = fresh();
  startInterview(s);
  nextQuestion(s);
  applyAnswer(s, '45', { field: 'days2026', value: 45 });
  nextQuestion(s);
  applyAnswer(s, '120', { field: 'tzav8Days', value: 120 });
  const q3 = nextQuestion(s);
  assert.ok(q3.options.some((o) => o.kind === 'back'), 'a back button from the second question on');
  for (const t of ['חזרה לשאלה הקודמת', '↩️ חזרה לשאלה הקודמת', 'אחורה', 'לחזור']) assert.ok(BACK_RE.test(t), t);
  assert.ok(!BACK_RE.test('חזרה התקשורת'));
  assert.ok(goBack(s));
  assert.equal(s.profile.tzav8Days, undefined);
  assert.equal(nextQuestion(s).field, 'tzav8Days');
  // a step that copied the war role into the 2025 role takes both back
  applyAnswer(s, '120', { field: 'tzav8Days', value: 120 });
  s.interview.pending = 'combatLegacy';
  applyAnswer(s, '', { field: 'combatLegacy', value: 'combat' });
  assert.equal(s.profile.combat2025, 'combat');
  goBack(s);
  assert.equal(s.profile.combatLegacy, undefined);
  assert.equal(s.profile.combat2025, undefined);
});

test('spelling mistakes in short answers are understood ("נשואי" → married)', async () => {
  const { parseAnswer } = await import('../src/core/nlu.js');
  assert.deepEqual(parseAnswer('partner', 'נשואי'), { value: 'married' });
  assert.deepEqual(parseAnswer('partner', 'נשוואה'), { value: 'married' });
  assert.deepEqual(parseAnswer('employment', 'שכרי'), { value: 'employee' });
  assert.deepEqual(parseAnswer('partner', 'בננה'), { unclear: true });
});

test('"מה מגיע לי?" starts the check', () => {
  assert.ok(ELIGIBILITY_INTENT.test('מה מגיע לי?'));
  assert.ok(ELIGIBILITY_INTENT.test('העליתי טופס 3010 – מה מגיע לי?'));
  assert.ok(!ELIGIBILITY_INTENT.test('כמה מחזירים על כביש 6?'));
});

test('quick check asks the classic questions in order, one at a time, with answer buttons', () => {
  const s = fresh();
  startInterview(s);
  const q1 = nextQuestion(s);
  assert.equal(q1.field, QUICK[0]);
  assert.match(q1.kicker, /שאלה 1 מתוך (?:9|10)/); // 8–10 questions: combatLegacy only after 30+ war days
  assert.ok(q1.options.some((o) => o.answer?.value === 45));
  // a button answer
  const r = applyAnswer(s, '45', { field: 'days2026', value: 45 });
  assert.equal(r.kind, 'value');
  assert.equal(s.profile.days2026, 45);
  // the three service questions first: 2026, war (צו 8), 2025
  const q2 = nextQuestion(s, { ackText: r.ack });
  assert.equal(q2.field, 'tzav8Days');
  assert.match(q2.kicker, /שאלה 2 מתוך/);
  assert.match(q2.ack, /45 ימים/);
  applyAnswer(s, '0', { field: 'tzav8Days', value: 0 });
  assert.equal(nextQuestion(s).field, 'days2025');
  applyAnswer(s, '20', { field: 'days2025', value: 20 });
  const q4 = nextQuestion(s);
  assert.equal(q4.field, 'tier');
  assert.ok(q4.options.some((o) => /גדוד לוחם/.test(o.label) && o.answer.value === 'A+'));
});

test('free-text answers, "לא יודע" and questions mid-way', () => {
  const s = fresh();
  startInterview(s);
  nextQuestion(s);
  assert.equal(applyAnswer(s, 'בערך 40').kind, 'value');
  assert.equal(s.profile.days2026, 40);
  nextQuestion(s); // tzav8Days
  assert.equal(applyAnswer(s, '0').kind, 'value');
  nextQuestion(s); // days2025
  assert.equal(applyAnswer(s, '10').kind, 'value');
  nextQuestion(s); // tier
  assert.equal(applyAnswer(s, 'מה זה מדרג?').kind, 'question');
  assert.equal(s.interview.pending, 'tier', 'still waiting for the tier');
  assert.equal(applyAnswer(s, 'גדוד לוחם').kind, 'value');
  assert.equal(s.profile.tier, 'A+');
  nextQuestion(s); // employment
  assert.equal(applyAnswer(s, 'לא יודע').kind, 'skip');
  assert.ok(s.profile._skipped.includes('employment'));
  assert.notEqual(nextQuestion(s).field, 'employment');
});

test('the check ends when all quick questions are answered; then the extended check is offered', () => {
  const s = fresh();
  s.profile = { days2026: 45, tier: 'A+', employment: 'employee', partner: 'married', kidsUnder14: 2, isStudent: false, tzav8Days: 0, days2025: 20, expenses: [] };
  startInterview(s);
  assert.equal(nextQuestion(s), null);
  assert.ok(afterSummaryOptions(s).some((o) => /להמשיך עוד \d+ שאלות/.test(o.label)));
  assert.ok(afterSummaryOptions(s).some((o) => o.kind === "plan"));
});

test('Hebrew numbers in words and "לוחם" are understood without AI', async () => {
  const { parseAnswer, hebrewNumber } = await import('../src/core/nlu.js');
  assert.equal(parseAnswer('days2026', 'מאה ושתיים').value, 102);
  assert.equal(parseAnswer('days2026', 'שלושים וחמישה').value, 35);
  assert.equal(hebrewNumber('מאתיים וחמישים'), 250);
  assert.equal(hebrewNumber('אחת עשרה'), 11);
  assert.equal(parseAnswer('tier', 'לוחם').value, 'A+');
  assert.equal(parseAnswer('tier', 'אני לוחם').value, 'A+');
});

test('small talk is recognized', async () => {
  const { SMALLTALK_RE } = await import('../src/understand.js');
  for (const s of ['מה קורה', 'היי', 'תודה רבה!', 'מה נשמע?']) assert.ok(SMALLTALK_RE.test(s), s);
  assert.ok(!SMALLTALK_RE.test('מה קורה עם התגמול שלי?'));
});

test('a missing day count is taken from another reading of the same row', async () => {
  const { fillDays } = await import('../src/vision.js');
  const best = { periods: [{ from: '01/03/2026', to: '10/03/2026', days: null }, { from: '05/05/2026', to: '07/05/2026', days: 3 }] };
  const other = { periods: [{ from: '01/03/2026', to: '10/03/2026', days: 9 }] };
  assert.equal(fillDays(best, [best, other]).periods[0].days, 9);
});

test('official 3010 PDF text (one long line): every row read exactly as printed', async () => {
  const { periodsFromText } = await import('../public/service.js');
  // Made-up rows in the layout of the miluim site's PDF (the table comes out as one line).
  const text = 'אישור על תקופות שירות מילואים פעיל בתאריכים 26/11/2026 - 07/10/2023 תעודת זהות 000000000 שם פרטי ישראל '
    + 'תאריך תחילה תאריך סיום סה"כ ימים הערות אופן הקריאה לשמ"פ  10/09/2026 10/09/2026 1.0 --- ---  '
    + '20/12/2025 15/01/2026 27.0 --- חירום  01/03/2024 04/04/2024 35.0 --- חירום  . אישור זה נכון ליום הוצאתו. 26 בנובמבר 2026';
  const p = periodsFromText(text);
  assert.deepEqual(p.map((x) => [x.from, x.to, x.days, x.tzav8]), [
    ['10/09/2026', '10/09/2026', 1, false],
    ['20/12/2025', '15/01/2026', 27, true],
    ['01/03/2024', '04/04/2024', 35, true],
  ]);
});

test('no reserve days at all (2026, war, 2025): the check ends after the three service questions', async () => {
  const { buildSummary, buildPlan } = await import('../src/plan.js');
  const s = fresh();
  startInterview(s);
  for (const f of ['days2026', 'tzav8Days', 'days2025']) {
    assert.equal(nextQuestion(s).field, f);
    applyAnswer(s, '0', { field: f, value: 0 });
  }
  assert.equal(nextQuestion(s), null);
  assert.match(buildSummary(s), /לא היו לך ימי מילואים/);
  const plan = buildPlan(s);
  assert.equal(plan.actions.length + plan.automatic.length, 0);
});

test('the first question offers "regular / career service"', () => {
  const s = fresh();
  startInterview(s);
  assert.ok(nextQuestion(s).options.some((o) => /סדיר/.test(o.label)));
});
