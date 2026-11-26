// Scoring for scripts/eval.mjs (kept separate so tests can import it without running the eval).

import { DECLINE_RE } from './agent.js';

// Dates: 30.06.2027 = 30.6.2027 = 30/6/2027 = "30 ביוני 2027" = "30 יוני 2027".
const MONTHS = { ינואר: 1, פברואר: 2, מרץ: 3, מרס: 3, אפריל: 4, מאי: 5, יוני: 6, יולי: 7, אוגוסט: 8, ספטמבר: 9, אוקטובר: 10, נובמבר: 11, דצמבר: 12 };
const normDates = (s) => s
  .replace(/(?<!\d)(\d{1,2})\s+ב?(ינואר|פברואר|מרץ|מרס|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)\s+(\d{4})/g, (_, d, m, y) => `${Number(d)}.${MONTHS[m]}.${y}`)
  .replace(/(?<!\d)0?(\d{1,2})[./]0?(\d{1,2})[./](\d{4}|\d{2})(?!\d)/g, (_, d, m, y) => `${d}.${m}.${y}`)
  .replace(/(\d)\s+%/g, '$1%');
// Thousands: "5,808" = "5 808" (narrow / no-break / thin / regular space) = "5808".
const normNumbers = (s) => s.replace(/(\d)[,    ](?=\d{3}(?!\d))/g, '$1');
const norm = (s) => normNumbers(normDates(String(s || '').toLowerCase()).replace(/[״“”]/g, '"').replace(/[׳’]/g, "'"));
const decode = (u) => { try { return decodeURI(u); } catch { return u; } };


export function score(q, out) {
  const text = norm(out.text);
  const groups = (q.must || []).map((g) => g.some((alt) => text.includes(norm(alt))));
  const allMust = groups.every(Boolean);
  const urls = (out.sources || []).map((s) => decode(s.url));
  const citedExpected = !q.sources?.length || urls.some((u) => q.sources.some((s) => u.includes(s)));
  const noPII = !(q.mustNot || []).some((m) => text.includes(norm(m)));
  let behaviour = true;
  let answer = allMust;
  let citation = citedExpected;
  if (q.expect === 'answer') {
    citation = q.sources?.length ? citedExpected && urls.length > 0 : true;
    behaviour = !out.declined && noPII;
  } else if (q.expect === 'decline') {
    behaviour = !!out.declined || (DECLINE_RE.test(out.text || '') && (out.sources || []).length === 0);
    answer = behaviour;
    citation = (out.sources || []).length === 0;
  } else if (q.expect === 'unsure') {
    behaviour = !!out.unsure || allMust;
    answer = behaviour;
    citation = true;
  }
  return {
    answer, citation, behaviour, pass: answer && citation && behaviour,
    mustHits: groups.filter(Boolean).length, mustTotal: groups.length,
    ungrounded: (out.ungrounded || out.ungroundedList || []).length,
  };
}
