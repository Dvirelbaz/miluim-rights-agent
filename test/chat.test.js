import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAnswer } from '../public/nlu.js';
import { submissionPacket, progress, estimateValue, evaluate, nextField } from '../public/engine.js';
import { RIGHTS } from '../public/kb/rights.js';
import { RIGHT_FORMS } from '../public/kb/forms.js';
import { cleanAnalysis, splitSuggestions, parseJSON, aiText } from '../src/worker.js';

const byId = (id) => RIGHTS.find((r) => r.id === id);

test('free-text answers are understood', () => {
  assert.deepEqual(parseAnswer('days2026', 'בערך 40 יום'), { value: 40 });
  assert.deepEqual(parseAnswer('days2026', 'חודשיים'), { value: 60 });
  assert.deepEqual(parseAnswer('days2026', 'לא יודע'), { skip: true });
  assert.deepEqual(parseAnswer('tier', 'גדוד לוחם'), { value: 'A+' });
  assert.deepEqual(parseAnswer('tier', "ב'"), { value: 'B' });
  assert.deepEqual(parseAnswer('employment', 'אני עצמאי'), { value: 'self_employed' });
  assert.deepEqual(parseAnswer('partner', 'גרוש עם ילד'), { value: 'ex_with_child' });
  assert.deepEqual(parseAnswer('isStudent', 'כן, תואר ראשון'), { value: true });
  assert.deepEqual(parseAnswer('kidsUnder14', 'שלושה'), { value: 3 });
  assert.deepEqual(parseAnswer('commanderRole', 'סמ"פ'), { value: 'samap_mm' });
  assert.deepEqual(parseAnswer('expenses', 'בייביסיטר וכביש 6'), { value: ['babysitter', 'road6'] });
});

test('questions are not mistaken for answers', () => {
  assert.deepEqual(parseAnswer('tier', 'מה זה מדרג?'), { question: true });
  assert.deepEqual(parseAnswer('isStudent', 'האם תואר שני נחשב?'), { question: true });
});

test('every right with a Keren form gets a complete field list', () => {
  for (const id of Object.keys(RIGHT_FORMS)) {
    const pk = submissionPacket(byId(id), { days2026: 50, tier: 'A', kidsUnder14: 1 });
    assert.ok(pk && pk.rows.length >= 8, id);
    assert.ok(pk.rows.some((r) => r.label === 'נושא פנייה'), `${id} topic`);
    assert.ok(pk.rows.some((r) => r.kind === 'amount' && r.value), `${id} amount`);
    assert.ok(pk.rows.some((r) => r.kind === 'file'), `${id} files`);
    assert.ok(pk.rows.some((r) => r.kind === 'check'), `${id} declarations`);
  }
});

test('general form includes identity, babysitter details and signature', () => {
  const labels = submissionPacket(byId('keren_babysitter'), {}).rows.map((r) => r.label);
  for (const l of ['תעודת זהות', 'כתובת EMAIL כמו שמופיעה באתר המילואים', 'קרבה למשרת/ת המילואים', 'פרטי נותן/ת השירות: שם מלא', 'חתימת המגיש/ה']) {
    assert.ok(labels.includes(l), l);
  }
});

test('progress moves from 0 to 100', () => {
  assert.equal(progress({}, []).percent, 0);
  const answers = { days2026: 5, tier: 'E', employment: 'employee', partner: 'none', kidsUnder14: 0, kidsUnder18: 0, isStudent: false, tzav8Days: 0, days2025: 0, expenses: [] };
  const p = {};
  const asked = [];
  for (let f = nextField(p); f; f = nextField(p)) { p[f] = f in answers ? answers[f] : false; asked.push(f); }
  assert.ok(asked.length > 3);
  assert.equal(progress(p, asked).percent, 100);
});

test('estimateValue counts firm amounts only', () => {
  const p = { days2026: 50, tier: 'A+', kidsUnder14: 1 };
  const items = evaluate(p).eligible;
  const household = items.find((x) => x.right.id === 'household_grant');
  assert.equal(estimateValue(household), 1250);
  const babysitterCap = { amount: 'עד 100 ₪ ליום' };
  assert.equal(estimateValue(babysitterCap), 0);
});

test('AI document analysis is cleaned and validated', () => {
  const a = cleanAnalysis({
    docType: 'תלוש שכר', summary: 'תלוש לחודש מרץ', facts: [{ label: 'ברוטו', value: '12,000 ₪' }, { bad: 1 }],
    rightIds: ['keren_spouse_income', 'made_up'], conclusions: ['מתאים'], issues: [], updates: { days2026: '48', evil: 'x' },
  });
  assert.deepEqual(a.rightIds, ['keren_spouse_income']);
  assert.equal(a.facts.length, 1);
  assert.deepEqual(a.updates, { days2026: 48 });
});

test('follow-up suggestions are split off the answer', () => {
  const r = splitSuggestions('תשובה כלשהי.\nהצעות: איך מגישים? | מה המסמכים?');
  assert.equal(r.text, 'תשובה כלשהי.');
  assert.deepEqual(r.suggestions, ['איך מגישים?', 'מה המסמכים?']);
});

test('AI JSON with Hebrew abbreviations (שמ"פ) is repaired', () => {
  const raw = '```json\n{"docType": "אישור ימי שמ"פ", "facts": [{"label": "סה\\"כ", "value": "62"}], "updates": {"days2026": 62}}\n```';
  const j = parseJSON(raw);
  assert.equal(j.docType, 'אישור ימי שמ"פ');
  assert.equal(j.updates.days2026, 62);
});

test('text is read from all Workers AI response shapes', () => {
  assert.equal(aiText({ response: 'א' }), 'א');
  assert.equal(aiText({ choices: [{ message: { content: 'ב' } }] }), 'ב');
  assert.equal(aiText({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ text: 'ג' }] }] }), 'ג');
  assert.equal(aiText({ choices: [{ message: { content: null } }] }), '');
});
