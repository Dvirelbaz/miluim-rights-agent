// Scoring for scripts/eval.mjs (kept separate so tests can import it without running the eval).

const norm = (s) => String(s || '').toLowerCase().replace(/[״“”]/g, '"').replace(/[׳’]/g, "'").replace(/(\d),(?=\d{3})/g, '$1');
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
    behaviour = !!out.declined || (/(לא יכול|לא אוכל|רק ב|מחוץ|לא קשור|זכויות מילואים|רק בשאלות)/.test(out.text) && (out.sources || []).length === 0);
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
    ungrounded: (out.ungrounded || []).length,
  };
}
