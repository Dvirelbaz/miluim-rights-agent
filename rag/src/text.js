// Hebrew text helpers shared by the crawler, the keyword index and the agent.
// Pure functions: they run in the Worker and in Node (tests, crawl scripts).

const HEB = '֐-׿';

// Removes niqqud and cantillation, unifies quotes (״ ׳ ” ’ → " ') and dashes, collapses spaces.
export function cleanHebrew(s) {
  return String(s ?? '')
    .replace(/[֑-ׇ]/g, (c) => (c === '־' ? '-' : ''))
    .replace(/[״“”„]/g, '"')
    .replace(/[׳‘’`]/g, "'")
    .replace(/[–—−]/g, '–')
    .replace(/ /g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

// One-letter prefixes that glue onto Hebrew words: ה ו ב ל מ ש כ (and pairs like "וה", "שב", "מה").
const PREFIX = /^(?:[והבלמשכ]|ו[הבלמשכ]|ש[הבלמכ]|כש|מה|לכ)(?=[א-ת]{2,})/;

// Normalized search tokens. Abbreviations lose their quote (שמ"פ → שמפ, צה"ל → צהל) so that
// both spellings match; every Hebrew word also yields its prefix-stripped form.
export function tokens(s, { expand = true } = {}) {
  const t = cleanHebrew(s)
    .toLowerCase()
    .replace(new RegExp(`([${HEB}])["'](?=[${HEB}])`, 'g'), '$1')
    .replace(new RegExp(`([${HEB}])'`, 'g'), '$1');
  const raw = t.match(new RegExp(`[${HEB}a-z0-9]+`, 'g')) || [];
  const out = [];
  for (const w of raw) {
    out.push(w);
    if (!expand || !/^[א-ת]/.test(w)) continue;
    const m = PREFIX.exec(w);
    if (m) out.push(w.slice(m[0].length));
  }
  return out;
}

// Words that carry no meaning for retrieval in this domain.
export const STOPWORDS = new Set(`של את על עם אני אתה את הוא היא אנחנו הם הן לי לך לו לה לנו להם זה זו זאת
מה מי איך כמה למה מתי איפה האם אם או גם אבל כי רק כל יש אין לא כן היה הייתי היו אפשר צריך מגיע מגיעה
מגיעים זכאי זכאית לקבל מקבל מקבלים יכול יכולה שלי שלך שלו שלה עוד כבר אחרי לפני בין עד מ ב ל ה ו ש
מילואים במילואים המילואים למילואים משרת משרתת משרתי`.split(/\s+/));

export function queryTokens(s) {
  const seen = new Set();
  return tokens(s).filter((w) => (w.length > 1 || /\d/.test(w)) && !STOPWORDS.has(w) && !seen.has(w) && seen.add(w));
}

// Text for the FTS5 "body" column: every token plus its prefix-stripped form, space separated.
export function indexText(s) {
  return tokens(s).join(' ');
}

// One stem per word (prefix stripped), in order – the FTS5 "stems" column, for phrase matches
// that survive prefixes: "למענק העוסקים" and "מענק עוסקים" both become "...מענק עוסקים".
export const stem = (w) => {
  const m = /^[א-ת]/.test(w) ? PREFIX.exec(w) : null;
  return m ? w.slice(m[0].length) : w;
};
export function stemText(s) {
  return tokens(s, { expand: false }).map(stem).join(' ');
}

// FTS5 MATCH expression: exact phrases first (in quotes), then any token. Tokens are quoted so
// FTS5 syntax characters can't leak in.
export function ftsQuery(s) {
  const words = queryTokens(s);
  if (!words.length) return null;
  const terms = words.map((w) => `"${w}"`);
  // Adjacent pairs as phrases, so "מענק עוסקים" or "צו 8" rank above scattered hits.
  const base = tokens(s, { expand: false }).filter((w) => !STOPWORDS.has(w)).map(stem);
  const phrases = [];
  for (let i = 0; i + 1 < base.length; i++) phrases.push(`stems : "${base[i]} ${base[i + 1]}"`);
  return [...phrases, ...terms].join(' OR ');
}

// ───────── privacy ─────────
// Identifying numbers never go to an external model: ID (9 digits), personal number (7 digits next
// to a label), phone numbers, bank accounts and card-like runs. Dates are never touched.
const DATE_LIKE = /\b\d{1,2}[./-]\d{1,2}[./-](?:19|20)?\d{2}\b/g;
export function redactPII(s) {
  const text = String(s ?? '');
  const dates = [];
  let out = text.replace(DATE_LIKE, (d) => `\u0000${dates.push(d) - 1}\u0000`);
  out = out
    .replace(/(?:ת\.?\s?ז\.?|ת"ז|תעודת\s+זהות|מספר\s+זהות|מ\.?א\.?|מספר\s+אישי|טלפון|נייד|חשבון)\s*[:\-]?\s*[\d\- ]{5,}/g, (m) => m.replace(/\d/g, '•'))
    .replace(/(?<!\d)0\d{1,2}-?\d{3}-?\d{4}(?!\d)/g, '[טלפון הוסתר]')
    .replace(/(?<!\d)\d{9}(?!\d)/g, '[מספר מזהה הוסתר]')
    .replace(/(?<!\d)\d{10,}(?!\d)/g, '[מספר הוסתר]')
    .replace(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi, '[מייל הוסתר]');
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => dates[Number(i)]);
}

export const hasPII = (s) => redactPII(s) !== String(s ?? '');

// ───────── hashing ─────────
export async function sha1(s) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
