// Copied from the classic agent (public/service.js) on 26.11.2026. The RAG agent owns this copy: edit it here.
// Used both in the browser and by the Worker (src/tools.js, src/index.js).

// Service periods (from form 3010 / service certificates) → interview answers.
// The model only reads the periods; all counting happens here, deterministically.

const DAY = 86400000;
const TZAV8_FROM = Date.UTC(2023, 9, 7);   // 7.10.2023
const TZAV8_TO = Date.UTC(2025, 11, 31);   // 31.12.2025

export function parseDate(s) {
  const m = /^(\d{1,2})[./-](\d{1,2})[./-]((?:20)?\d{2})$/.exec(String(s).trim());
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const t = Date.UTC(y, Number(m[2]) - 1, Number(m[1]));
  return Number.isNaN(t) ? null : t;
}

// Fallback without AI: every line with two dates is a period (table rows, "X עד Y", reversed RTL
// order alike); a 1–3 digit number on the same line is taken as its day count when it fits.
const DATE_RE = /(?<![\d/.])(\d{1,2})[./-](\d{1,2})[./-]((?:20)?\d{2})(?![\d/.])/g;

// The official 3010 PDF from the miluim site ("אישור על תקופות שירות מילואים פעיל"): its table
// comes out of the PDF as one long line of rows –
//   "תאריך תחילה תאריך סיום סה"כ ימים הערות אופן הקריאה לשמ"פ  22/12/2025 30/01/2026 40.0 --- חירום  …"
// Each row is read exactly as printed: start, end, days (with the decimal: "1.0", "0.5"), notes and
// the call-up type ("חירום" = צו 8, "---" = a regular call-up). Returns null for other documents.
const OFFICIAL_ROW = /(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,3}(?:\.\d+)?)\s+(\S+(?:\s+\S+)??)\s+(חירום|---|[^\s\d][^\s]*)(?=\s|$)/g;
export function periodsFromOfficial3010(text) {
  const t = String(text).replace(/\s+/g, ' ');
  const head = t.search(/תאריך תחילה\s+תאריך סיום\s+סה"?כ ימים/);
  if (head < 0) return null;
  const out = [];
  for (const m of t.slice(head).matchAll(OFFICIAL_ROW)) {
    let [from, to] = [m[1], m[2]].map((d) => d.split('/').map((x) => x.padStart(2, '0')).join('/'));
    if (parseDate(from) === null || parseDate(to) === null) continue;
    if (parseDate(from) > parseDate(to)) [from, to] = [to, from];
    const days = Number(m[3]);
    out.push({ from, to, days: days > 0 ? days : null, tzav8: m[5] === 'חירום' ? true : m[5] === '---' ? false : null, type: m[5] === '---' ? null : m[5] });
  }
  return out.length ? out : null;
}

export function periodsFromText(text) {
  const official = periodsFromOfficial3010(text);
  if (official) return official;
  const out = [];
  for (const line of String(text).split(/\n/)) {
    const dates = [...line.matchAll(DATE_RE)].map((m) => `${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}/${m[3].length === 2 ? `20${m[3]}` : m[3]}`)
      .filter((d) => parseDate(d) !== null && Number(d.slice(6)) >= 2020);
    if (dates.length < 2 || dates.length % 2) continue;
    for (let i = 0; i < dates.length; i += 2) {
      let [from, to] = [dates[i], dates[i + 1]];
      if (parseDate(from) > parseDate(to)) [from, to] = [to, from];
      const span = Math.floor((parseDate(to) - parseDate(from)) / DAY) + 1;
      // a standalone small number that fits the span, e.g. "24" or "24 ימים"
      // (a day count may be written "40.0")
      const nums = line.replace(DATE_RE, ' ').match(/(?<![\d.])\d{1,3}(?:\.\d)?(?![\d.])/g) || [];
      const days = nums.map(Number).find((n) => n > 0 && n <= span + 1 && n >= span * 0.5) ?? null;
      out.push({ from, to, days, tzav8: /צו\s*8|סעיף\s*8|חירום/.test(line) ? true : null });
    }
  }
  return out;
}

// Keeps periods from all uploaded documents, without duplicates.
export function mergePeriods(existing = [], added = []) {
  const key = (p) => `${parseDate(p.from)}-${parseDate(p.to)}`;
  const map = new Map(existing.map((p) => [key(p), p]));
  for (const p of added) {
    const k = key(p);
    const old = map.get(k);
    map.set(k, old ? { ...old, days: old.days ?? p.days, tzav8: old.tzav8 ?? p.tzav8 } : p);
  }
  return [...map.values()].filter((p) => parseDate(p.from) !== null && parseDate(p.to) !== null && parseDate(p.to) >= parseDate(p.from));
}

const overlap = (a, b, from, to) => Math.max(0, Math.floor((Math.min(b, to) - Math.max(a, from)) / DAY) + 1);
const spanDays = (p) => Math.floor((parseDate(p.to) - parseDate(p.from)) / DAY) + 1;

// A summary range (e.g. "7.10.23–16.11.26" on a 3010 listing several call-ups) is not continuous
// service: counting its calendar days would wildly overstate. Such ranges are reported, not counted.
export function isRange(p) {
  const span = spanDays(p);
  return p.days ? span > p.days * 1.5 + 2 : span > 180;
}

// Totals per year, longest streak in 2026, and צו 8 days in the war period.
export function summarizePeriods(periods) {
  const byYear = {};
  let maxStreak2026 = 0;
  let tzav8Days = 0;
  let tzav8MaxStreak = 0;
  let tzav8Known = false;
  const ranges = periods.filter(isRange);
  for (const p of periods.filter((x) => !isRange(x))) {
    const a = parseDate(p.from);
    const b = parseDate(p.to);
    const span = Math.floor((b - a) / DAY) + 1;
    // Use the days printed on the form when the period sits in one year (half days etc.).
    const printed = p.days && new Date(a).getUTCFullYear() === new Date(b).getUTCFullYear() ? p.days : null;
    for (let y = new Date(a).getUTCFullYear(); y <= new Date(b).getUTCFullYear(); y++) {
      const d = printed ?? overlap(a, b, Date.UTC(y, 0, 1), Date.UTC(y, 11, 31));
      byYear[y] = (byYear[y] || 0) + d;
    }
    const in2026 = overlap(a, b, Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31));
    if (in2026) maxStreak2026 = Math.max(maxStreak2026, printed && in2026 === span ? printed : in2026);
    if (p.tzav8 !== null) tzav8Known = true;
    if (p.tzav8 === true) {
      const d = overlap(a, b, TZAV8_FROM, TZAV8_TO);
      tzav8Days += d;
      tzav8MaxStreak = Math.max(tzav8MaxStreak, d);
    }
  }
  return { byYear, maxStreak2026, tzav8Days, tzav8MaxStreak, tzav8Known, count: periods.length - ranges.length, ranges };
}

// Answers to set. Day counts never go down: a single 3010 covers one call-up, so an earlier,
// larger answer from the client (or another form) wins.
export function updatesFromPeriods(periods, profile) {
  const s = summarizePeriods(periods);
  const up = {};
  const raise = (field, v) => { if (v > 0 && !(profile[field] >= v)) up[field] = v; };
  raise('days2026', s.byYear[2026] || 0);
  raise('maxStreak2026', s.maxStreak2026);
  raise('days2025', s.byYear[2025] || 0);
  if (s.tzav8Known) {
    raise('tzav8Days', s.tzav8Days);
    raise('tzav8MaxStreak', s.tzav8MaxStreak);
  }
  return { updates: up, summary: s };
}

const fmt = (t) => { const d = new Date(t); return `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`; };
export function describePeriods(periods) {
  return periods.slice().sort((x, y) => parseDate(x.from) - parseDate(y.from))
    .map((p) => `${fmt(parseDate(p.from))} עד ${fmt(parseDate(p.to))}${p.days ? ` · ${p.days} ימים` : ''}${p.tzav8 ? ' · צו 8' : ''}`);
}
