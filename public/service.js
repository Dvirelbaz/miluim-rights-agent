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

// Fallback when the AI is unavailable: "05/01/2026 עד 28/01/2026 - 24 ימים" style lines.
export function periodsFromText(text) {
  const out = [];
  const re = /(\d{1,2}[./]\d{1,2}[./](?:20)?\d{2})\s*(?:-|–|עד|ועד|עד ל-?)\s*(\d{1,2}[./]\d{1,2}[./](?:20)?\d{2})(?:[^\d\n]{0,12}(\d{1,3})\s*ימי?ם?)?/g;
  for (const m of String(text).matchAll(re)) {
    out.push({ from: m[1], to: m[2], days: m[3] ? Number(m[3]) : null, tzav8: null });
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
    .map((p) => `${fmt(parseDate(p.from))}–${fmt(parseDate(p.to))}${p.days ? ` (${p.days} ימים)` : ''}${p.tzav8 ? ' · צו 8' : ''}`);
}
