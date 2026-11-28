// Copied from the classic agent (classic/public/nlu.js) on 26.11.2026. The RAG agent owns this
// copy: edit it here, in rag/. The classic agent keeps its own file and is not affected.

// Understands free-text answers to the interview questions. Deterministic and instant;
// anything it can't read as an answer is treated as a question for the AI.
//
// parseAnswer(field, text) → { value } | { skip: true } | { question: true } | { unclear: true }

import { FIELDS, numberMax } from './kb/fields.js';

// JS  only knows ASCII letters; this is a word boundary that also works for Hebrew.
const L = 'A-Za-z0-9֐-׿';
const HB = `(?:(?<![${L}])(?=[${L}])|(?<=[${L}])(?![${L}]))`;
const hb = (re) => new RegExp(re.source.split('\\b').join(HB), re.flags);

const norm = (s) => String(s).trim().replace(/[׳'`’]/g, "'").replace(/[״"“”]/g, '"').replace(/\s+/g, ' ');

const SKIP = hb(/^(לא יודע|לא יודעת|לא בטוח|לא בטוחה|לא זוכר|לא זוכרת|אין לי מושג|דלג|תדלג|skip|\?)\b/);
const QUESTION_START = hb(/^(מה|מהו|מהי|איך|למה|מדוע|מי|מתי|האם|איפה|מאיפה|אפשר|אפשרי|מה זה|תסביר|הסבר|כמה זה)\b/);

const YES = hb(/^(כן|כ+ן|בטח|נכון|אכן|כמובן|בהחלט|yes|y|יש|חיובי|👍|✅)\b/i);
const NO = hb(/^(לא|ממש לא|אין|שלילי|no|n|👎|❌)\b/i);

const WORD_NUMBERS = [
  [/חודשיים/, 60], [/שלושה חודשים|3 חודשים/, 90], [/חודש/, 30], [/שבועיים/, 14], [/שבוע/, 7],
  [/\bאפס\b|\bאין\b|לא עשיתי|בכלל לא/, 0], [/\bאחד\b|\bאחת\b/, 1], [/\bשניים\b|\bשתיים\b|\bשני\b|\bשתי\b/, 2],
  [/\bשלוש(ה)?\b/, 3], [/\bארבע(ה)?\b/, 4], [/\bחמש(ה)?\b/, 5], [/\bעשר(ה)?\b/, 10], [/עשרים/, 20],
  [/שלושים/, 30], [/ארבעים/, 40], [/חמישים/, 50], [/שישים/, 60], [/שבעים/, 70], [/שמונים/, 80], [/תשעים/, 90], [/מאה/, 100],
].map(([re, n]) => [hb(re), n]);

const CHOICES = {
  tier: [
    // "לוחם" / "קרבי" usually means a combat battalion (א'+); the ack says so and it can be corrected.
    [/א'?\s*\+|א\+|פלוס|גדוד|לוחם|לוחמת|קרבי|קרבית|לחימה/, 'A+'], [/^א'?$|^א |חטיבה|חטיבתי/, 'A'], [/^ב'?$|^ב |אוגדה|אוגדתי/, 'B'],
    [/^ג'?$|^ג |הגמ"?ר|הגנה מרחבית/, 'C'], [/^ד'?$|^ד |הדרכה|אבטחה/, 'D'], [/^ה'?$|^ה |פיקוד|מטה|מטות/, 'E'],
  ],
  employment: [
    [/גם וגם|שניהם|גם שכיר וגם עצמאי|שכיר ועצמאי/, 'both'], [/עצמאי|בעל עסק|בעלת עסק|בעל חברה|עוסק/, 'self_employed'],
    [/שכיר|שכירה|עובד ב|עובדת ב|משכורת/, 'employee'], [/סטודנט/, 'student_only'], [/לא עובד|לא עובדת|מובטל|אבטלה|בלי עבודה/, 'unemployed'],
  ],
  partner: [
    [/גרוש.*(ילד|ילדה|ילדים)|(ילד|ילדים).*גרוש/, 'ex_with_child'], [/נשוי|נשואה|נשואים/, 'married'],
    [/ידוע|ידועה|זוגיות|בת זוג|בן זוג|חבר|חברה|גרים יחד/, 'partner'], [/רווק|רווקה|פנוי|פנויה|לבד|גרוש|גרושה|אלמן/, 'none'],
  ],
  spouseWork: [
    [/עצמאי|עצמאית|עסק/, 'self_employed'], [/לא עובד|לא עובדת|בבית|מובטל|אבטלה|חל"ת/, 'not_working'], [/שכיר|שכירה|עובד|עובדת/, 'employee'],
  ],
  combat2025: [
    [/תומך|תומכת|תו"?ל/, 'combat_support'], [/הגמ"?ר|הגנה מרחבית/, 'hagmar'],
    [/עורף|עורפי|מטה|ג'?ובניק|משרד|לוגיסטיקה|אחר/, 'rear'], [/לוחם|לוחמת|קרבי|קרבית|לחימה/, 'combat'],
  ],
  combatLegacy: [
    [/הגמ"?ר|הגנה מרחבית/, 'hagmar'], [/עורף|עורפי|מטה|ג'?ובניק|משרד|אחר/, 'rear'],
    [/לוחם|לוחמת|קרבי|קדמי|תומך|תומכת|מערך לוחם/, 'combat'],
  ],
  commanderRole: [
    // סמ"פ must be tested before מ"פ, and סמג"ד before מג"ד.
    [/סמ"?פ|מ"?מ\b|מפקד מחלקה/, 'samap_mm'], [/סמג"?ד|מ"?פ\b|מפקד פלוגה/, 'samagad_mp'], [/מג"?ד|מפקד גדוד/, 'magad'], [/^לא|אין|לוחם|לא מפקד/, 'none'],
  ],
};

// Spelling mistakes: a word one letter away from a known answer (two for longer words) still
// counts – "נשואי", "נשוואה" → married, "שכרי" → employee. When two answers are equally close,
// nothing is guessed (the question is asked again).
const VOCAB = {
  partner: { married: ['נשוי', 'נשואה', 'נשואים'], partner: ['ידוע', 'ידועה', 'ידועים', 'זוגיות'], none: ['רווק', 'רווקה', 'רווקים', 'גרוש', 'גרושה', 'אלמן', 'אלמנה', 'פנוי', 'פנויה'] },
  employment: { employee: ['שכיר', 'שכירה'], self_employed: ['עצמאי', 'עצמאית'], student_only: ['סטודנט', 'סטודנטית'], unemployed: ['מובטל', 'מובטלת'] },
  tier: { 'A+': ['גדוד', 'לוחם', 'לוחמת', 'קרבי'], A: ['חטיבה', 'חטיבתי'], B: ['אוגדה', 'אוגדתי'], C: ['הגמר'], D: ['הדרכה', 'אבטחה'], E: ['מטות', 'פיקוד'] },
  spouseWork: { employee: ['שכיר', 'שכירה'], self_employed: ['עצמאי', 'עצמאית'], not_working: ['מובטל', 'מובטלת'] },
  combat2025: { combat: ['לוחם', 'לוחמת', 'קרבי'], combat_support: ['תומך', 'תומכת'], hagmar: ['הגמר'], rear: ['עורף', 'עורפי', 'ג׳ובניק', 'גובניק'] },
  combatLegacy: { combat: ['לוחם', 'לוחמת', 'קרבי', 'תומך', 'תומכת'], hagmar: ['הגמר'], rear: ['עורף', 'עורפי', 'גובניק'] },
};
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); // swapped letters
    }
  }
  return d[a.length][b.length];
}
export function fuzzyChoice(field, text) {
  const vocab = VOCAB[field];
  if (!vocab) return null;
  const words = String(text).replace(/["'״׳]/g, '').split(/[^א-תA-Za-z]+/).filter((w) => w.length >= 3);
  let best = null;
  let bestD = Infinity;
  let tie = false;
  for (const w of words) {
    for (const [value, list] of Object.entries(vocab)) {
      for (const known of list) {
        const dist = editDistance(w, known);
        if (dist > (known.length >= 6 ? 2 : 1)) continue;
        if (dist < bestD) { best = value; bestD = dist; tie = false; } else if (dist === bestD && value !== best) tie = true;
      }
    }
  }
  return best && !tie ? best : null;
}

const EXPENSE_WORDS = {
  babysitter: /בייביסיטר|בייבי סיטר|שמרטף|שמרטפית/, homeRepair: /אינסטלטור|חשמלאי|הנדימן|תיקון|תקלה|מנעולן|הדברה|טכנאי/,
  camps: /קייטנה|קייטנות/, moved: /מעבר דירה|עברנו דירה|עברתי דירה|הובלה/, pets: /פנסיון|כלב|חתול|חיית מחמד/,
  equipment: /טלפון|נייד|מחשב|משקפיים|ציוד|ביגוד|נעליים|טאבלט/, vehicle: /מצבר|פנצ'?ר|רכב|צמיג/, road6: /כביש 6|כביש שש/,
  flights: /טיסה|חופשה|כרטיס|ביטול/, therapy: /טיפול|פסיכולוג|רגשי|זוגי/, tutoring: /שיעור פרטי|שיעורים פרטיים|מורה פרטי/,
};

// Hebrew numbers written in words, up to 999: "מאה ושתיים" 102, "מאתיים וחמישים" 250,
// "שלוש מאות" 300, "שלושים וחמישה" 35, "אחת עשרה" 11. Returns null when the text has no number words.
const UNITS = { אחד: 1, אחת: 1, שניים: 2, שתיים: 2, שני: 2, שתי: 2, שנים: 2, שתים: 2, שלוש: 3, שלושה: 3, ארבע: 4, ארבעה: 4, חמש: 5, חמישה: 5, שש: 6, שישה: 6, שבע: 7, שבעה: 7, שמונה: 8, תשע: 9, תשעה: 9 };
const TENS = { עשר: 10, עשרה: 10, עשרים: 20, שלושים: 30, ארבעים: 40, חמישים: 50, שישים: 60, שבעים: 70, שמונים: 80, תשעים: 90 };
export function hebrewNumber(text) {
  const words = String(text).replace(/[,.!?]/g, ' ').split(/[\s-]+/).filter(Boolean)
    .map((w) => (/^ו./.test(w) && !(w in UNITS) && !(w in TENS) ? w.slice(1) : w));
  let total = 0;
  let found = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1];
    if (w === 'מאה') { total += 100; found = true; } else if (w === 'מאתיים') { total += 200; found = true; } else if (w in UNITS && (next === 'מאות')) {
      total += UNITS[w] * 100; found = true; i += 1;
    } else if (w in UNITS && (next === 'עשר' || next === 'עשרה')) {
      total += 10 + UNITS[w]; found = true; i += 1; // אחת עשרה = 11
    } else if (w in TENS) { total += TENS[w]; found = true; } else if (w in UNITS) { total += UNITS[w]; found = true; }
  }
  return found ? total : null;
}

export function looksLikeQuestion(text) {
  const t = norm(text);
  return /\?\s*$/.test(t) || QUESTION_START.test(t);
}

export function parseAnswer(field, text) {
  const t = norm(text);
  if (!t) return { unclear: true };
  if (SKIP.test(t)) return { skip: true };
  const def = FIELDS[field];
  if (!def) return { unclear: true };
  if (looksLikeQuestion(t) && !(def.type === 'bool' && (YES.test(t) || NO.test(t)))) return { question: true };

  if (def.type === 'number') {
    const max = numberMax(field);
    const digits = /(\d{1,3})/.exec(t.replace(/,/g, ''));
    if (digits) return { value: Math.min(max, Number(digits[1])) };
    // Whole Hebrew number phrases first ("ארבע מאות וחמש עשרה" = 415, "שלושים וחמישה" = 35), then single words.
    const spelled = hebrewNumber(t);
    if (spelled !== null) return { value: Math.min(max, spelled) };
    for (const [re, n] of WORD_NUMBERS) if (re.test(t)) return { value: n };
    return { unclear: true };
  }
  if (def.type === 'bool') {
    if (YES.test(t)) return { value: true };
    if (NO.test(t)) return { value: false };
    return { unclear: true };
  }
  if (def.type === 'choice') {
    if (def.options.includes('unknown') && /לא יודע|לא יודעת|לא בטוח/.test(t)) return { value: 'unknown' };
    for (const [re, v] of CHOICES[field] || []) if (hb(re).test(t)) return { value: v };
    const fuzzy = fuzzyChoice(field, t);
    return fuzzy ? { value: fuzzy } : { unclear: true };
  }
  if (def.type === 'multi') {
    if (/^(לא|אין|כלום|שום|אף)/.test(t)) return { value: [] };
    const picked = Object.entries(EXPENSE_WORDS).filter(([, re]) => re.test(t)).map(([k]) => k);
    return picked.length ? { value: picked } : { unclear: true };
  }
  return { unclear: true };
}
