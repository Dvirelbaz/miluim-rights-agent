// The end of the eligibility check: a clear summary and a work plan, both built by code from the
// eligibility engine (src/core/engine.js) – one line per right, every date once, grouped by what
// the person has to do, the most urgent first. No model writes these: amounts and dates must be exact.

import { evaluate, remainingFields } from './core/engine.js';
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
const INFO = new Set(['job_protection', 'arnona']);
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
    else if (INFO.has(r.id)) { kind = 'info'; label = r.id === 'arnona' ? 'מבקשים מהרשות המקומית' : 'זכות בעבודה'; } else if (r.claim === 'auto') { kind = 'auto'; label = 'משולם אוטומטית'; } else {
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

// The summary as Markdown with [n] citations (the chat page renders them), and its sources.
export function buildSummary(state, cites) {
  const p = state.profile;
  const items = classify(p);
  const ref = (r) => r.sources.slice(0, 1).map((s) => `[${cites.add({ url: s.url, title: s.title, source: 'מאגר הזכויות' })}]`).join('');
  const line = (it) => `- **${titleOf(it.right)}** – ${it.amount} · ${it.label} ${ref(it.right)}`;
  const urgent = items.filter((i) => i.kind === 'apply' && i.urgent).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const apply = items.filter((i) => i.kind === 'apply' && !i.urgent).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const paid = items.filter((i) => i.kind === 'paid');
  const auto = items.filter((i) => i.kind === 'auto').sort((a, b) => (a.date || '0').localeCompare(b.date || '0'));
  const info = items.filter((i) => i.kind === 'info');

  const out = [`**הסיכום שלך** – לפי מה שסיפרת: ${profileLine(p)}`];
  const section = (title, list) => { if (list.length) out.push('', `**${title}**`, ...list.map(line)); };
  section('⏰ דחוף – להגיש בקרוב', urgent);
  section('📝 להגיש בקשה', apply);
  section('💸 היה אמור להיכנס כבר – לבדוק בחשבון הבנק', paid);
  section('📅 ייכנס אוטומטית – רק לוודא שפרטי הבנק מעודכנים', auto);
  section('🛡️ זכויות שחשוב להכיר', info);

  const future = [...urgent, ...apply, ...auto].reduce((s, i) => s + i.value, 0);
  if (future) out.push('', `**סה"כ משוער שעוד יגיע אליך: כ-${future.toLocaleString('he-IL')} ₪** (בלי שכר המילואים, ובלי החזרים שתלויים בהוצאות שלך).`);

  // What else could be checked – said plainly, with how many questions it takes.
  const res = evaluate(p);
  const more = res.possible.length;
  const left = state.interview?.phase === 'all' ? 0 : remainingFields(p, 'all').length;
  if (more && left) out.push('', `🔍 **בדקתי את הזכויות העיקריות.** יש עוד ${more} זכויות שתלויות בפרטים שעוד לא שאלתי – למשל הוצאות שהיו לך בזמן המילואים, עבודה של בן/בת הזוג או נקודות זיכוי במס. כדי לבדוק גם אותן: "בדיקה מורחבת" – עוד ${left} שאלות קצרות.`);
  out.push('', '📋 **תכנית העבודה שלך מוכנה:** מה לעשות, אילו מסמכים להכין ועד מתי – מסודר מהדחוף ביותר. לוחצים על "תכנית העבודה שלי".');
  return out.join('\n');
}

// The work plan: what to do, which documents each request needs, until when – most urgent first:
// urgent requests, then checks to do now (bank details, payments that should have arrived),
// then the other requests by deadline, and last the automatic payments still to come.
const BANK_STEP = /פרטי חשבון הבנק מעודכנים|לחשבון הבנק הרשום/;
export function buildPlan(state) {
  const p = state.profile;
  const items = classify(p);
  const plan = [];
  const src = (r) => r.sources.slice(0, 2).map((s) => ({ title: s.title, url: s.url }));
  const formOf = (r) => {
    const f = formFields(r.id);
    if (f) return { link: f.url, formTitle: f.title, topic: f.topic };
    if (r.id === 'self_employed_tax_track') return { link: LINKS.kerenSelfEmployed, formTitle: 'מרכז העצמאים של קרן הסיוע', topic: null };
    if (r.id === 'tax_points') return { link: LINKS.taxPersonal, formTitle: 'החזר מס – רשות המסים', topic: null };
    return { link: null, formTitle: null, topic: null };
  };
  // ID number and bank details are typed into the official form, never collected here.
  const docsOf = (r) => (r.documents(p) || []).filter((d) => !/^מספר תעודת זהות|^פרטי חשבון בנק|^אין לצרף/.test(d));
  const request = (it) => {
    const r = it.right;
    return {
      id: r.id, group: it.urgent ? 'urgent' : 'apply', title: titleOf(r), amount: it.amount, due: it.date, dueLabel: it.label, daysLeft: it.daysLeft,
      provider: r.provider, ...formOf(r),
      steps: (r.steps(p) || []).filter((t) => !BANK_STEP.test(t)).map((text, i) => ({ id: `${r.id}#${i}`, text })),
      documents: docsOf(r), sources: src(r),
    };
  };
  const byDue = (a, b) => (a.date || '9').localeCompare(b.date || '9');
  const apply = items.filter((i) => i.kind === 'apply');

  apply.filter((i) => i.urgent).sort(byDue).forEach((it) => plan.push(request(it)));
  if (items.some((i) => i.kind !== 'info')) {
    plan.push({
      id: 'bank_details', group: 'check', title: 'לוודא שפרטי חשבון הבנק מעודכנים באתר המילואים', amount: '', due: null,
      dueLabel: 'עכשיו – כל התשלומים וההחזרים נכנסים לחשבון הזה', provider: 'אתר המילואים', link: LINKS.miluimSite, formTitle: 'אתר המילואים – האזור האישי', topic: null,
      steps: [{ id: 'bank_details#1', text: 'להיכנס לאזור האישי באתר המילואים ולבדוק את פרטי חשבון הבנק' }],
      documents: [], sources: [],
    });
  }
  for (const it of items.filter((i) => i.kind === 'paid')) {
    plan.push({
      id: it.right.id, group: 'check', title: titleOf(it.right), amount: it.amount, due: it.date, dueLabel: it.label,
      provider: it.right.provider, link: null,
      steps: [{ id: `${it.right.id}#check`, text: 'לבדוק בדפי חשבון הבנק שהתשלום נכנס' }, { id: `${it.right.id}#call`, text: `לא נכנס או לא תואם – לפנות ל${CONTACTS.miluimHotline}` }],
      documents: [], sources: src(it.right),
    });
  }
  apply.filter((i) => !i.urgent).sort(byDue).forEach((it) => plan.push(request(it)));
  for (const it of items.filter((i) => i.kind === 'auto').sort((a, b) => (a.date || '0').localeCompare(b.date || '0'))) {
    plan.push({
      id: it.right.id, group: 'auto', title: titleOf(it.right), amount: it.amount, due: it.date, dueLabel: it.label,
      provider: it.right.provider, link: null,
      steps: [{ id: `${it.right.id}#arrived`, text: it.date ? `לבדוק שנכנס (${fmt(it.date)})` : 'לבדוק שנכנס' }],
      documents: [], sources: src(it.right),
    });
  }
  for (const it of items.filter((i) => i.kind === 'info')) plan.push({ ...request(it), group: 'info', dueLabel: it.label });
  return { profile: profileLine(p), createdAt: todayISO(), items: plan };
}
