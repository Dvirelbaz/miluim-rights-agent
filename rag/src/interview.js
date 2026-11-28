// An orderly eligibility check, like the classic agent: when someone asks "מה מגיע לי", the agent
// asks the short set of questions that decide eligibility (one at a time, "שאלה 2 מתוך 7", with
// answer buttons), and only then summarizes exactly what they get. The questions, their order and
// the answer parsing are deterministic code; the model only writes the final summary.

import { QUICK, remainingFields } from './core/engine.js';
import { FIELDS, OPTION_LABELS, TIER_LABEL } from './core/kb/fields.js';
import { parseAnswer } from './core/nlu.js';
import { sanitizeProfile } from './tools.js';

// "What do I get?" – starts the check.
export const ELIGIBILITY_INTENT = /מה מגיע לי|מה מגיעה לי|מה מגיעים לי|מגיע לי משהו|מה אני זכאי|מה אני זכאית|על מה אני זכאי|בדיקת זכאות|לבדוק זכאות|לבדוק מה מגיע|תבדוק(?:י)? מה מגיע|הזכויות שלי|אילו זכויות יש לי|בוא(?:י)? נבדוק|תבדוק(?:י)? לי|רוצה לבדוק|להתחיל (?:את )?(?:ה)?(?:בדיקה|שאלון)|(?:ה)?שאלון|שאלון קצר|בדיקה מהירה|למה אני זכאי/;
export const EXTENDED_INTENT = /בדיקה מורחבת|בדיקה מלאה|שאלון (?:ה)?(?:מלא|מורחב)|(?:ה)?שאלון המלא|כל השאלות|את כל השאלון/;
// "כן", "יאללה", "בוא נתחיל" – right after the check was offered.
export const AFFIRM = /^(?:כן|כן כן|בטח|בטח שכן|יאללה|יאלה|סבבה|אוקיי|אוקי|אוקיי בוא|בוא(?:י)? נתחיל|בוא(?:י)? נבדוק|נתחיל|קדימה|למה לא|אשמח|בשמחה|ok|okay|yes)[\s!.,?]*$/i;
// "עשיתי השנה הרבה מילואים", "אני מילואימניק" – about the person's own service: time for the check.
// "לא עשיתי מילואים בכלל" / "אף פעם לא שירתתי במילואים": no reserve days at all – not this year, not
// in the war and not in 2025. "לא עשיתי מילואים השנה" is only about 2026 and is not caught here.
const NEVER_WORD = '(?:בכלל|אף פעם|מעולם|אף פעם בחיים|עדיין)';
const SERVE_WORD = '(?:עשיתי|שירתתי|הייתי|יצאתי ל|נקראתי ל|משרת(?:ת)?|השתתפתי ב)';
export const NEVER_SERVED_RE = new RegExp([
  `לא\\s+${SERVE_WORD}\\s*(?:ב)?(?:ימי\\s+)?(?:מילואים|שמ"פ)\\s+${NEVER_WORD}`, // לא עשיתי מילואים בכלל
  `${NEVER_WORD}\\s+לא\\s+${SERVE_WORD}\\s*(?:ב)?(?:ימי\\s+)?(?:מילואים|שמ"פ)`, // בכלל לא עשיתי מילואים
  `(?:אין|לא היו)\\s+לי\\s+(?:ימי\\s+)?מילואים\\s+${NEVER_WORD}`, // אין לי ימי מילואים בכלל
  `לא\\s+${SERVE_WORD}\\s*(?:ב)?(?:מילואים\\s+)?${NEVER_WORD}\\s*$`, // לא שירתתי בכלל
  `^(?:אני\\s+)?לא\\s+(?:משרת(?:ת)?\\s+)?(?:ב)?מילואים\\s*[.!]?$`, // אני לא במילואים
  `^(?:אני\\s+)?לא\\s+מילואימניק(?:ית)?`,
].join('|'));
export const neverServed = (q) => NEVER_SERVED_RE.test(q) && !/20\d\d|השנה|שנה שעברה|תשפ"ו/.test(q);

export const SELF_SERVICE =/(?:עשיתי|שירתתי|הייתי)[^?]{0,40}(?:מילואים|ימים|צו 8|שמ"פ)|אני (?:מילואימניק|מילואימניקית|משרת(?:ת)? מילואים|במילואים)/;

const NUMBER_CHIPS = {
  days2026: [0, 10, 20, 30, 45, 60, 90], maxStreak2026: [7, 10, 14, 21, 30], tzav8Days: [0, 30, 60, 120, 240],
  days2025: [0, 10, 20, 30, 60, 90], kidsUnder14: [0, 1, 2, 3, 4], kidsUnder18: [0, 1, 2, 3, 4], studentDays: [10, 21, 50, 80], tzav8MaxStreak: [14, 21, 30, 45, 60],
};
// Questions people ask mid-interview; the agent answers them from the sources and comes back.
const HELP = {
  days2026: ['איפה רואים כמה ימים עשיתי?'], tier: ['מה זה מדרג פעילות?', 'איך מבררים את המדרג?'], maxStreak2026: ['למה הרצף חשוב?'],
  tzav8Days: ['מה זה צו 8?'], employment: ['בעל חברה נחשב עצמאי?'], expenses: ['מה נחשב הוצאה?'],
};
const TIER_HINT = { 'A+': 'גדוד לוחם', A: 'חטיבה', B: 'אוגדה', C: 'הגמ"ר', D: 'הדרכה/אבטחה', E: 'מטות' };

export function choiceLabel(field, o) {
  if (o === 'unknown') return 'לא יודע/ת';
  if (field === 'tier') return `${TIER_LABEL[o]} – ${TIER_HINT[o]}`;
  if (field === 'combatLegacy') return { combat: 'מערך לוחם', hagmar: 'הגמ"ר', rear: 'עורף / מטה' }[o];
  if (o === 'none') return field === 'partner' ? 'רווק/ה' : 'לא';
  return OPTION_LABELS[o] || o;
}

function valueLabel(field, v) {
  if (FIELDS[field]?.type === 'choice') return choiceLabel(field, v);
  if (Array.isArray(v)) return v.length ? v.map((x) => OPTION_LABELS[x] || x).join(', ') : 'אף אחת';
  if (v === true) return 'כן';
  if (v === false) return 'לא';
  return String(v);
}

// One line confirming what was understood, shown above the next question.
export function ack(field, v) {
  switch (field) {
    case 'days2026':
      // 0 this year still leaves the war days (7.10.23–31.12.25) and 2025 – say why the check goes on.
      if (v === 0) return 'בלי ימי מילואים ב-2026. נבדוק עוד 2 דברים – ימי המלחמה ו-2025 – כי גם עליהם מגיעים מענקים ונקודות זיכוי. לא עשית מילואים בכלל? אפשר לכתוב "לא עשיתי מילואים בכלל"';
      return v >= 60 ? `${v} ימים 💪 תודה על השירות` : `${v} ימים`;
    case 'tier': return v === 'unknown' ? 'מדרג לא ידוע – אציג טווחים' : v === 'A+' ? `מדרג ${TIER_LABEL[v]} (גדוד לוחם)` : `מדרג ${TIER_LABEL[v]} (${TIER_HINT[v]})`;
    case 'kidsUnder14': return v ? `${v} ילדים עד 14` : 'אין ילדים עד 14';
    case 'tzav8Days': return v ? `${v} ימי צו 8` : 'בלי ימי צו 8';
    default: return `${FIELDS[field].label}: ${valueLabel(field, v)}`;
  }
}

function options(field) {
  const def = FIELDS[field];
  const send = (label, value) => ({ label, answer: { field, value } });
  let items = [];
  if (def.type === 'bool') items = [send('כן', true), send('לא', false)];
  else if (def.type === 'choice') items = def.options.map((o) => send(choiceLabel(field, o), o));
  else if (def.type === 'number') items = (NUMBER_CHIPS[field] || []).map((n) => send(String(n), n));
  // Several can be picked: each chip toggles, and "סיימתי לבחור" sends them all together.
  else if (def.type === 'multi') items = [...def.options.map((o) => ({ label: OPTION_LABELS[o], toggle: o, kind: 'toggle' })), { label: '✓ סיימתי לבחור', kind: 'confirm', field }, send('לא היו הוצאות', [])];
  if (!def.options?.includes('unknown')) items.push({ label: 'לא יודע/ת', answer: { field, skip: true }, kind: 'skip' });
  for (const q of HELP[field] || []) items.push({ label: q, kind: 'q' });
  // The first question also catches soldiers in regular / career service.
  if (field === 'days2026') items.push({ label: 'אני בשירות סדיר / קבע', message: 'אני בשירות סדיר', kind: 'skip' });
  return items;
}

export function countQuestions(state) {
  const phase = state.interview?.phase || 'quick';
  // In the quick check: its own questions, plus the follow-ups on the expenses picked (e.g. the
  // longest call-up for a babysitter), which come after the expenses question.
  const steps = state.interview?.steps || [];
  const ei = steps.findIndex((s) => s.includes('expenses'));
  const follow = ei < 0 ? [] : [...new Set(steps.slice(ei + 1).flat().filter((f) => !QUICK.includes(f)))];
  const asked = phase === 'quick'
    ? (state.interview?.asked || []).filter((f) => QUICK.includes(f)).length + follow.length
    : (state.interview?.asked || []).length;
  // The question about the war role comes only after 30+ war days: count it while that's still
  // unknown, so the total doesn't jump up in the middle.
  const p = state.profile;
  const maybe = phase === 'quick' && p.tzav8Days === undefined && p.combatLegacy === undefined && !(p._skipped || []).includes('tzav8Days') ? 1 : 0;
  return { asked, total: asked + remainingFields(p, phase).length + maybe };
}

// The next question as an event for the chat page, or null when the check is complete.
export function nextQuestion(state, { ackText } = {}) {
  const phase = state.interview.phase;
  const field = remainingFields(state.profile, phase)[0];
  state.interview.pending = field || null;
  if (!field) return null;
  const def = FIELDS[field];
  const { asked, total } = countQuestions(state);
  return {
    type: 'question',
    field,
    kicker: phase === 'quick' ? `${QUICK.includes(field) ? 'בדיקת זכאות' : 'שאלת המשך על ההוצאות'} · שאלה ${asked + 1} מתוך ${total}` : `שאלון מלא · שאלה ${asked + 1} (נשארו עוד ${total - asked})`,
    ack: ackText || '',
    text: def.short || def.question,
    hint: def.hint || '',
    options: [...options(field), ...((state.interview.steps || []).length ? [{ label: '↩️ חזרה לשאלה הקודמת', message: 'חזרה לשאלה הקודמת', kind: 'back' }] : [])],
    multi: def.type === 'multi',
  };
}

// Every answer is a step (with the details copied from it, e.g. the 2025 role); going back undoes
// the last step and asks that question again.
export const BACK_RE = /^(?:↩️\s*)?(?:חזרה|לחזור|חזור|תחזור|תחזרי)(?:\s+(?:לשאלה|שאלה|אחת))?(?:\s+(?:הקודמת|אחורה|קודמת))?\s*[.!]?$|^אחורה$/;
export function recordStep(state, fields) {
  state.interview.steps = [...(state.interview.steps || []), [...new Set(fields)]].slice(-30);
}
export function goBack(state) {
  const step = (state.interview?.steps || []).pop();
  if (!step) return false;
  const p = state.profile;
  for (const f of step) {
    delete p[f];
    state.interview.asked = (state.interview.asked || []).filter((x) => x !== f);
    if (p._skipped) p._skipped = p._skipped.filter((x) => x !== f);
  }
  state.interview.done = false;
  return true;
}

// "באיזה מערך שירתת ב-2023–2025?" already answers "מה היה התפקיד שלך ב-2025?" (and the other way
// round), so the same thing is never asked twice.
export function linkRoles(state) {
  const p = state.profile;
  const roles = ['combat', 'hagmar', 'rear'];
  const copied = [];
  const copy = (from, to) => {
    if (roles.includes(p[from]) && (p[to] === undefined || p[to] === null)) {
      p[to] = p[from];
      state.interview.asked = [...new Set([...(state.interview.asked || []), to])];
      copied.push(to);
    }
  };
  copy('combatLegacy', 'combat2025');
  copy('combat2025', 'combatLegacy');
  return copied;
}

export function startInterview(state, phase = 'quick') {
  state.interview = { phase, pending: null, asked: state.interview?.asked || [], steps: state.interview?.steps || [] };
}

// Applies an answer to the pending question. `answer` = { field, value } | { field, skip } from a
// button; otherwise the free text is parsed. Returns { kind: 'value'|'skip'|'question'|'unclear', ack }.
export function applyAnswer(state, text, answer) {
  const field = state.interview?.pending;
  if (!field) return { kind: 'none' };
  let r;
  if (answer && answer.field === field) r = answer.skip ? { skip: true } : { value: answer.value };
  else r = parseAnswer(field, text);
  if (r.question) return { kind: 'question' };
  if (r.unclear) return { kind: 'unclear' };
  const mark = () => { state.interview.asked = [...new Set([...(state.interview.asked || []), field])]; };
  if (r.skip) {
    state.profile._skipped = [...new Set([...(state.profile._skipped || []), field])];
    mark();
    recordStep(state, [field]);
    return { kind: 'skip', ack: 'דילגנו – אפשר לחזור לזה אחר כך' };
  }
  const clean = sanitizeProfile({ [field]: r.value });
  if (!(field in clean)) return { kind: 'unclear' };
  state.profile = { ...state.profile, ...clean };
  mark();
  recordStep(state, [field, ...linkRoles(state)]);
  return { kind: 'value', ack: ack(field, clean[field]) };
}

// Until the check has started: the two ways to start it, and the 3010 shortcut.
export function startOptions() {
  return [
    { label: `✅ בדיקת זכאות מהירה (${QUICK.length} שאלות)`, message: 'בדיקת זכאות מהירה', kind: 'main' },
    { label: '🔍 שאלון מלא – כל הזכויות', message: 'שאלון מלא', kind: 'main' },
    { label: '📎 יש לי טופס 3010 (חוסך שאלות)', kind: 'upload' },
  ];
}

// After the summary: offer the extended check (the rest of the questions) and the next steps.
export function afterSummaryOptions(state) {
  const more = state.interview?.phase === 'quick' ? remainingFields(state.profile, 'all').length : 0;
  return [
    { label: '📋 לתכנית העבודה', kind: 'plan' },
    more ? { label: `🔍 להמשיך עוד ${more} שאלות`, message: 'שאלון מלא', kind: 'main' } : null,
    { label: '📎 להעלות טופס 3010', kind: 'upload' },
    { label: 'איך מגישים לקרן הסיוע?', kind: 'q' },
  ].filter(Boolean);
}
