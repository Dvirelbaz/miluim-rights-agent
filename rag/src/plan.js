// The end of the eligibility check: a clear summary and a work plan, both built by code from the
// eligibility engine (src/core/engine.js) – one line per right, every date once, grouped by what
// the person has to do, the most urgent first. No model writes these: amounts and dates must be exact.

import { evaluate, remainingFields, noService } from './core/engine.js';
import { TIER_LABEL, OPTION_LABELS } from './core/kb/fields.js';
import { CONTACTS, LINKS } from './core/kb/sources.js';
import { formFields } from './core/kb/forms.js';

const DAY = 86400000;
const fmt = (iso) => { const [y, m, d] = iso.split('-'); return `${Number(d)}.${Number(m)}.${y}`; };
const todayISO = () => new Date().toISOString().slice(0, 10);

// When each automatic payment arrives (2026 policy and כל זכות; checked 26.11.2026).
const TIMING = {
  tagmul_nosaf: { kind: 'auto', date: '2027-05-01', label: 'ישולם ב-1.5.2027' },
  tagmul_meyuhad: { kind: 'auto', date: '2027-05-01', label: 'ישולם ב-1.5.2027' },
  tagmul_nosaf_2025: { kind: 'paid', date: '2026-05-01', label: 'היה אמור להיכנס עד 1.5.2026' },
  tagmul_meyuhad_2025: { kind: 'paid', date: '2026-05-01', label: 'היה אמור להיכנס עד 1.5.2026' },
  household_grant: { kind: 'paid', date: '2026-09-30', label: 'היה אמור להיכנס בספטמבר 2026' },
  personal_expenses: { kind: 'auto', label: 'משולם אוטומטית – אין מה להגיש' },
  family_grant: { kind: 'auto', label: 'משולם אוטומטית – אין מה להגיש' },
  fighter_wallet: { kind: 'auto', label: 'נטען לארנק הדיגיטלי (Fighter)' },
  vacation_voucher: { kind: 'auto', label: 'שובר, מימוש עד 31.12.2028' },
  special_needs_parent: { kind: 'auto', label: 'משולם אוטומטית' },
  commander_grant: { kind: 'auto', label: 'משולם אוטומטית' },
};
const INFO = new Set(['job_protection']);
// Shorter titles where the knowledge base's title explains too much for one line.
const SHORT = { btl_tagmul: 'שכר על ימי המילואים' };
const titleOf = (r) => SHORT[r.id] || r.title;

// "הערכה: כ-1,610 ₪ (46 ₪ × 35 ימים, הערכה)" → "כ-1,610 ₪"
const cleanAmount = (s) => String(s).replace(/^הערכה:\s*/, '').replace(/\s*\([^)]*(?:הערכה|×)[^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
const firmValue = (s) => { const m = /^(?:כ-)?([\d,]+) ₪$/.exec(cleanAmount(s)); return m ? Number(m[1].replace(/,/g, '')) : 0; };

function firstDate(text) {
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(String(text));
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

function salaryTiming(p) {
  if (p.employment === 'employee') return 'דרך המשכורת – המעסיק ממשיך לשלם';
  if (p.employment === 'both') return 'דרך המשכורת, ועל החלק העצמאי – מביטוח לאומי';
  return 'מביטוח לאומי, עד 3 שבועות אחרי השחרור';
}

// Every eligible right with its timing, kind and sources.
export function classify(p) {
  const res = evaluate(p);
  const today = todayISO();
  return res.eligible.map((it) => {
    const r = it.right;
    let kind;
    let date = null;
    let label;
    if (r.id === 'btl_tagmul') { kind = 'auto'; label = salaryTiming(p); } else if (TIMING[r.id]) ({ kind, date = null, label } = TIMING[r.id]);
    else if (INFO.has(r.id)) { kind = 'info'; label = 'זכות בעבודה'; } else if (r.claim === 'auto') { kind = 'auto'; label = 'משולם אוטומטית'; } else {
      kind = 'apply';
      date = firstDate(r.deadline);
      label = date ? `להגיש עד ${fmt(date)}` : r.deadline;
    }
    const daysLeft = date ? Math.ceil((Date.parse(date) - Date.parse(today)) / DAY) : null;
    const urgent = kind === 'apply' && (r.urgent || (daysLeft !== null && daysLeft <= 60));
    return { right: r, kind, date, label, daysLeft, urgent, amount: cleanAmount(it.amount), value: firmValue(it.amount) };
  });
}

export function profileLine(p) {
  const parts = [];
  if (p.days2026 !== undefined) parts.push(`${p.days2026} ימים ב-2026`);
  if (p.tzav8Days) parts.push(`${p.tzav8Days} ימי צו 8`);
  if (p.days2025) parts.push(`${p.days2025} ימים ב-2025`);
  if (p.tier && p.tier !== 'unknown') parts.push(`מדרג ${TIER_LABEL[p.tier]}`);
  if (p.employment) parts.push(OPTION_LABELS[p.employment]);
  if (p.partner) parts.push(p.partner === 'none' ? 'רווק/ה' : OPTION_LABELS[p.partner]);
  if (p.kidsUnder14) parts.push(`${p.kidsUnder14} ילדים עד 14`);
  if (p.isStudent) parts.push('סטודנט/ית');
  return parts.join(' · ');
}

const byDue = (a, b) => Number(b.urgent) - Number(a.urgent) || (a.date || '9').localeCompare(b.date || '9');

// The message at the end of the questions: short – the details are in the work plan, which opens
// right after it. Numbers come from the engine.
export function buildSummary(state) {
  const p = state.profile;
  const items = classify(p);
  const apply = items.filter((i) => i.kind === 'apply').sort(byDue);
  const auto = items.filter((i) => i.kind === 'auto');
  const paid = items.filter((i) => i.kind === 'paid');
  const future = [...apply, ...auto].reduce((sum, i) => sum + i.value, 0);
  // Nothing applies: say why, without a plan.
  if (!apply.length && !auto.length && !paid.length) {
    if (noService(p)) {
      return ['**סיימנו ✓** לפי מה שסיפרת, לא היו לך ימי מילואים ב-2026, בצו 8 במלחמה (מ-7.10.23) או ב-2025 – ולכן הזכויות כאן לא חלות עליך כרגע.',
        '', 'שירות סדיר או קבע לא נחשב כאן: הזכויות האלה הן לימי מילואים בלבד. לזכויות בסדיר או בקבע כדאי לפנות לקצין/ת הת"ש ביחידה, או לחפש באתר "כל זכות".',
        '', 'טעית באחת התשובות? אפשר לתקן ולהתחיל מחדש. ואם תיקרא/י למילואים – אני כאן 💪'].join('\n');
    }
    return [`**סיימנו ✓** לפי מה שסיפרת (${profileLine(p)}), לא מצאתי כרגע זכויות כספיות שמגיעות לך.`,
      '', 'אפשר לתקן תשובה ולהתחיל מחדש, או לשאול אותי על זכות מסוימת.'].join('\n');
  }
  const full = state.interview?.phase === 'all';
  const out = [`**סיימנו את ${full ? 'השאלון המלא' : 'השאלון המקוצר'} ✓** לפי מה שסיפרת: ${profileLine(p)}`, ''];
  const parts = [];
  if (apply.length) parts.push(`**${apply.length} ${apply.length === 1 ? 'בקשה להגיש' : 'בקשות להגיש'}**${apply[0].urgent ? ` (הדחופה: ${titleOf(apply[0].right)} – ${apply[0].label})` : ''}`);
  if (auto.length) parts.push(`**${auto.length} תשלומים שמגיעים אוטומטית**`);
  if (paid.length) parts.push(`**${paid.length} תשלומים שהיו אמורים להיכנס כבר** – כדאי לבדוק בבנק`);
  out.push(`מה מצאתי: ${parts.join(', ')}.`);
  if (future) out.push(`סה"כ משוער שעוד יגיע אליך: **כ-${future.toLocaleString('he-IL')} ₪** (בלי שכר המילואים, ובלי החזרים שתלויים בהוצאות).`);
  const more = full ? 0 : remainingFields(p, 'all').length;
  if (full) out.push('', '📋 תכנית העבודה שלך מוכנה ותיפתח בעוד כמה שניות. אפשר לחזור אליה בכל רגע בכפתור "התכנית שלי" למעלה.');
  else {
    out.push('', '📋 תכנית העבודה כבר מוכנה – אפשר לעבור אליה עכשיו.');
    if (more) out.push(`🔍 או להמשיך עוד ${more} שאלות, ואבדוק גם את שאר הזכויות (למשל עבודה של בן/בת הזוג, נקודות זיכוי במס, הוצאות נוספות). התכנית תתעדכן בהתאם.`);
  }
  return out.join('\n');
}

// The work plan.
// actions   – what the person has to do, one entry per right (one status each), most urgent first;
//             each with its steps, documents and the official form.
// automatic – what arrives by itself (or should already have arrived), shown at the end.
// know      – rights worth knowing about, nothing to submit.
export function buildPlan(state) {
  const p = state.profile;
  const items = classify(p);
  const src = (r) => r.sources.slice(0, 2).map((x) => ({ title: x.title, url: x.url }));
  const formOf = (r) => {
    const f = formFields(r.id);
    if (f) return { link: f.url, formTitle: f.title, topic: f.topic };
    if (r.id === 'self_employed_tax_track') return { link: LINKS.kerenSelfEmployed, formTitle: 'מרכז העצמאים של קרן הסיוע', topic: null };
    if (r.id === 'tax_points') return { link: LINKS.taxPersonal, formTitle: 'החזר מס – רשות המסים', topic: null };
    return { link: null, formTitle: null, topic: null };
  };
  // ID number and bank details are typed into the official form, never collected here.
  const docsOf = (r) => (r.documents(p) || []).filter((d) => !/^מספר תעודת זהות|^פרטי חשבון בנק|^אין לצרף/.test(d));
  const BANK = /פרטי חשבון הבנק מעודכנים|לחשבון הבנק הרשום/;

  const actions = items.filter((i) => i.kind === 'apply').sort(byDue).map((it) => {
    const r = it.right;
    return {
      id: r.id, urgent: it.urgent, title: titleOf(r), amount: it.amount, due: it.date, dueLabel: it.label, daysLeft: it.daysLeft,
      provider: r.provider, ...formOf(r),
      steps: (r.steps(p) || []).filter((t) => !BANK.test(t)),
      documents: docsOf(r), sources: src(r),
    };
  });
  const automatic = items.filter((i) => i.kind === 'auto' || i.kind === 'paid')
    .sort((a, b) => (a.kind === 'paid' ? 0 : 1) - (b.kind === 'paid' ? 0 : 1) || (a.date || '0').localeCompare(b.date || '0'))
    .map((it) => ({
      id: it.right.id, title: titleOf(it.right), amount: it.amount, label: it.label, paid: it.kind === 'paid',
      check: it.kind === 'paid' ? `לא נכנס? ${CONTACTS.miluimHotline}` : null, sources: src(it.right),
    }));
  const know = items.filter((i) => i.kind === 'info').map((it) => ({
    id: it.right.id, title: titleOf(it.right), summary: it.right.summary, amount: it.amount, sources: src(it.right),
  }));
  const total = [...items.filter((i) => i.kind === 'apply' || i.kind === 'auto')].reduce((sum, i) => sum + i.value, 0);
  return { profile: profileLine(p), createdAt: todayISO(), total, bankLink: LINKS.miluimSite, actions, automatic, know };
}
