import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, nextField, submissionPacket, eligibleInDisplayOrder } from '../public/engine.js';
import { RIGHTS } from '../public/kb/rights.js';
import { sanitizeProfile, buildPrompt } from '../src/worker.js';

const ids = (list) => list.map((x) => x.right.id);
const byId = (id) => RIGHTS.find((r) => r.id === id);

test('every right has sources, steps and a working check on an empty profile', () => {
  for (const r of RIGHTS) {
    assert.ok(r.sources.length > 0, r.id);
    assert.ok(Array.isArray(r.check({})), r.id);
    assert.equal(typeof r.amount({}), 'string', r.id);
    assert.ok(Array.isArray(r.steps({})), r.id);
  }
});

test('empty profile: nothing eligible, first question is days in 2026', () => {
  const res = evaluate({});
  assert.equal(res.eligible.length, 0);
  assert.equal(nextField({}), 'days2026');
});

test('39 days gets no personal-expenses grant, 40 days does', () => {
  assert.ok(!ids(evaluate({ days2026: 39, tier: 'A' }).eligible).includes('personal_expenses'));
  assert.ok(ids(evaluate({ days2026: 40, tier: 'A' }).eligible).includes('personal_expenses'));
});

test('household grant only for tiers A+/A/B with 45 days', () => {
  assert.ok(ids(evaluate({ days2026: 50, tier: 'B' }).eligible).includes('household_grant'));
  assert.ok(ids(evaluate({ days2026: 50, tier: 'C' }).not_eligible).includes('household_grant'));
  assert.ok(ids(evaluate({ days2026: 50 }).possible).includes('household_grant'));
});

test('family grant needs a child under 14', () => {
  assert.ok(ids(evaluate({ days2026: 45, tier: 'A+', kidsUnder14: 0 }).not_eligible).includes('family_grant'));
  assert.ok(ids(evaluate({ days2026: 45, tier: 'A+', kidsUnder14: 1 }).eligible).includes('family_grant'));
});

test('tax points follow the kolzchut table', () => {
  const r = byId('tax_points');
  assert.match(r.amount({ days2025: 35 }), /^0.5 /);
  assert.match(r.amount({ days2025: 45 }), /^0.75 /);
  assert.match(r.amount({ days2025: 72 }), /^2 /);
  assert.match(r.amount({ days2025: 130 }), /^4 /);
});

test('vacation voucher is capped', () => {
  const r = byId('vacation_voucher');
  assert.match(r.amount({ days2026: 90, tier: 'A+', kidsUnder14: 2 }), /4,500/);
});

test('urgent rights are listed first', () => {
  const p = { days2026: 30, tier: 'A', employment: 'self_employed', maxStreak2026: 25 };
  assert.equal(eligibleInDisplayOrder(p)[0].right.id, 'self_employed_tax_track');
});

test('submission packet never includes unit/tier and names the form topic', () => {
  const p = { days2026: 20, maxStreak2026: 12, tier: 'A+', kidsUnder14: 1, expenses: ['babysitter'] };
  const pk = submissionPacket(byId('keren_babysitter'), p);
  assert.equal(pk.topic, 'טיפול בילדים (בייביסיטר)');
  assert.ok(!pk.freeText.includes("א'+"));
  assert.match(pk.freeText, /3\.3\.2/);
});

test('server sanitizes the profile', () => {
  const p = sanitizeProfile({ days2026: 30, tier: 'Z', isStudent: 'yes', expenses: ['pets', 'hack'], evil: 1 });
  assert.deepEqual(p, { days2026: 30, expenses: ['pets'] });
});

test('prompt contains eligible rights and the question', () => {
  const prompt = buildPrompt('מה עם בייביסיטר?', { days2026: 50, tier: 'A', kidsUnder14: 1 });
  assert.match(prompt, /מענק משפחה מוגדל/);
  assert.match(prompt, /בייביסיטר/);
});
