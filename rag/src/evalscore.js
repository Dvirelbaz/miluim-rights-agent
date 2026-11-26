// Scoring for scripts/eval.mjs (kept separate so tests can import it without running the eval).

// Dates: 30.06.2027 = 30.6.2027 = 30/6/2027.
const normDates = (s) => s.replace(/(?<!\d)0?(\d{1,2})[./]0?(\d{1,2})[./](\d{4}|\d{2})(?!\d)/g, (_, d, m, y) => `${d}.${m}.${y}`);
// Thousands: "5,808" = "5 808" (narrow / no-break / thin / regular space) = "5808".
const normNumbers = (s) => s.replace(/(\d)[,    ](?=\d{3}(?!\d))/g, '$1');
const norm = (s) => normNumbers(normDates(String(s || '').toLowerCase()).replace(/[״“”]/g, '"').replace(/[׳’]/g, "'"));
const decode = (u) => { try { return decodeURI(u); } catch { return u; } };

// A polite refusal of an off-topic question.
export const DECLINE_RE = /(לא (?:יכול|יכולה|אוכל)\S* לעזור|רק בשאלות|רק בנושא|עוסק(?:ת)? רק|איני עוסק|אינני עוסק|לא עוסק|מחוץ לתחום|אינו קשור|אינה קשורה|לא קשור|אני כאן כדי לעזור ב|עונה רק)/;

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
