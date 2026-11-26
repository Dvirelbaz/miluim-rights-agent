// Copied from the classic agent (src/worker.js) on 26.11.2026. From now on the RAG agent owns this
// copy: edit it here, in rag/. The classic agent keeps its own file and is not affected.

// Service periods as the model read them; totals are computed in the browser, not by the model.
const DATE = /^\d{1,2}[./-]\d{1,2}[./-](?:20)?\d{2}$/;
const dateValue = (s) => {
  const [d, m, y] = String(s).trim().split(/[./-]/).map(Number);
  return Date.UTC(y < 100 ? 2000 + y : y, m - 1, d);
};

export function cleanPeriods(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((x) => x && DATE.test(String(x.from).trim()) && DATE.test(String(x.to).trim())).slice(0, 40).map((x) => {
    let from = String(x.from).trim();
    let to = String(x.to).trim();
    // Right-to-left tables often get the columns swapped: the earlier date is always the start.
    if (dateValue(from) > dateValue(to)) [from, to] = [to, from];
    return {
      from,
      to,
      days: Number.isFinite(Number(x.days)) && Number(x.days) > 0 && Number(x.days) <= 400 ? Math.round(Number(x.days)) : null,
      tzav8: x.tzav8 === true ? true : x.tzav8 === false ? false : null,
    };
  });
}

// A call-up row is consistent when its day count fits its dates (continuous service; a little
// slack for half days).
export function rowConsistent(p) {
  if (!p.days) return true;
  const span = Math.round((dateValue(p.to) - dateValue(p.from)) / 86400000) + 1;
  return p.days <= span + 1 && p.days >= span - Math.max(2, Math.round(span * 0.15));
}

// How well a reading agrees with itself: rows vs their dates, and the printed total vs the sum.
export function periodsScore(periods, totalDays) {
  const sum = periods.reduce((s, p) => s + (p.days || 0), 0);
  const consistent = periods.filter(rowConsistent).length;
  const totalOk = !totalDays || Math.abs(sum - totalDays) <= 2;
  return {
    score: consistent * 2 + (totalDays && totalOk ? 10 : 0) - (periods.length - consistent) * 3,
    trusted: periods.length > 0 && consistent === periods.length && totalOk,
  };
}

export function parseJSON(text) {
  const t = text.replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  const body = t.slice(a, b + 1);
  try { return JSON.parse(body); } catch { /* try the repair below */ }
  // Hebrew abbreviations (שמ"פ, רו"ח, צה"ל) put a raw quote between two letters and break the JSON.
  try { return JSON.parse(body.replace(/([֐-׿])"(?=[֐-׿])/g, '$1\\"')); } catch { return null; }
}

// Pulls the text out of the three response shapes Workers AI models use.
export function aiText(r) {
  if (!r) return '';
  if (typeof r.response === 'string') return r.response;
  if (r.response && typeof r.response === 'object') return JSON.stringify(r.response);
  const choice = r.choices?.[0]?.message?.content;
  if (typeof choice === 'string') return choice;
  if (typeof r.output_text === 'string') return r.output_text;
  if (Array.isArray(r.output)) {
    return r.output.filter((o) => o.type === 'message')
      .flatMap((o) => o.content || []).map((c) => c.text || '').join('');
  }
  return '';
}
