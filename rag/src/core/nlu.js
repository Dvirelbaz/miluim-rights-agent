// Copied from the classic agent (classic/public/nlu.js) on 26.11.2026. The RAG agent owns this
// copy: edit it here, in rag/. The classic agent keeps its own file and is not affected.

// Understands free-text answers to the interview questions. Deterministic and instant;
// anything it can't read as an answer is treated as a question for the AI.
//
// parseAnswer(field, text) → { value } | { skip: true } | { question: true } | { unclear: true }

import { FIELDS } from './kb/fields.js';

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
    [/א'?\s*\+|א\+|פלוס|גדוד/, 'A+'], [/^א'?$|^א |חטיבה|חטיבתי/, 'A'], [/^ב'?$|^ב |אוגדה|אוגדתי/, 'B'],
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

const EXPENSE_WORDS = {
  babysitter: /בייביסיטר|בייבי סיטר|שמרטף|שמרטפית/, homeRepair: /אינסטלטור|חשמלאי|הנדימן|תיקון|תקלה|מנעולן|הדברה|טכנאי/,
  camps: /קייטנה|קייטנות/, moved: /מעבר דירה|עברנו דירה|עברתי דירה|הובלה/, pets: /פנסיון|כלב|חתול|חיית מחמד/,
  equipment: /טלפון|נייד|מחשב|משקפיים|ציוד|ביגוד|נעליים|טאבלט/, vehicle: /מצבר|פנצ'?ר|רכב|צמיג/, road6: /כביש 6|כביש שש/,
  flights: /טיסה|חופשה|כרטיס|ביטול/, therapy: /טיפול|פסיכולוג|רגשי|זוגי/, tutoring: /שיעור פרטי|שיעורים פרטיים|מורה פרטי/,
};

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
    const digits = /(\d{1,3})/.exec(t.replace(/,/g, ''));
    if (digits) return { value: Math.min(400, Number(digits[1])) };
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
    return { unclear: true };
  }
  if (def.type === 'multi') {
    if (/^(לא|אין|כלום|שום|אף)/.test(t)) return { value: [] };
    const picked = Object.entries(EXPENSE_WORDS).filter(([, re]) => re.test(t)).map(([k]) => k);
    return picked.length ? { value: picked } : { unclear: true };
  }
  return { unclear: true };
}
