// The AI reads what the person wrote during the eligibility check: every detail it states (one
// answer or several, in any wording – "מאה ושתיים", "אני לוחם בגדוד, שכיר, 2 ילדים"), and whether
// it is an answer, a question, or small talk. The code still decides the order of the questions
// and every amount; the model only understands the words.

import { chat, availableChain } from './llm.js';
import { parseJSON } from './core/periods.js';
import { FIELDS, OPTION_LABELS, TIER_LABEL } from './core/kb/fields.js';
import { sanitizeProfile } from './tools.js';

const TIER_HINT = { 'A+': 'גדוד לוחם / לוחם', A: 'חטיבה', B: 'אוגדה', C: 'הגמ"ר', D: 'הדרכה/אבטחה', E: 'פיקודים ומטות', unknown: 'לא יודע' };

function fieldGuide() {
  return Object.entries(FIELDS).map(([k, f]) => {
    let kind;
    if (f.type === 'number') kind = 'מספר שלם';
    else if (f.type === 'bool') kind = 'true/false';
    else if (f.type === 'multi') kind = `רשימה מתוך: ${f.options.map((o) => `${o}=${OPTION_LABELS[o]}`).join(', ')}`;
    else kind = `אחד מ: ${f.options.map((o) => `${o}=${k === 'tier' ? `${TIER_LABEL[o] || ''} ${TIER_HINT[o]}` : OPTION_LABELS[o] || o}`).join(', ')}`;
    return `- ${k}: ${f.label} (${kind})`;
  }).join('\n');
}
const GUIDE = fieldGuide();

export async function understand(env, { question, field, text, chainSpec }) {
  const prompt = [
    'את/ה מנתח/ת תשובה בבדיקת זכאות למשרתי מילואים. החזר/י JSON תקין בלבד, בלי טקסט נוסף.',
    `השאלה שנשאלה (שדה ${field}): "${question}"`,
    `מה המשתמש כתב: "${text}"`,
    'השדות האפשריים:',
    GUIDE,
    'כללים: מלא/י רק פרטים שהמשתמש אמר במפורש (גם לשדות אחרים, לא רק לשאלה). מספרים במילים → ספרות ("מאה ושתיים" → 102). "לוחם"/"גדוד" → tier "A+". אל תנחש.',
    'intent: "answer" אם יש בה תשובה, "question" אם המשתמש שואל משהו, "smalltalk" לברכה/שיחת חולין ("מה קורה", "תודה"), "other" אחרת. אפשר תשובה וגם שאלה יחד – אז intent "answer" ו-ask_back עם השאלה.',
    'מבנה: {"answers": {"<שדה>": <ערך>}, "intent": "answer|question|smalltalk|other", "ask_back": "<השאלה של המשתמש אם יש, אחרת ריק>"}',
  ].join('\n');
  try {
    const out = await chat(env, availableChain(env, chainSpec), {
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 400,
      temperature: 0,
    });
    const j = parseJSON(out.text) || {};
    return {
      answers: sanitizeProfile(j.answers || {}),
      intent: ['answer', 'question', 'smalltalk', 'other'].includes(j.intent) ? j.intent : 'other',
      askBack: typeof j.ask_back === 'string' ? j.ask_back.slice(0, 300) : '',
    };
  } catch {
    return { answers: {}, intent: 'other', askBack: '' };
  }
}

// Greetings and small talk outside the check.
export const SMALLTALK_RE = /^\s*(היי|הי|הלו|שלום|אהלן|מה קורה|מה נשמע|מה שלומך|מה המצב|בוקר טוב|ערב טוב|לילה טוב|צהריים טובים|תודה|תודה רבה|אחלה|סבבה|מגניב|יופי|מעולה|אוקיי|אוקי|ok|בסדר|נעים מאוד)[\s!?.,🙂😊👍]*(דיסקית)?[\s!?.,]*$/i;
