// An orderly eligibility check, like the classic agent: when someone asks "מה מגיע לי", the agent
// asks the short set of questions that decide eligibility (one at a time, "שאלה 2 מתוך 7", with
// answer buttons), and only then summarizes exactly what they get. The questions, their order and
// the answer parsing are deterministic code; the model only writes the final summary.

import { QUICK, remainingFields } from './core/engine.js';
import { FIELDS, OPTION_LABELS, TIER_LABEL } from './core/kb/fields.js';
import { parseAnswer } from './core/nlu.js';
import { sanitizeProfile } from './tools.js';

// "What do I get?" – starts the check.
export const ELIGIBILITY_INTENT = /מה מגיע לי|מה מגיעה לי|מה מגיעים לי|מגיע לי משהו|מה אני זכאי|מה אני זכאית|על מה אני זכאי|בדיקת זכאות|לבדוק זכאות|לבדוק מה מגיע|תבדוק(?:י)? מה מגיע|הזכויות שלי|אילו זכויות יש לי/;
export const EXTENDED_INTENT = /בדיקה מורחבת/;

const NUMBER_CHIPS = {
  days2026: [10, 20, 30, 45, 60, 90], maxStreak2026: [7, 10, 14, 21, 30], tzav8Days: [0, 30, 60, 120, 240],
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
    case 'days2026': return v >= 60 ? `${v} ימים 💪 תודה על השירות` : `${v} ימים`;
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
  else if (def.type === 'multi') items = [...def.options.map((o) => send(OPTION_LABELS[o], [o])), send('לא היו הוצאות', [])];
  if (!def.options?.includes('unknown')) items.push({ label: 'לא יודע/ת', answer: { field, skip: true }, kind: 'skip' });
  for (const q of HELP[field] || []) items.push({ label: q, kind: 'q' });
  return items;
}

export function countQuestions(state) {
  const phase = state.interview?.phase || 'quick';
  const asked = (state.interview?.asked || []).filter((f) => phase !== 'quick' || QUICK.includes(f)).length;
  return { asked, total: asked + remainingFields(state.profile, phase).length };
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
    kicker: phase === 'quick' ? `בדיקת זכאות · שאלה ${asked + 1} מתוך ${total}` : `בדיקה מורחבת · עוד ${total - asked} שאלות`,
    ack: ackText || '',
    text: def.short || def.question,
    hint: def.hint || '',
    options: options(field),
  };
}

export function startInterview(state, phase = 'quick') {
  state.interview = { phase, pending: null, asked: state.interview?.asked || [] };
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
    return { kind: 'skip', ack: 'דילגנו – אפשר לחזור לזה אחר כך' };
  }
  const clean = sanitizeProfile({ [field]: r.value });
  if (!(field in clean)) return { kind: 'unclear' };
  state.profile = { ...state.profile, ...clean };
  mark();
  return { kind: 'value', ack: ack(field, clean[field]) };
}

// After the summary: offer the extended check (the rest of the questions) and the next steps.
export function afterSummaryOptions(state) {
  const more = state.interview?.phase === 'quick' ? remainingFields(state.profile, 'all').length : 0;
  return [
    { label: '📋 תכנית העבודה שלי', kind: 'plan' },
    more ? { label: `🔍 בדיקה מורחבת (עוד ${more} שאלות)`, kind: 'main' } : null,
    { label: '📎 להעלות טופס 3010', kind: 'upload' },
    { label: 'איך מגישים לקרן הסיוע?', kind: 'q' },
  ].filter(Boolean);
}
