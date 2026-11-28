// Copied from the classic agent (public/engine.js) on 26.11.2026. From now on the RAG agent owns this
// copy: edit it here, in rag/. The classic agent keeps its own file and is not affected.

// Eligibility engine: deterministic rules over the client profile.
// The LLM never decides eligibility – it only collects the profile and explains these results.

import { RIGHTS, CATEGORY_LABEL, CHECKED } from './kb/rights.js';
import { FIELDS } from './kb/fields.js';
import { formFields } from './kb/forms.js';

export function evaluateRight(right, p) {
  const conds = right.check(p);
  const failed = conds.find(([ok]) => ok === false);
  if (failed) return { status: 'not_eligible', reason: `לא מתקיים: ${failed[1]}` };
  const missing = conds.filter(([ok]) => ok === null);
  if (missing.length) {
    return { status: 'possible', missing: [...new Set(missing.map(([, , f]) => f))], needs: missing.map(([, l]) => l) };
  }
  return { status: 'eligible', met: conds.map(([, l]) => l) };
}

// Facts that follow from a zero: no reserve days in 2026 → no streak in 2026; no war days → no
// war streak. They are never asked.
export function withDerived(p) {
  const d = { ...p };
  if (p.days2026 === 0 && (d.maxStreak2026 === undefined || d.maxStreak2026 === null)) d.maxStreak2026 = 0;
  if (p.tzav8Days === 0 && (d.tzav8MaxStreak === undefined || d.tzav8MaxStreak === null)) d.tzav8MaxStreak = 0;
  return d;
}

// No reserve service at all – not in 2026, not in the war (7.10.23–31.12.25), not in 2025:
// none of the rights here applies, and the questionnaire can stop.
export const noService = (p) => p.days2026 === 0 && p.tzav8Days === 0 && p.days2025 === 0;

export function evaluate(p) {
  const out = { eligible: [], possible: [], not_eligible: [] };
  const q = withDerived(p);
  for (const r of RIGHTS) {
    if (noService(q)) { out.not_eligible.push({ right: r, status: 'not_eligible', reason: 'לא היו ימי מילואים', amount: r.amount(q) }); continue; }
    const res = evaluateRight(r, q);
    out[res.status].push({ right: r, ...res, amount: r.amount(q) });
  }
  return out;
}

// Fields that only make sense given earlier answers.
function relevant(field, p) {
  const hasPartner = ['married', 'partner', 'ex_with_child'].includes(p.partner);
  switch (field) {
    case 'kidsUnder18': return p.kidsUnder14 !== undefined;
    case 'spouseWork': case 'spouseIncomeHit': case 'birthLeaveExtended': return hasPartner;
    case 'specialNeedsChild': return (p.kidsUnder18 || p.kidsUnder14 || 0) > 0;
    case 'studentDays': return p.isStudent === true;
    case 'tzav8MaxStreak': return (p.tzav8Days || 0) >= 45;
    case 'combatLegacy': return (p.tzav8Days || 0) >= 30;
    case 'combat2025': return (p.days2025 || 0) >= 30;
    case 'commanderRole': return ['A+', 'A'].includes(p.tier);
    case 'maxStreak2026': return (p.days2026 || 0) >= 10;
    case 'livesAbroad': case 'loneSoldier': return (p.days2026 || 0) >= 10;
    default: return true;
  }
}

// The quick check: few questions that unlock most of the money, results right after.
// Everything else is the optional extended check.
// 8–10 questions (combatLegacy only after 30+ war days): the ones that decide most of the money,
// including the 2025 payments and the Keren reimbursements.
// The three service questions come first: with no reserve days at all the check ends right there.
export const QUICK = ['days2026', 'tzav8Days', 'days2025', 'tier', 'employment', 'partner', 'kidsUnder14', 'isStudent', 'combatLegacy', 'expenses'];
const GATES = ['days2026', 'tzav8Days', 'days2025'];

// Picks the unanswered field that unlocks the most "possible" rights.
export function nextField(p, phase = 'all') {
  return remainingFields(p, phase)[0] || null;
}

// Interview stages shown in the progress bar.
export const STAGES = [
  { id: 'service', label: 'השירות', icon: '🎖️', fields: ['days2026', 'tier', 'maxStreak2026', 'tzav8Days', 'combatLegacy', 'days2025', 'combat2025', 'tzav8MaxStreak', 'commanderRole'] },
  { id: 'work', label: 'עבודה ולימודים', icon: '💼', fields: ['employment', 'isStudent', 'studentDays'] },
  { id: 'family', label: 'משפחה', icon: '👨‍👩‍👧', fields: ['partner', 'kidsUnder14', 'kidsUnder18', 'spouseWork', 'spouseIncomeHit', 'birthLeaveExtended', 'specialNeedsChild'] },
  { id: 'special', label: 'מצבים מיוחדים', icon: '🧭', fields: ['livesAbroad', 'loneSoldier'] },
  { id: 'expenses', label: 'הוצאות', icon: '🧾', fields: ['expenses'] },
];

// Progress = answered / (answered + still to ask) within the phase, plus per stage.
export function progress(p, answered, phase = 'all') {
  const remaining = remainingFields(p, phase);
  const done = new Set(phase === 'quick' ? answered.filter((f) => QUICK.includes(f)) : answered);
  const total = done.size + remaining.length;
  return {
    percent: total ? Math.round((done.size / total) * 100) : 0,
    remaining: remaining.length,
    stages: STAGES.map((s) => {
      const left = s.fields.filter((f) => remaining.includes(f)).length;
      const got = s.fields.filter((f) => done.has(f)).length;
      return { ...s, left, got, state: left === 0 ? (got ? 'done' : 'skip') : got ? 'active' : 'todo' };
    }),
  };
}

// Firm money value of an eligible item when its amount is a single estimate ("כ-1,250 ₪" or "1,250 ₪");
// caps ("עד …") and ranges don't count.
export function estimateValue(item) {
  const m = /^(?:הערכה: )?(?:כ-)?([\d,]+) ₪/.exec(item.amount);
  return m ? Number(m[1].replace(/,/g, '')) : 0;
}

export function remainingFields(p0, phase = 'all') {
  const p = withDerived(p0);
  const skipped = new Set(p._skipped || []);
  const res = evaluate(p);
  // Nothing left that could apply (e.g. no reserve days at all): no more questions.
  if (!res.possible.length && GATES.every((f) => p[f] !== undefined && p[f] !== null)) return [];
  const score = {};
  for (const r of res.possible) {
    for (const f of r.missing) score[f] = (score[f] || 0) + (r.right.kind === 'expense' ? 0.3 : 1);
  }
  const open = (f) => !skipped.has(f) && (p[f] === undefined || p[f] === null) && relevant(f, p);
  if (phase === 'quick') {
    // An expense picked in the quick check is followed up: the details its refund depends on
    // (e.g. babysitter → the longest call-up) are asked right after.
    const follow = Array.isArray(p.expenses)
      ? res.possible.filter((r) => r.right.kind === 'expense').flatMap((r) => r.missing).filter((f) => FIELDS[f] && !QUICK.includes(f))
      : [];
    const matters = (f) => GATES.includes(f) || score[f] > 0;
    return [...QUICK.filter(open).filter(matters), ...new Set(follow.filter(open))];
  }
  const candidates = Object.keys(FIELDS)
    .filter(open)
    .filter((f) => FIELDS[f].priority <= 6 || score[f]);
  // Core questions (priority ≤ 6) first in fixed order, then by how many rights each unlocks,
  // and the expenses checklist always last.
  const rank = (f) => (FIELDS[f].priority <= 6 ? 0 : f === 'expenses' ? 2 : 1);
  candidates.sort((a, b) => rank(a) - rank(b)
    || (rank(a) === 1 ? (score[b] || 0) - (score[a] || 0) : 0)
    || FIELDS[a].priority - FIELDS[b].priority);
  return candidates;
}

export function isUrgent(item) {
  return item.right.urgent === true;
}

// ───────── WhatsApp-friendly Hebrew formatting ─────────

export function formatSummary(p) {
  const res = evaluate(p);
  const lines = [];
  lines.push(`✅ *נמצאו ${res.eligible.length} זכויות שמגיעות לך* (בדיקה לפי מידע מעודכן ל-${fmtDate(CHECKED)})`);
  const groups = {};
  for (const it of res.eligible) {
    const key = isUrgent(it) ? 'urgent' : it.right.category;
    (groups[key] ||= []).push(it);
  }
  const order = ['urgent', 'automatic', 'income', 'keren', 'business', 'student', 'tax', 'legacy', 'rights'];
  let n = 0;
  for (const key of order) {
    if (!groups[key]) continue;
    lines.push('', `*${CATEGORY_LABEL[key]}*`);
    for (const it of groups[key]) {
      n += 1;
      lines.push(`${n}. ${it.right.title} – ${it.amount}`);
    }
  }
  const maybe = res.possible.filter((it) => it.right.kind !== 'expense');
  if (maybe.length) {
    lines.push('', `🔍 *ייתכן שמגיעות לך עוד ${maybe.length}* – צריך עוד פרט:`);
    for (const it of maybe.slice(0, 6)) lines.push(`• ${it.right.title} (חסר: ${it.needs.join(', ')})`);
  }
  lines.push('', 'כתוב/י מספר זכות כדי לקבל שלבים, מסמכים וקישור להגשה. ℹ️ המידע אינו ייעוץ משפטי; הסכומים הם הערכה.');
  return lines.join('\n');
}

export function formatRightDetails(right, p) {
  const steps = right.steps(p);
  const docs = right.documents(p);
  const lines = [
    `*${right.title}*`,
    `גורם מטפל: ${right.provider}`,
    '',
    right.summary,
    '',
    `💰 סכום: ${right.amount(p)}`,
    `📅 מועד: ${right.deadline}`,
  ];
  if (steps.length) lines.push('', '*שלבים:*', ...steps.map((s, i) => `${i + 1}. ${s}`));
  if (docs.length) lines.push('', '*מסמכים להכין:*', ...docs.map((d) => `☐ ${d}`));
  if (right.notes) lines.push('', `⚠️ ${right.notes}`);
  lines.push('', '*מקורות:*', ...right.sources.map((s) => `• ${s.title}: ${s.url}`), `(נבדק ${fmtDate(CHECKED)})`);
  return lines.join('\n');
}

// Numbered list in the same order as formatSummary, so "3" maps to the right item.
export function eligibleInDisplayOrder(p) {
  const res = evaluate(p);
  const order = ['urgent', 'automatic', 'income', 'keren', 'business', 'student', 'tax', 'legacy', 'rights'];
  const key = (it) => (isUrgent(it) ? 'urgent' : it.right.category);
  return order.flatMap((k) => res.eligible.filter((it) => key(it) === k));
}

// Every field of the official form for this right, in order, with what to enter.
// Deliberately leaves out unit, rank and role (the IDF form forbids them); personal details
// (ID, name, phone, email) are marked for the client to type – we never hold them.
export function submissionPacket(right, p) {
  const form = right.form && formFields(right.id);
  if (!form) return null; // e.g. the Tax Authority grant – submitted in its own personal area
  const freeText = draftFreeText(right, p);
  const rows = form ? form.fields.map((f) => {
    const row = { label: f.label, kind: f.kind, required: f.required, hint: f.hint || '' };
    if (f.kind === 'fixed' || f.kind === 'profile') row.value = f.value(p);
    if (f.kind === 'amount') row.value = right.amount(p);
    if (f.kind === 'text') row.value = freeText;
    // The general upload slot gets the full document list; dedicated slots (license, debrief…) speak for themselves.
    if (f.kind === 'file') row.list = /^העלאת קבצים/.test(f.label) ? right.documents(p).filter((d) => !/^מספר תעודת זהות|^פרטי חשבון בנק|^אין לצרף/.test(d)) : [];
    return row;
  }) : null;
  return {
    url: form ? form.url : right.form.url,
    formTitle: form ? form.title : right.provider,
    topic: right.form.topic,
    amount: right.amount(p),
    freeText,
    documents: right.documents(p),
    rows,
  };
}

function draftFreeText(right, p) {
  const parts = [];
  if (known(p.days2026)) parts.push(`ביצעתי ${p.days2026} ימי שמ"פ בשנת 2026`);
  if (known(p.maxStreak2026)) parts.push(`מתוכם רצף של ${p.maxStreak2026} ימים`);
  if (right.category === 'legacy' && known(p.tzav8Days)) parts.push(`ו-${p.tzav8Days} ימי צו 8 בין 7.10.23 ל-31.12.25`);
  return [
    `שלום, אני משרת/ת מילואים. ${parts.join(', ')}.`,
    `מבקש/ת ${right.title} בהתאם לסעיף ${right.form.section} בתקנון קרן הסיוע.`,
    'ההוצאה/הפגיעה הייתה בחפיפה לתקופת השירות. מצורפים המסמכים הנדרשים.',
    'תודה.',
  ].join('\n');
}

// Short Hebrew description of the profile, used to ground the AI answer.
export function profileText(p) {
  return Object.entries(FIELDS)
    .filter(([f]) => known(p[f]))
    .map(([f, def]) => `${def.label}: ${Array.isArray(p[f]) ? p[f].join(', ') : p[f]}`)
    .join('; ');
}

function known(v) {
  return v !== undefined && v !== null && v !== '' && v !== 'unknown';
}

function fmtDate(iso) {
  const [y, m, d] = iso.split('-');
  return `${Number(d)}.${Number(m)}.${y}`;
}
