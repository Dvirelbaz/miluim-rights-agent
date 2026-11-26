import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSummary, buildPlan, classify } from '../src/plan.js';
import { Citations } from '../src/tools.js';
import { planText } from '../public/plan-view.js';

const profile = { days2026: 35, tier: 'A+', employment: 'employee', partner: 'married', kidsUnder14: 2, isStudent: false, tzav8Days: 379, days2025: 109, maxStreak2026: 30 };
const state = { profile, interview: { phase: 'quick', done: true } };

test('summary: 2026 service is paid on 1.5.2027, 2025 service should already have arrived (1.5.2026)', () => {
  const text = buildSummary(state, new Citations());
  const line = (re) => text.split('\n').find((l) => re.test(l)) || '';
  assert.match(line(/תגמול נוסף על שירות 2026/), /1\.5\.2027/);
  assert.match(line(/תגמול מיוחד על שירות 2026/), /1\.5\.2027/);
  assert.match(line(/תגמול נוסף על שירות 2025/), /1\.5\.2026/);
  assert.doesNotMatch(line(/שירות 2025/), /2027/);
});

test('summary: every date once per line, no "ייתכן", an explicit extended-check offer', () => {
  const text = buildSummary(state, new Citations());
  for (const l of text.split('\n').filter((x) => x.startsWith('- '))) {
    const dates = l.match(/\d{1,2}\.\d{1,2}\.\d{4}/g) || [];
    assert.equal(new Set(dates).size, dates.length, l);
    assert.doesNotMatch(l, /הערכה\)|×/, l); // the calculation stays in the engine, not in the line
  }
  assert.doesNotMatch(text, /ייתכן/);
  assert.match(text, /בדיקה מורחבת" – עוד \d+ שאלות/);
  assert.match(text, /\[1\]/);
});

test('summary: after the extended check there is no further offer', () => {
  const text = buildSummary({ profile, interview: { phase: 'all', done: true } }, new Citations());
  assert.doesNotMatch(text, /בדיקה מורחבת/);
});

test('plan: most urgent first, payments to check before future automatic ones', () => {
  const plan = buildPlan(state);
  const order = ['urgent', 'check', 'apply', 'auto', 'info'];
  const groups = plan.items.map((i) => i.group);
  assert.deepEqual(groups, [...groups].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  assert.equal(groups[0], 'urgent');
  const urgent = plan.items[0];
  assert.equal(urgent.due, '2026-12-31');
  assert.ok(urgent.link.startsWith('https://go.idf.il/'));
  assert.ok(urgent.documents.length > 0);
  // bank details are one step for the whole plan, not repeated in every request
  assert.equal(plan.items.filter((i) => i.steps.some((s) => /פרטי חשבון הבנק/.test(s.text))).length, 1);
  assert.ok(plan.items.every((i) => i.steps.length && new Set(i.steps.map((s) => s.id)).size === i.steps.length));
  assert.ok(!JSON.stringify(plan).includes('תעודת זהות'));
});

test('plan as text (for email) keeps each step with its status', () => {
  const plan = buildPlan(state);
  const first = plan.items[0].steps[0];
  const text = planText(plan, { [first.id]: 'done' });
  assert.match(text, /\[בוצע\]/);
  assert.match(text, /\[טרם\]/);
  assert.match(text, /דחוף/);
});

test('classify: household grant (paid September 2026) is a check, not a future payment', () => {
  const items = classify({ ...profile, days2026: 50 });
  assert.equal(items.find((i) => i.right.id === 'household_grant').kind, 'paid');
});
