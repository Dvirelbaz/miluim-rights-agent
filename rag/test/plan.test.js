import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSummary, buildPlan, classify } from '../src/plan.js';
import { fixScript } from '../src/agent.js';
import { ELIGIBILITY_INTENT, EXTENDED_INTENT, AFFIRM, SELF_SERVICE, nextQuestion, startInterview } from '../src/interview.js';

const profile = { days2026: 35, tier: 'A+', employment: 'employee', partner: 'married', kidsUnder14: 2, isStudent: false, tzav8Days: 379, days2025: 109, maxStreak2026: 30 };
const state = { profile, interview: { phase: 'quick', done: true } };

test('end-of-questions message: short, no list of rights, offers the full questionnaire', () => {
  const text = buildSummary(state);
  assert.ok(text.split('\n').length <= 10, text);
  assert.doesNotMatch(text, /^- /m);
  assert.doesNotMatch(text, /ייתכן/);
  assert.match(text, /תכנית עבודה/);
  assert.match(text, /עוד \d+ שאלות בשאלון המלא/);
  assert.doesNotMatch(buildSummary({ profile, interview: { phase: 'all', done: true } }), /שאלון המלא/);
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
