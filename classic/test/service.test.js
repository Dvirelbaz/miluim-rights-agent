import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { periodsFromText, summarizePeriods, updatesFromPeriods, mergePeriods } from '../public/service.js';
import { evaluate } from '../public/engine.js';
import { parseAnswer } from '../public/nlu.js';
import { cleanPeriods } from '../src/worker.js';

const status = (p, id) => ['eligible', 'possible', 'not_eligible'].find((k) => evaluate(p)[k].some((x) => x.right.id === id));

test('service periods are read from a certificate and counted per year', () => {
  const ps = periodsFromText(fs.readFileSync(new URL('./fixtures/ishur-shamap.txt', import.meta.url), 'utf8'));
  assert.equal(ps.length, 3);
  const s = summarizePeriods(ps);
  assert.equal(s.byYear[2026], 62);
  assert.equal(s.maxStreak2026, 25);
});

test('a period across new year is split between the years; צו 8 days counted in the war window', () => {
  const s = summarizePeriods([{ from: '20/12/2025', to: '10/01/2026', days: null, tzav8: true }]);
  assert.equal(s.byYear[2025], 12);
  assert.equal(s.byYear[2026], 10);
  assert.equal(s.tzav8Days, 12);
});

test('updates never lower a larger answer, and duplicates are merged', () => {
  const ps = mergePeriods([{ from: '05/01/2026', to: '28/01/2026', days: 24, tzav8: null }], [{ from: '5.1.2026', to: '28.1.2026', days: null, tzav8: false }]);
  assert.equal(ps.length, 1);
  assert.deepEqual(updatesFromPeriods(ps, { days2026: 70 }).updates, { maxStreak2026: 24 });
  assert.deepEqual(updatesFromPeriods(ps, {}).updates, { days2026: 24, maxStreak2026: 24 });
});

test('server keeps only valid periods', () => {
  const p = cleanPeriods([{ from: '01/02/2026', to: '05/02/2026', days: '5', tzav8: 'x' }, { from: 'אתמול', to: '05/02/2026' }]);
  assert.deepEqual(p, [{ from: '01/02/2026', to: '05/02/2026', days: 5, tzav8: null }]);
});

test('role question: combat qualifies for tax points, combat support is "possible", rear is not', () => {
  assert.equal(status({ days2025: 70, combat2025: 'combat' }, 'tax_points'), 'eligible');
  assert.equal(status({ days2025: 70, combat2025: 'combat_support' }, 'tax_points'), 'possible');
  assert.equal(status({ days2025: 70, combat2025: 'rear' }, 'tax_points'), 'not_eligible');
  assert.equal(status({ days2025: 70, combat2025: true }, 'tax_points'), 'eligible'); // answers from older versions
  assert.deepEqual(parseAnswer('combat2025', 'תומך לחימה'), { value: 'combat_support' });
  assert.deepEqual(parseAnswer('combatLegacy', 'תומך לחימה'), { value: 'combat' });
});

test('a summary range on a 3010 is not counted as continuous service', async () => {
  const { isRange } = await import('../public/service.js');
  const range = { from: '07/10/2023', to: '16/11/2026', days: null, tzav8: null };
  assert.equal(isRange(range), true);
  assert.equal(isRange({ from: '07/10/2023', to: '16/11/2026', days: 210, tzav8: null }), true);
  assert.equal(isRange({ from: '07/10/2023', to: '20/01/2024', days: null, tzav8: true }), false); // long war call-up
  const s = summarizePeriods([range, { from: '05/01/2026', to: '28/01/2026', days: 24, tzav8: null }]);
  assert.equal(s.byYear[2026], 24);
  assert.equal(s.byYear[2024], undefined);
  assert.equal(s.ranges.length, 1);
});

test('redaction hides IDs and labeled numbers but never dates (even OCR-mangled ones)', async () => {
  const { looksLikeDate, isSensitiveWord } = await import('../public/docs.js');
  assert.equal(looksLikeDate('03/04/2026'), true);
  assert.equal(looksLikeDate('03042026'), true);
  assert.equal(isSensitiveWord('012345678', false), true);   // 9 digits = ID length
  assert.equal(isSensitiveWord('7654321', true), true);      // next to "מספר אישי"
  assert.equal(isSensitiveWord('0042020', false), false);    // a misread date in a table row
  assert.equal(isSensitiveWord('03/04/2026', true), false);  // a date, even on a labeled line
  assert.equal(isSensitiveWord('054-1234567', false), true); // phone
  // A date whose slashes OCR read as 1/7 (seen in headless Chrome on the sample 3010).
  assert.equal(isSensitiveWord('020512024', false), false);  // 02/05/2024, one slash → 1
  assert.equal(isSensitiveWord('2810112026', false), false); // 28/01/2026, both slashes → 1
  assert.equal(isSensitiveWord('0370472026', false), false); // 03/04/2026, slashes → 7
  assert.equal(isSensitiveWord('020512024', true), true);    // next to an ID label it is still hidden
  assert.equal(isSensitiveWord('012345678', false), true);
  assert.equal(isSensitiveWord('0521234567', false), true);  // mobile number stays hidden
});

test('text fallback pairs reversed RTL dates and short years', () => {
  const ps = periodsFromText('1 28/12/2023 07/10/2023 83 צו חירום 8\n3 28.01.26 05.01.26 24 תעסוקה מבצעית');
  assert.deepEqual(ps.map((p) => [p.from, p.to, p.days, p.tzav8]), [
    ['07/10/2023', '28/12/2023', 83, true],
    ['05/01/2026', '28/01/2026', 24, null],
  ]);
});
