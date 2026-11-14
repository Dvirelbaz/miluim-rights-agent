// Eligibility engine: deterministic rules over the client profile.
// The LLM never decides eligibility – it only collects the profile and explains these results.

import { RIGHTS, CATEGORY_LABEL, CHECKED } from './kb/rights.js';
import { FIELDS } from './kb/fields.js';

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

export function evaluate(p) {
  const out = { eligible: [], possible: [], not_eligible: [] };
  for (const r of RIGHTS) {
    const res = evaluateRight(r, p);
    out[res.status].push({ right: r, ...res, amount: r.amount(p) });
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

// Picks the unanswered field that unlocks the most "possible" rights.
export function nextField(p) {
  const skipped = new Set(p._skipped || []);
  const res = evaluate(p);
  const score = {};
  for (const r of res.possible) {
    for (const f of r.missing) score[f] = (score[f] || 0) + (r.right.kind === 'expense' ? 0.3 : 1);
  }
  const candidates = Object.keys(FIELDS)
    .filter((f) => !skipped.has(f) && (p[f] === undefined || p[f] === null) && relevant(f, p))
    .filter((f) => FIELDS[f].priority <= 6 || score[f]);
  candidates.sort((a, b) => (FIELDS[a].priority <= 3 ? -1 : 0) - (FIELDS[b].priority <= 3 ? -1 : 0)
    || (score[b] || 0) - (score[a] || 0) || FIELDS[a].priority - FIELDS[b].priority);
  return candidates[0] || null;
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

function fmtDate(iso) {
  const [y, m, d] = iso.split('-');
  return `${Number(d)}.${Number(m)}.${y}`;
}
