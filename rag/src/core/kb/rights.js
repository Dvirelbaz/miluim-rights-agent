// Copied from the classic agent (public/kb/rights.js) on 26.11.2026. From now on the RAG agent owns this
// copy: edit it here, in rag/. The classic agent keeps its own file and is not affected.

// Knowledge base of reserve-duty rights (Israel, IDF reserves), verified on CHECKED.
// Each right has: who pays it, how it is claimed (automatic / apply), a rule `check(p)`
// over the client profile (see fields.js), steps, documents and sources.
//
// check(p) returns a list of conditions; the engine turns them into
// eligible / possible (missing info) / not_eligible. Each condition is
// [ok, label, field] where ok is true, false or null (unknown).

import { CHECKED, SOURCES as S, LINKS as L, CONTACTS as C } from './sources.js';
import { TIER_LABEL } from './fields.js';

const ils = (n) => `${Math.round(n).toLocaleString('he-IL')} ₪`;
const known = (v) => v !== undefined && v !== null && v !== '' && v !== 'unknown';

// condition helpers
const atLeast = (p, field, n, label) => [known(p[field]) ? p[field] >= n : null, label, field];
const tierIn = (p, tiers) => [
  known(p.tier) ? tiers.includes(p.tier) : null,
  `מדרג ${tiers.map((t) => TIER_LABEL[t]).join(' / ')}`,
  'tier',
];
const isTrue = (p, field, label) => [known(p[field]) ? p[field] === true : null, label, field];
const oneOf = (p, field, values, label) => [known(p[field]) ? values.includes(p[field]) : null, label, field];
const hasKids14 = (p) => atLeast(p, 'kidsUnder14', 1, 'ילד עד גיל 14');
const hasPartner = (p) => oneOf(p, 'partner', ['married', 'partner', 'ex_with_child'], 'בן/בת זוג (או גרוש/ה עם ילד משותף)');
const spent = (p, key, label) => [Array.isArray(p.expenses) ? p.expenses.includes(key) : null, label, 'expenses'];
const byTier = (p, table) => (known(p.tier) ? table[p.tier] : undefined);

// 2026 policy (miluim.idf.il, "מדיניות 2026"): for the 40-day grants and the 60-day special
// payment, צו 8 days between 7.10.23 and 31.12.25 count toward the threshold. So the 2026 days are
// counted after the war days: with 379 war days, every 2026 day is already "day 380 onward".
const war = (p) => (known(p.tzav8Days) ? p.tzav8Days : 0);
function thresholdWithWar(p, n, label) {
  const d = p.days2026;
  if (!known(d)) return [null, label, 'days2026'];
  if (d >= n) return [true, label, 'days2026'];
  if (!known(p.tzav8Days)) return [null, label, 'tzav8Days'];
  return [d > 0 && d + p.tzav8Days >= n, label, 'tzav8Days'];
}
// 2026 days paid "from day N" when counting continues from the war days.
const paidDaysFrom = (p, startDay) => Math.max(0, Math.min(p.days2026, p.days2026 + war(p) - (startDay - 1)));
// The 40-day daily grants: the IDF policy page ("מדיניות 2026") pays them for the days "from day 31" –
// twice, including its binding footnote – while one heading there and Kol Zchut say "from day 41".
// The engine follows the primary source (day 31) and shows the day-41 estimate next to it when they differ.
function dailyGrantAmount(p, rate) {
  const n = paidDaysFrom(p, 31);
  const main = `כ-${ils(n * rate)} (${rate} ₪ × ${n} ימים, הערכה)`;
  const n41 = paidDaysFrom(p, 41);
  return n41 === n ? main : `${main}. לפי "כל זכות" התשלום מהיום ה-41 – כ-${ils(n41 * rate)}`;
}
// Role answers: 'combat' | 'combat_support' | 'hagmar' | 'rear' | 'unknown' (true/false from older versions).
const isCombat = (v) => v === true || v === 'combat';
const combatCond = (p, field, label, supportCounts) => {
  const v = p[field];
  if (!known(v)) return [null, label, field];
  if (isCombat(v)) return [true, label, field];
  if (v === 'combat_support') return [supportCounts ? true : null, label, field];
  return [false, label, field];
};

const KEREN_COMMON_DOCS = [
  'מספר תעודת זהות, שם ומייל כפי שמופיעים באתר המילואים (לטופס – לא לשלוח לנו)',
  'פרטי חשבון בנק מעודכנים באתר המילואים – התשלום נכנס לחשבון הרשום במערכות צה"ל',
  'אין לצרף מסמכים שמכילים תעודת זהות; עד 10 קבצים ו-10MB (pdf, docx, jpeg, png)',
];

const kerenSteps = (link, extra = []) => [
  'לוודא שפרטי חשבון הבנק מעודכנים באזור האישי באתר המילואים',
  ...extra,
  `להיכנס לטופס קרן הסיוע: ${link} ולבחור את נושא הפנייה המתאים`,
  'למלא סכום מבוקש והסבר קצר, לצרף את המסמכים, לחתום ולשלוח',
  'זמן טיפול תקני: עד 21 ימי עסקים. בירורים: ' + C.kerenWhatsapp,
];

export const RIGHTS = [
  // ───────────── ביטוח לאומי ─────────────
  {
    id: 'btl_tagmul',
    title: 'שכר על ימי המילואים (שכיר – המשכורת ממשיכה מהמעסיק; עצמאי / לא עובד / סטודנט – מביטוח לאומי)',
    category: 'income', provider: 'ביטוח לאומי', claim: 'auto_or_apply',
    summary: 'תשלום על כל יום מילואים: שכר ברוטו של 3 החודשים שלפני השירות חלקי 90. ב-2026: מינימום 328.76 ₪ ליום, מקסימום 1,730.33 ₪ ליום.',
    check: (p) => [atLeast(p, 'days2026', 1, 'לפחות יום מילואים אחד')],
    amount: () => 'בין 328.76 ל-1,730.33 ₪ ליום (2026)',
    steps: (p) => {
      const e = p.employment;
      if (e === 'employee') return ['המעסיק ממשיך לשלם משכורת ומקבל החזר מביטוח לאומי – אין צורך בפעולה', 'לוודא בתלוש שהשכר שולם על ימי המילואים'];
      if (e === 'self_employed' || e === 'both') return ['עצמאי מקבל את התגמול ישירות מביטוח לאומי (בדרך כלל אוטומטית לפי האישור מהיחידה)', `אם לא התקבל – להגיש תביעה באזור האישי: ${L.btlPersonal}`, 'בנוסף משולם פיצוי של 25% לעצמאי'];
      return ['לא עובד/סטודנט מקבל תגמול מינימום ישירות מביטוח לאומי', 'מובטל עם דמי אבטלה – אוטומטי; אם לא הגיע תוך שבועיים מהשחרור, להגיש תביעה', `תביעה באזור האישי: ${L.btlPersonal}`];
    },
    documents: () => ['אישור ימי שמ"פ (מגיע אוטומטית מהיחידה לביטוח לאומי)'],
    deadline: 'שכיר – אוטומטי דרך המעסיק; עצמאי/לא עובד – לבדוק שהתשלום התקבל אחרי השחרור',
    sources: [S.btlWhoPays, S.btlAmount],
  },

  // ───────────── תשלומים אוטומטיים מצה"ל (מופת) ─────────────
  {
    id: 'tagmul_nosaf',
    title: 'תגמול נוסף על שירות 2026 (שנתי, פטור ממס)',
    category: 'automatic', provider: 'צה"ל (מופת)', claim: 'auto',
    summary: 'תגמול שנתי למי שעשה 10 ימי שמ"פ ומעלה בשנה; משולם עד 1 במאי בשנה שאחרי (על 2026 – ב-1.5.2027). הסכום לפי הטבלה האחרונה שפורסמה: 10–14.5 ימים 1,452 ₪; 15–19.5 ימים 2,904 ₪; 20–36.5 ימים 4,356 ₪; 37+ ימים 5,808 ₪.',
    check: (p) => [atLeast(p, 'days2026', 10, '10 ימי שמ"פ ומעלה ב-2026')],
    amount: (p) => {
      const d = p.days2026;
      if (!known(d)) return 'עד 5,808 ₪';
      const v = d >= 37 ? 5808 : d >= 20 ? 4356 : d >= 15 ? 2904 : 1452;
      return `כ-${ils(v)}`;
    },
    steps: () => ['תשלום אוטומטי לחשבון הבנק הרשום בצה"ל – לוודא שהוא מעודכן באתר המילואים', `אם הסכום לא תואם – ${C.miluimHotline}`],
    documents: () => [],
    deadline: 'משולם ב-1.5 בשנה שאחרי השירות (ל-2026: ב-1.5.2027)',
    sources: [S.kzExtra],
  },
  {
    id: 'tagmul_meyuhad',
    title: 'תגמול מיוחד על שירות 2026',
    category: 'automatic', provider: 'צה"ל (מופת)', claim: 'auto',
    summary: 'מעל 31 ימי שמ"פ: 133.33 ₪ ליום על הימים 32–60. ב-2026 משולם גם מהיום ה-61 ואילך בכל סוג צו, לפי מדרג: א\'+ 133, א\' 113, ב\' 86, ג\' 60, ד\' 40, ה\' 30 ₪ ליום. ימי צו 8 מ-7.10.23 עד 31.12.25 נספרים למניין 60 הימים. ישולם ב-1.5.2027.',
    check: (p) => [thresholdWithWar(p, 32, 'יותר מ-31 ימי שמ"פ (2026, יחד עם ימי צו 8 מהמלחמה)')],
    amount: (p) => {
      const d = p.days2026;
      if (!known(d)) return 'לפי מספר הימים';
      const rate = byTier(p, { 'A+': 133, A: 113, B: 86, C: 60, D: 40, E: 30 });
      // Day by day, counting on from the war days: 32–60 → 133.33, 61+ → by tier.
      let sum = 0;
      let missingRate = false;
      for (let i = 1; i <= d; i++) {
        const pos = war(p) + i;
        if (pos >= 32 && pos <= 60) sum += 133.33;
        else if (pos > 60) { if (rate) sum += rate; else missingRate = true; }
      }
      if (!sum && !missingRate) return 'לפי מספר הימים';
      return `כ-${ils(sum)}${missingRate ? ' + תוספת לפי מדרג' : ''} (הערכה)`;
    },
    steps: () => ['תשלום אוטומטי ב-1.5.2027 לחשבון הבנק הרשום בצה"ל', `אם לא תואם לימי השירות – ${C.miluimHotline}`],
    documents: () => [],
    deadline: 'ישולם ב-1.5.2027',
    notes: 'יש אי-בהירות במקורות לגבי שיעור הימים 32–60 במדרגים נמוכים מא\'+ – ההערכה מחושבת לפי 133.33 ₪ לימים אלו.',
    sources: [S.policy2026, S.kzSpecial],
  },
  // Payments for 2025 service were due by 1.5.2026 – shown as "should already have arrived".
  {
    id: 'tagmul_nosaf_2025',
    title: 'תגמול נוסף על שירות 2025',
    category: 'automatic', provider: 'צה"ל (מופת)', claim: 'auto',
    summary: 'על 10 ימי שמ"פ ומעלה ב-2025: 10–14.5 ימים 1,452 ₪; 15–19.5 ימים 2,904 ₪; 20–36.5 ימים 4,356 ₪; 37+ ימים 5,808 ₪ (אחרי מס). שולם עד 1.5.2026.',
    check: (p) => [atLeast(p, 'days2025', 10, '10 ימי שמ"פ ומעלה ב-2025')],
    amount: (p) => {
      const d = p.days2025;
      if (!known(d)) return 'עד 5,808 ₪';
      return ils(d >= 37 ? 5808 : d >= 20 ? 4356 : d >= 15 ? 2904 : 1452);
    },
    steps: () => ['לבדוק בחשבון הבנק שהתשלום נכנס (עד 1.5.2026)', `לא נכנס או הסכום לא תואם? ${C.miluimHotline}`],
    documents: () => [],
    deadline: 'שולם עד 1.5.2026',
    sources: [S.kzExtra],
  },
  {
    id: 'tagmul_meyuhad_2025',
    title: 'תגמול מיוחד על שירות 2025',
    category: 'automatic', provider: 'צה"ל (מופת)', claim: 'auto',
    summary: 'על יותר מ-31 ימי שמ"פ ב-2025: 133.33 ₪ ליום על הימים 32–60; בצו 8 גם מעבר ל-60 ימים – לוחם 133.33, הגמ"ר 60, עורף 40 ₪ ליום. שולם עד 1.5.2026.',
    check: (p) => [atLeast(p, 'days2025', 32, 'יותר מ-31 ימי שמ"פ ב-2025')],
    amount: (p) => {
      const d = p.days2025;
      if (!known(d) || d < 32) return 'לפי מספר הימים';
      const base = (Math.min(d, 60) - 31) * 133.33;
      const role = p.combat2025;
      const rate = isCombat(role) || role === 'combat_support' ? 133.33 : role === 'hagmar' ? 60 : role === 'rear' ? 40 : null;
      const beyond = d > 60 && war(p) > 0 ? d - 60 : 0;
      return `כ-${ils(base + (rate ? beyond * rate : 0))}${beyond && !rate ? ' + תוספת על הימים מעל 60 לפי התפקיד' : ''} (הערכה)`;
    },
    steps: () => ['לבדוק בחשבון הבנק שהתשלום נכנס (עד 1.5.2026)', `לא נכנס או הסכום לא תואם? ${C.miluimHotline}`],
    documents: () => [],
    deadline: 'שולם עד 1.5.2026',
    sources: [S.kzSpecial],
  },
  {
    id: 'personal_expenses',
    title: 'מענק הוצאות אישיות (40+ ימים ב-2026)',
    category: 'automatic', provider: 'צה"ל (מופת)', claim: 'auto',
    summary: '40 ימי שירות ומעלה ב-2026 בכל סוג צו – ימי צו 8 מ-7.10.23 עד 31.12.25 נספרים לסף. משולם יומית אחרי צבירת 40 ימים, החל מהיום ה-31, לפי מדרג: א\'+ 46, א\' 39, ב\' 31, ג\' 31, ד\' 18, ה\' 11 ₪. פחות מ-40 ימים – אין זכאות כלל.',
    check: (p) => [thresholdWithWar(p, 40, '40 ימי שירות (2026, יחד עם ימי צו 8 מהמלחמה)')],
    amount: (p) => {
      const rate = byTier(p, { 'A+': 46, A: 39, B: 31, C: 31, D: 18, E: 11 });
      if (!rate || !known(p.days2026)) return '11–46 ₪ ליום מהיום ה-31, לפי מדרג';
      return dailyGrantAmount(p, rate);
    },
    steps: () => ['תשלום אוטומטי לחשבון הבנק הרשום בצה"ל', 'מועדי התשלום לפי מדיניות ייעודית שמפורסמת באתר המילואים'],
    documents: () => [],
    deadline: 'אוטומטי',
    sources: [S.policy2026],
  },
  {
    id: 'family_grant',
    title: 'מענק משפחה מוגדל (40+ ימים, ילד עד 14)',
    category: 'automatic', provider: 'צה"ל (מופת)', claim: 'auto',
    summary: '40 ימי שירות ומעלה ב-2026 בכל סוג צו (ימי צו 8 מ-7.10.23 עד 31.12.25 נספרים לסף) ויש ילד עד גיל 14. משולם יומית לפי מדרג: א\'+ 83, א\' 71, ב\' 60, ג\' 60, ד\' 33, ה\' 21 ₪.',
    check: (p) => [thresholdWithWar(p, 40, '40 ימי שירות (2026, יחד עם ימי צו 8 מהמלחמה)'), hasKids14(p)],
    amount: (p) => {
      const rate = byTier(p, { 'A+': 83, A: 71, B: 60, C: 60, D: 33, E: 21 });
      if (!rate || !known(p.days2026)) return '21–83 ₪ ליום, לפי מדרג';
      return dailyGrantAmount(p, rate);
    },
    steps: () => ['תשלום אוטומטי לחשבון הבנק הרשום בצה"ל', 'לוודא שפרטי הילדים מעודכנים במערכות צה"ל'],
    documents: () => [],
    deadline: 'אוטומטי',
    sources: [S.policy2026],
  },
  {
    id: 'household_grant',
    title: 'מענק כלכלת הבית מוגדל (חד-פעמי 2026)',
    category: 'automatic', provider: 'צה"ל (מופת)', claim: 'auto',
    summary: 'מדרג א\'+, א\' או ב\' ו-45 ימי שמ"פ לפחות ב-2026: א\'+ 1,250 ₪, א\' 1,065 ₪, ב\' 815 ₪. משולם בספטמבר 2026 (מי שהגיע ל-45 ימים אחר כך – בתשלום הבא).',
    check: (p) => [tierIn(p, ['A+', 'A', 'B']), atLeast(p, 'days2026', 45, '45 ימי שמ"פ ב-2026')],
    amount: (p) => ils(byTier(p, { 'A+': 1250, A: 1065, B: 815 }) || 1250),
    steps: () => ['לבדוק בחשבון הבנק שהתשלום מספטמבר 2026 נכנס', `לא נכנס? ${C.miluimHotline}`],
    documents: () => [],
    deadline: 'אוטומטי',
    sources: [S.policy2026],
  },
  {
    id: 'special_needs_parent',
    title: 'מענק להורה לילד עם צרכים מיוחדים (2,000 ₪)',
    category: 'automatic', provider: 'צה"ל (מופת)', claim: 'auto',
    summary: '45 ימי שירות לפחות ב-2026 בכל סוג צו, והורה לתלמיד עם צרכים מיוחדים (חוק חינוך מיוחד) או לילד עם גמלת ילד נכה. חד-פעמי.',
    check: (p) => [atLeast(p, 'days2026', 45, '45 ימי שירות ב-2026'), isTrue(p, 'specialNeedsChild', 'ילד עם צרכים מיוחדים / גמלת ילד נכה')],
    amount: () => '2,000 ₪',
    steps: () => ['ישולם ע"י מופת לחשבון הבנק הרשום בצה"ל', `אם לא התקבל – ${C.miluimHotline}`],
    documents: () => ['ייתכן שיידרש אישור ועדת השמה / גמלת ילד נכה'],
    deadline: 'אוטומטי',
    sources: [S.policy2026],
  },
  {
    id: 'commander_grant',
    title: 'מענק שנתי למפקדים (2026)',
    category: 'automatic', provider: 'צה"ל (מופת)', claim: 'auto',
    summary: 'מפקדים במדרג א\'+ או א\' שעשו 54 ימי שמ"פ ב-2026 בתפקיד פיקודי (סטודנט – 40 ימים): מג"ד 20,000 ₪, סמג"ד/מ"פ 10,000 ₪, סמ"פ/מ"מ 5,000 ₪. מותנה במינוי תקני והכשרה.',
    check: (p) => [
      oneOf(p, 'commanderRole', ['magad', 'samagad_mp', 'samap_mm'], 'תפקיד פיקודי (מ"מ ומעלה)'),
      tierIn(p, ['A+', 'A']),
      atLeast(p, 'days2026', p.isStudent ? 40 : 54, p.isStudent ? '40 ימי שמ"פ בתפקיד (סטודנט)' : '54 ימי שמ"פ בתפקיד'),
    ],
    amount: (p) => ils({ magad: 20000, samagad_mp: 10000, samap_mm: 5000 }[p.commanderRole] || 5000),
    steps: () => ['ישולם ע"י מופת לחשבון הבנק', 'לוודא שהמינוי מוגדר במערכת ושעברת הכשרה מסמיכה'],
    documents: () => [],
    deadline: 'אוטומטי',
    sources: [S.policy2026],
  },
  {
    id: 'fighter_wallet',
    title: 'כרטיס Fighter – ארנק דיגיטלי',
    category: 'automatic', provider: 'צה"ל', claim: 'auto',
    summary: '10 ימי שירות לפחות ב-2026, מדרג א\'+/א\'/ב\'. כסף לארנק דיגיטלי לאגרות למדינה, פנאי ורווחה. א\'+: 45 ₪ ליום (1–30), 120 (31–45), 70 (46+), עד 5,000 ₪. א\': 40/100/60 עד 4,250 ₪. ב\': 30/80/45 עד 3,250 ₪.',
    check: (p) => [atLeast(p, 'days2026', 10, '10 ימי שירות ב-2026'), tierIn(p, ['A+', 'A', 'B'])],
    amount: (p) => {
      const t = byTier(p, { 'A+': [45, 120, 70, 5000], A: [40, 100, 60, 4250], B: [30, 80, 45, 3250] });
      const d = p.days2026;
      if (!t || !known(d)) return 'עד 5,000 ₪ לפי מדרג';
      const v = Math.min(d, 30) * t[0] + Math.max(0, Math.min(d, 45) - 30) * t[1] + Math.max(0, d - 45) * t[2];
      return `הערכה: כ-${ils(Math.min(v, t[3]))}`;
    },
    steps: () => ['הזכאות נטענת לארנק הדיגיטלי (כרטיס Fighter) – פרטים באתר המילואים'],
    documents: () => [],
    deadline: 'אוטומטי',
    sources: [S.policy2026],
  },
  {
    id: 'vacation_voucher',
    title: 'שובר נופש 2026 (45+ ימים)',
    category: 'automatic', provider: 'צה"ל', claim: 'auto',
    summary: '45 ימי שירות לפחות ב-2026 בכל סוג צו. סכום לפי מדרג וילדים עד 14, עם תוספת על הימים 46–60. תקף עד סוף 2028.',
    check: (p) => [atLeast(p, 'days2026', 45, '45 ימי שירות ב-2026')],
    amount: (p) => {
      // [base, per-day 46–60, cap] without kids / with kid under 14
      const T = {
        'A+': [[2630, 58, 3500], [3375, 75, 4500]], A: [[2200, 50, 2950], [2925, 65, 3900]],
        B: [[1700, 40, 2300], [2250, 50, 3000]], C: [[780, 18, 1050], [1020, 22, 1350]],
        D: [[780, 18, 1050], [1020, 22, 1350]], E: [[605, 13, 800], [760, 16, 1000]],
      };
      const row = byTier(p, T);
      if (!row || !known(p.days2026)) return '605–4,500 ₪ לפי מדרג וילדים';
      const [base, perDay, cap] = row[(p.kidsUnder14 || 0) > 0 ? 1 : 0];
      return `הערכה: כ-${ils(Math.min(cap, base + Math.max(0, Math.min(p.days2026, 60) - 45) * perDay))}`;
    },
    steps: () => ['השובר מונפק אוטומטית – מימוש לפי הוראות אתר המילואים, עד 31.12.2028'],
    documents: () => [],
    deadline: 'מימוש עד 31.12.2028',
    sources: [S.policy2026],
  },

  // ───────────── מס ─────────────
  {
    id: 'tax_points',
    title: 'נקודות זיכוי במס הכנסה ללוחמי מילואים',
    category: 'tax', provider: 'רשות המסים', claim: 'apply',
    summary: 'לוחם/ת ששירת 30 ימים לפחות ב-2025 – נקודות זיכוי בשנת המס 2026 (30–39 ימים 0.5 נק\'; כל 5 ימים נוספים +0.25; 110+ ימים 4 נק\'). נקודה = 2,904 ₪ בשנה. שירות 2026 מזכה בשנת המס 2027.',
    // Law: service "כלוחם" per army orders. For תומכי לחימה it depends on the IDF certificate → "possible".
    check: (p) => [atLeast(p, 'days2025', 30, '30 ימי מילואים ב-2025'), combatCond(p, 'combat2025', 'שירות כלוחם לפי אישור צה"ל (תומכי לחימה – לברר מול מוקד 1111)', false)],
    amount: (p) => {
      const d = p.days2025;
      if (!known(d) || d < 30) return 'עד 4 נקודות (11,616 ₪ בשנה)';
      const pts = d >= 110 ? 4 : d >= 50 ? 1 + Math.floor((d - 50) / 5) * 0.25 : d >= 40 ? 0.75 : 0.5;
      return `${pts} נקודות ≈ ${ils(pts * 2904)} בשנת 2026`;
    },
    steps: (p) => p.employment === 'self_employed'
      ? ['להוציא אישור שירות כלוחם ממוקד המילואים (1111 שלוחה 4)', 'לצרף את האישור לדוח השנתי למס הכנסה']
      : ['להוציא אישור שירות כלוחם ממוקד המילואים (1111 שלוחה 4)', 'למלא טופס 101 ולמסור למעסיק עם האישור', 'אם לא נוצל – להגיש בקשה להחזר מס (עד 6 שנים אחורה)'],
    documents: () => ['אישור צה"ל על שירות כלוחם ומספר הימים', 'טופס 101 (לשכירים)'],
    deadline: 'במהלך שנת המס, או בהחזר מס עד 6 שנים אחורה',
    sources: [S.kzTaxPoints],
  },

  // ───────────── עצמאים ─────────────
  {
    id: 'self_employed_tax_track',
    title: 'מענק לעצמאים ובעלי עסקים – המסלול המשותף (רשות המסים + קרן הסיוע)',
    category: 'business', provider: 'רשות המסים + קרן הסיוע', claim: 'apply',
    summary: 'עצמאי/בעל עסק שעסקו ירד במחזור בגלל המילואים. 2026: 21 ימי שמ"פ ברצף, או 30 ימים לא רצופים בתוך חודשיים המסתיימים בחודש זוגי. לכל יום שמ"פ מתווספים 1.5 ימי פיצוי עד תקרה (א\'+ 90, א\' 70, ב\' 50, ג\'–ה\' 30 ימים).',
    check: (p) => [
      oneOf(p, 'employment', ['self_employed', 'both'], 'עצמאי/ת או בעל/ת עסק'),
      [known(p.maxStreak2026) || known(p.days2026) ? (p.maxStreak2026 >= 21 || p.days2026 >= 30) : null, '21 ימים ברצף, או 30 ימים בתוך חודשיים', 'maxStreak2026'],
    ],
    amount: () => 'לפי ירידת המחזור (השוואת תקופות מקבילות)',
    steps: () => [
      `להגיש מקוון באתר רשות המסים: ${L.taxGrant} (נדרשת הזדהות לאזור האישי של רשות המסים)`,
      'בקשה לכל תקופה דו-חודשית; עד 3 חודשים מסוף תקופת הזכאות',
      'אם אינך זכאי במסלול הזה – אפשר לפנות לקרן הסיוע במסלול עצמאים: ' + L.kerenSelfEmployed,
      'בירורים: ' + C.taxAuthority,
    ],
    documents: () => ['דוחות מע"מ / מחזורים לתקופה הנבחנת ולתקופה המקבילה', 'אישור ימי שמ"פ', 'מסמכים נוספים יתבקשו ע"י רשות המסים'],
    deadline: 'כל הבקשות עד 2025 וגם 2026 (עד יולי-אוגוסט) – עד 31.12.2026',
    urgent: true,
    sources: [S.taxGrant, S.takanon2026],
  },

  // ───────────── קרן הסיוע – משפחה ─────────────
  {
    id: 'keren_babysitter',
    title: 'החזר בייביסיטר',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply', kind: 'expense',
    summary: 'משרת/ת עם ילד עד 14 (או ילד עם צרכים מיוחדים עד 21), 10 ימי שמ"פ ברצף. א\'+/א\': עד 100 ₪ ליום, עד 2,000 ₪ בחודש ו-8,000 ₪ בשנה (בקיץ ובחגים עד 3,500 ₪ בחודש). שאר המדרגים: עד 80 ₪ ליום, עד 2,000 ₪ בשנה. רק משעה 16:00 (חוץ מקיץ/חגים), לא קרובי משפחה מדרגה ראשונה, לא גנים/צהרונים.',
    check: (p) => [hasKids14(p), atLeast(p, 'maxStreak2026', 10, '10 ימי שמ"פ ברצף'), spent(p, 'babysitter', 'הוצאה על בייביסיטר בזמן המילואים')],
    amount: (p) => (['A+', 'A'].includes(p.tier) ? 'עד 100 ₪ ליום, עד 8,000 ₪ בשנה' : 'עד 80 ₪ ליום, עד 2,000 ₪ בשנה'),
    steps: () => kerenSteps(L.kerenForm, ['לאסוף אסמכתאות תשלום לכל יום']),
    documents: () => [
      'אסמכתת תשלום: צילום מסך ביט/פייבוקס בסטטוס "הועבר" (לא "ממתין"), או פירוט עו"ש עם משיכת מזומן תואמת (עד חודש מהמועד)',
      'פירוט תאריכים ושעות; ייתכן שיתבקשו התכתבויות עם הבייביסיטר',
      ...KEREN_COMMON_DOCS,
    ],
    deadline: 'עד שנה ממועד ההוצאה',
    sources: [S.takanon2026, S.kerenPage],
  },
  {
    id: 'keren_home_repair',
    title: 'החזר בעל מקצוע לתקלות בבית',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply', kind: 'expense',
    summary: 'משרת/ת עם ילד עד 14, 10 ימי שמ"פ ברצף. החזר שנתי עד 500 ₪ (א\'+/א\') או 250 ₪ (שאר המדרגים) לאינסטלטור, חשמלאי, הנדימן, הדברה, טכנאי, מנעולן או גינון – בבית שבו גרים, וההזמנה והקבלה בזמן המילואים.',
    check: (p) => [hasKids14(p), atLeast(p, 'maxStreak2026', 10, '10 ימי שמ"פ ברצף'), spent(p, 'homeRepair', 'הוצאה על בעל מקצוע בזמן המילואים')],
    amount: (p) => (['A+', 'A'].includes(p.tier) ? 'עד 500 ₪ בשנה' : 'עד 250 ₪ בשנה'),
    steps: () => kerenSteps(L.kerenForm),
    documents: () => ['חשבונית מס / קבלה מעוסק על שם משרת המילואים, בתאריך שבתוך תקופת המילואים', ...KEREN_COMMON_DOCS],
    deadline: 'עד שנה ממועד ההוצאה',
    sources: [S.takanon2026],
  },
  {
    id: 'keren_camps',
    title: 'השתתפות בקייטנות',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply', kind: 'expense',
    summary: 'מדרג א\'+/א\'/ב\', 20 ימי שמ"פ לפחות ב-2026, מתוכם 21 ימים ביולי–אוגוסט או 3 ימים בחופשות החגים. 500 ₪ לילד הראשון ו-250 ₪ לכל ילד נוסף (עד גיל 16). תקרה: א\'+/א\' 2,000 ₪, ב\' 1,300 ₪.',
    check: (p) => [tierIn(p, ['A+', 'A', 'B']), atLeast(p, 'days2026', 20, '20 ימי שמ"פ ב-2026'), atLeast(p, 'kidsUnder18', 1, 'ילד עד גיל 16'), spent(p, 'camps', 'תשלום על קייטנה')],
    amount: (p) => (p.tier === 'B' ? 'עד 1,300 ₪' : 'עד 2,000 ₪'),
    steps: () => kerenSteps(L.kerenForm, ['לוודא שהשירות חפף לתקופת קייטנות: פסח 24.3–8.4, קיץ 1.7–31.8, תשרי 22.9–2.10, חנוכה 6.12–12.12.2026']),
    documents: () => ['קבלה / חשבונית מס על הקייטנה', ...KEREN_COMMON_DOCS],
    deadline: 'עד שנה ממועד ההוצאה',
    sources: [S.policy2026, S.takanon2026],
  },
  {
    id: 'keren_spouse_income',
    title: 'פיצוי על אובדן הכנסה של בן/בת הזוג',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply',
    summary: 'בן/בת זוג שהכנסתם נפגעה בגלל המילואים, יש ילד עד 14, ו-10 ימי שמ"פ ברצף. פיצוי לפי מדרג: א\'+ עד 100%, א\' 90%, ב\' 75%, ג\'–ה\' 50% מהפגיעה המחושבת. עד 10,000 ₪ לחודש ו-40,000 ₪ בשנה (חייב במס).',
    check: (p) => [hasPartner(p), hasKids14(p), atLeast(p, 'maxStreak2026', 10, '10 ימי שמ"פ ברצף'), isTrue(p, 'spouseIncomeHit', 'הכנסת בן/בת הזוג נפגעה')],
    amount: (p) => `עד ${byTier(p, { 'A+': '100%', A: '90%', B: '75%', C: '50%', D: '50%', E: '50%' }) || '100%'} מהפגיעה, עד 10,000 ₪ בחודש`,
    steps: () => kerenSteps(L.kerenForm, ['קודם למצות דמי אבטלה מביטוח לאומי אם יש זכאות']),
    documents: () => [
      'תלושי שכר של בן/בת הזוג מ-3 החודשים שלפני השירות + תלוש החודש שבו נפגעה ההכנסה',
      'בחל"ת/פיטורים: מכתב מהמעסיק + אישור ביטוח לאומי על דמי אבטלה (או אי-זכאות) + דוח תקופות עיסוק',
      'עצמאי/ת: אישור רו"ח על ירידה במחזורים + דוחות כספיים',
      'אם לא נשואים: מסמך המעיד על זוגיות/ילד משותף',
      ...KEREN_COMMON_DOCS,
    ],
    deadline: 'עד שנה ממועד הפגיעה',
    sources: [S.takanon2026, S.kerenPage],
  },
  {
    id: 'keren_birth_leave',
    title: 'מענק הארכת חופשת לידה (10,700 ₪)',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply',
    summary: '45 ימי שמ"פ ב-2026 (כל המדרגים), ובן/בת הזוג לא חזרו לעבודה 21 יום לפחות אחרי תקופת דמי הלידה, ומתוכם 21 יום בזמן שהמשרת היה בשירות. חד-פעמי לכל לידה.',
    check: (p) => [atLeast(p, 'days2026', 45, '45 ימי שמ"פ ב-2026'), isTrue(p, 'birthLeaveExtended', 'הארכת חופשת לידה בזמן המילואים')],
    amount: () => 'עד 10,700 ₪',
    steps: () => kerenSteps(L.kerenForm),
    documents: () => [
      'אישור דמי לידה מביטוח לאומי',
      'אישור מהמעסיק על תאריך היציאה לחופשה ותאריך החזרה בפועל (או אי-חזרה)',
      'דוח "תקופות עיסוק ומעסיקים" מאתר ביטוח לאומי',
      'אם לא נשואים: מסמך המעיד על הורות משותפת',
      ...KEREN_COMMON_DOCS,
    ],
    deadline: 'עד שנה ממועד הלידה',
    sources: [S.policy2026, S.takanon2026, S.kerenPage],
  },
  {
    id: 'keren_moving',
    title: 'השתתפות במעבר דירה (2,500 ₪)',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply', kind: 'expense',
    summary: 'מדרג א\'+/א\'/ב\', 45 ימי שמ"פ ב-2026 במועד המעבר. הובלה, ניקיון, צביעה, אריזה, התקנות, אחסון זמני. ההזמנה והקבלה בזמן המילואים. סיוע קודם במעבר דירה מקוזז.',
    check: (p) => [tierIn(p, ['A+', 'A', 'B']), atLeast(p, 'days2026', 45, '45 ימי שמ"פ ב-2026'), spent(p, 'moved', 'מעבר דירה')],
    amount: () => 'עד 2,500 ₪',
    steps: () => kerenSteps(L.kerenForm),
    documents: () => ['חשבוניות מס / קבלות מעוסק על שם המשרת', 'חוזה שכירות / רכישה על שם המשרת', ...KEREN_COMMON_DOCS],
    deadline: 'עד שנה ממועד המעבר',
    sources: [S.policy2026, S.takanon2026],
  },
  {
    id: 'keren_pets',
    title: 'החזר פנסיון לבעלי חיים',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply', kind: 'expense',
    summary: 'מדרג א\'+/א\', 10 ימי שמ"פ ב-2026, בלי קשר למצב משפחתי. עד 100 ₪ ליום, 2,000 ₪ בחודש, 6,000 ₪ בשנה.',
    check: (p) => [tierIn(p, ['A+', 'A']), atLeast(p, 'days2026', 10, '10 ימי שמ"פ ב-2026'), spent(p, 'pets', 'פנסיון לחיית מחמד')],
    amount: () => 'עד 100 ₪ ליום, עד 6,000 ₪ בשנה',
    steps: () => kerenSteps(L.kerenForm),
    documents: () => ['חשבונית/קבלה מהפנסיון עם פירוט ימי השהות', 'אישור בעלות רשמי (רישום בעירייה) או פוליסת ביטוח וטרינרי על שם המשרת/בן הזוג', ...KEREN_COMMON_DOCS],
    deadline: 'עד שנה ממועד ההוצאה',
    sources: [S.takanon2026, S.kerenPage],
  },
  {
    id: 'keren_equipment',
    title: 'פיצוי על נזק לציוד אישי',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply', kind: 'expense',
    summary: '10 ימי שמ"פ בשנה. טלפון, מחשב נייד, טאבלט, משקפיים, ביגוד והנעלה, תשמישי קדושה שנפגעו בשירות. עד 1,000 ₪ בשנה.',
    check: (p) => [atLeast(p, 'days2026', 10, '10 ימי שמ"פ ב-2026'), spent(p, 'equipment', 'נזק לציוד אישי בשירות')],
    amount: () => 'עד 1,000 ₪ בשנה',
    steps: () => kerenSteps(L.kerenForm, ['להוציא תחקיר חתום ע"י מפקד בדרגת סא"ל (מעל 30 יום מהאירוע – אל"מ)']),
    documents: () => ['תחקיר/מסמך נסיבות חתום ע"י סא"ל ומעלה', 'צילום הציוד שניזוק', 'קבלות על תיקון או רכישה חדשה', ...KEREN_COMMON_DOCS],
    deadline: 'מומלץ תוך 30 יום מהאירוע',
    sources: [S.takanon2026, S.kerenPage],
  },
  {
    id: 'keren_vehicle',
    title: 'החזר מצבר / פנצ\'ר לרכב פרטי',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply', kind: 'expense',
    summary: 'מדרג א\'+/א\'/ב\', 10 ימי שמ"פ ברצף. מצבר ופנצ\'ר בלבד, עד 500 ₪ בשנה.',
    check: (p) => [tierIn(p, ['A+', 'A', 'B']), atLeast(p, 'maxStreak2026', 10, '10 ימי שמ"פ ברצף'), spent(p, 'vehicle', 'מצבר/פנצ\'ר בזמן השירות')],
    amount: () => 'עד 500 ₪ בשנה',
    steps: () => kerenSteps(L.kerenForm),
    documents: () => ['חשבונית/קבלה על התיקון או המצבר', 'תחקיר חתום ע"י סא"ל על נסיבות הנזק', ...KEREN_COMMON_DOCS],
    deadline: 'עד שנה ממועד ההוצאה',
    sources: [S.takanon2026, S.kerenPage],
  },
  {
    id: 'keren_road6',
    title: 'החזר כביש 6',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply', kind: 'expense',
    summary: 'נסיעות בכביש 6 / 6 חוצה צפון לצורך המילואים, בימי שמ"פ. עד 300 ₪ בחודש. הרכב על שם המשרת, בן/בת הזוג או ההורים (רכב חברה – עם אישור ניכוי מהשכר).',
    check: (p) => [atLeast(p, 'days2026', 1, 'ימי שמ"פ'), spent(p, 'road6', 'נסיעות בכביש 6 למילואים')],
    amount: () => 'עד 300 ₪ בחודש',
    steps: () => kerenSteps(L.kerenForm),
    documents: () => ['חשבוניות רשמיות מדרך ארץ / כביש 6 חוצה צפון', 'רכב חברה: אישור הצמדה / תלוש עם ניכוי', ...KEREN_COMMON_DOCS],
    deadline: 'עד שנה ממועד הנסיעה',
    sources: [S.takanon2026],
  },
  {
    id: 'keren_flights',
    title: 'פיצוי על טיסה / חופשה שבוטלה',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply', kind: 'expense',
    summary: 'קריאה למילואים בהתראה קצרה (פחות משבועיים לפני הטיסה) שלא הייתה ידועה בזמן ההזמנה. עד 5,000 ₪ לכל המלחמה.',
    check: (p) => [spent(p, 'flights', 'טיסה/חופשה שבוטלה בגלל קריאה פתאומית')],
    amount: () => 'עד 5,000 ₪',
    steps: () => kerenSteps(L.kerenForm, ['לבקש מהמפקד (סא"ל ומעלה) אישור חתום על נסיבות הקריאה']),
    documents: () => ['אישור מחברת התעופה/המלון/הביטוח שלא התקבל החזר (או רק חלקי)', 'אישור חתום ע"י סא"ל ומעלה על נסיבות הקריאה', 'כרטיס הטיסה המקורי', 'הוכחות תשלום', ...KEREN_COMMON_DOCS],
    deadline: 'עד שנה ממועד האירוע',
    sources: [S.takanon2026, S.kerenPage],
  },
  {
    id: 'keren_abroad',
    title: 'משרתים שמרכז חייהם בחו"ל',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply',
    summary: 'מדרג א\'+/א\' ביחידה האורגנית, 14 ימי שמ"פ ברצף – פיצוי על אובדן הכנסה עד תקרת סעיף 270 לחוק הביטוח הלאומי. בנוסף, עם 30 ימי שמ"פ: החזר טיסות עד 10,000 ₪ (א\'+/א\') או 5,000 ₪ (שאר המדרגים).',
    check: (p) => [isTrue(p, 'livesAbroad', 'מרכז חיים בחו"ל'), tierIn(p, ['A+', 'A']), atLeast(p, 'maxStreak2026', 14, '14 ימי שמ"פ ברצף')],
    amount: () => 'פיצוי שכר + עד 10,000 ₪ טיסות',
    steps: () => kerenSteps(L.kerenForm),
    documents: () => ['3 תלושי שכר אחרונים רצופים מלפני השירות (עברית/אנגלית)', 'אישורים על מרכז חיים בחו"ל, גובה הנזק ופעולות למזעורו', ...KEREN_COMMON_DOCS],
    deadline: 'עד שנה ממועד האירוע',
    sources: [S.takanon2026, S.kerenPage],
  },
  {
    id: 'keren_mental_2026',
    title: 'החזר טיפולים נפשיים 2026 (80%)',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply',
    summary: 'מדרג א\'+/א\'/ב\', 50 ימי שמ"פ ומעלה ב-2026. 80% מעלות הטיפול עד 240 ₪ למפגש – פסיכולוג, פסיכיאטר, עו"ס, מרפא בעיסוק, קלינאי תקשורת, טיפול קבוצתי. גם לבן/בת הזוג ולילדים עד 18. תקרה לפי מדרג וילדים (א\'+: 3,600–6,000 ₪). מימוש עד סוף 2027.',
    check: (p) => [tierIn(p, ['A+', 'A', 'B']), atLeast(p, 'days2026', 50, '50 ימי שמ"פ ב-2026')],
    amount: (p) => {
      const T = { 'A+': [3600, 5280, 6000], A: [3120, 4320, 5040], B: [2400, 3360, 4080] };
      const row = byTier(p, T);
      if (!row) return 'עד 6,000 ₪';
      const k = p.kidsUnder18 || 0;
      return `עד ${ils(row[k >= 4 ? 2 : k >= 1 ? 1 : 0])}`;
    },
    steps: () => kerenSteps(L.kerenTherapy, ['לשים לב: המימוש נפתח לפי מדיניות ייעודית – לבדוק באתר המילואים שההגשה פתוחה']),
    documents: () => ['קבלות/חשבוניות עם מספר הטיפולים ועלותם, על שם המשרת/בן המשפחה', 'צילום תעודת הסמכה או מספר רישיון של המטפל (חובה)', ...KEREN_COMMON_DOCS],
    deadline: 'מימוש עד סוף 2027',
    sources: [S.policy2026, S.kerenPage],
  },
  {
    id: 'keren_lone',
    title: 'משרתים בודדים – כלכלת בית והוצאות חריגות',
    category: 'keren', provider: 'קרן הסיוע', claim: 'apply',
    summary: 'משרת/ת בודד/ה במדרג א\'+/א\': החזר חד-פעמי עד 1,000 ₪ על הוצאות ניהול משק בית בזמן השירות (לא חשבונות שוטפים ומצרכים), ועוד עד 1,000 ₪ להוצאות חריגות באישור ועדת חריגים.',
    check: (p) => [isTrue(p, 'loneSoldier', 'משרת/ת בודד/ה'), tierIn(p, ['A+', 'A'])],
    amount: () => 'עד 1,000 ₪ + עד 1,000 ₪ חריגות',
    steps: () => kerenSteps(L.kerenForm),
    documents: () => ['קבלות על ההוצאות', ...KEREN_COMMON_DOCS],
    deadline: 'עד שנה ממועד ההוצאה',
    sources: [S.takanon2026],
  },

  // ───────────── סטודנטים ─────────────
  {
    id: 'student_tuition',
    title: 'השתתפות בשכר לימוד תשפ"ו',
    category: 'student', provider: 'קרן הסיוע', claim: 'apply',
    summary: 'סטודנט/ית ששירת 50 ימי שמ"פ לפחות בין 23.10.25 ל-30.9.26 (כל סוג צו). שיעור משכר הלימוד לפי מדרג: א\'+ 100%, א\' 85%, ב\' 65%, ג\'–ד\' 30%, ה\' 22%. לא בכפל עם מלגות ממשלתיות ("מדים ללימודים" קודם) – משולם ההפרש.',
    check: (p) => [isTrue(p, 'isStudent', 'סטודנט/ית בתשפ"ו'), atLeast(p, 'studentDays', 50, '50 ימי שמ"פ בין 23.10.25 ל-30.9.26')],
    amount: (p) => {
      const pct = byTier(p, { 'A+': 1, A: 0.85, B: 0.65, C: 0.3, D: 0.3, E: 0.22 });
      return pct ? `${Math.round(pct * 100)}% משכר הלימוד (כ-${ils(pct * 12017)} לפי שכר לימוד אחיד)` : '22%–100% משכר הלימוד';
    },
    steps: () => kerenSteps(L.kerenStudents, ['לממש קודם מלגת "מדים ללימודים" אם יש זכאות']),
    documents: () => ['אישור לימודים רשמי לתשפ"ו', 'גיליון תשלומים / מצב חשבון שמראה את שכר הלימוד והתשלום בפועל', ...KEREN_COMMON_DOCS],
    deadline: 'הגשה 1.8.2026–30.6.2027 (מה"ט: 1.11.2026–30.6.2027)',
    sources: [S.policy2026, S.takanon2026, S.kerenPage],
  },
  {
    id: 'student_tutoring',
    title: 'החזר שיעורים פרטיים לסטודנטים',
    category: 'student', provider: 'קרן הסיוע', claim: 'apply', kind: 'expense',
    summary: '21 ימי שמ"פ לפחות בשנת הלימודים תשפ"ו. החזר על שיעורי עזר הקשורים לתואר: א\'+/א\' עד 3,000 ₪, ב\' עד 2,500 ₪, ג\'–ה\' עד 2,000 ₪ בשנה.',
    check: (p) => [isTrue(p, 'isStudent', 'סטודנט/ית'), atLeast(p, 'studentDays', 21, '21 ימי שמ"פ בשנת הלימודים'), spent(p, 'tutoring', 'שיעורים פרטיים')],
    amount: (p) => ils(byTier(p, { 'A+': 3000, A: 3000, B: 2500, C: 2000, D: 2000, E: 2000 }) || 3000),
    steps: () => kerenSteps(L.kerenStudents),
    documents: () => ['אישור לימודים רשמי לתשפ"ו', 'קבלות/חשבוניות מהמורה/מכון (לא בכתב יד)', 'רשימת קורסים שמראה את הקשר לשיעורים', ...KEREN_COMMON_DOCS],
    deadline: 'עד שנה ממועד ההוצאה',
    sources: [S.takanon2026, S.kerenPage],
  },

  // ───────────── זכאויות מתקופת המלחמה (7.10.23–31.12.25) – הגשה עד 31.12.26 ─────────────
  {
    id: 'legacy_unemployed',
    title: 'מענק 4,500 ₪ למשרת/ת שאינו עובד (תקופת המלחמה)',
    category: 'legacy', provider: 'קרן הסיוע', claim: 'apply',
    summary: '45 ימי שמ"פ ברצף שהסתיימו עד 31.12.25, וביום השחרור ו-30 הימים שאחריו: לא עבד כשכיר או כעצמאי ולא קיבל דמי אבטלה. לא חל על שירות 2026.',
    check: (p) => [atLeast(p, 'tzav8MaxStreak', 45, '45 ימי צו 8 ברצף עד 31.12.25'), oneOf(p, 'employment', ['unemployed', 'student_only'], 'לא עבד/ה אחרי השחרור')],
    amount: () => '4,500 ₪ (פטור מ-25% מס)',
    steps: () => kerenSteps(L.kerenForm),
    documents: () => ['"ריכוז מידע – ביטוח וגבייה" מאתר ביטוח לאומי', 'אישור "זכאות שנתי" (קצבאות) מביטוח לאומי', 'דוח "תקופות עיסוק ומעסיקים" מביטוח לאומי', ...KEREN_COMMON_DOCS],
    deadline: '31.12.2026 – אחרי זה לא ניתן להגיש',
    urgent: true,
    sources: [S.takanon2026, S.kerenPage],
  },
  {
    id: 'legacy_unemployed_spouse',
    title: 'מענק 4,500 ₪ לבן/בת זוג שאינו עובד (תקופת המלחמה)',
    category: 'legacy', provider: 'קרן הסיוע', claim: 'apply',
    summary: 'המשרת עשה 45 ימי שמ"פ ברצף עד 31.12.25, יש ילד משותף עד 14, ובמשך 21 יום מתקופת השירות בן/בת הזוג לא עבד ולא קיבל דמי אבטלה.',
    check: (p) => [atLeast(p, 'tzav8MaxStreak', 45, '45 ימי צו 8 ברצף עד 31.12.25'), hasKids14(p), oneOf(p, 'spouseWork', ['not_working'], 'בן/בת הזוג לא עבד/ה')],
    amount: () => '4,500 ₪',
    steps: () => kerenSteps(L.kerenForm),
    documents: () => ['של בן/בת הזוג: "ריכוז מידע – ביטוח וגבייה", "זכאות שנתי" ודוח "תקופות עיסוק" מביטוח לאומי', 'אם לא נשואים: מסמך המעיד על הקשר/ילד משותף', ...KEREN_COMMON_DOCS],
    deadline: '31.12.2026',
    urgent: true,
    sources: [S.takanon2026, S.kerenPage],
  },
  {
    id: 'legacy_spouse_self_employed',
    title: 'מענק לבן/בת זוג עצמאי/ת של לוחם (4,800 / 6,500 ₪)',
    category: 'legacy', provider: 'קרן הסיוע', claim: 'apply',
    summary: 'המשרת במערך הלוחם עשה 120 ימי צו 8 (4,800 ₪) או 240 ימים (6,500 ₪) בין 7.10.23 ל-31.12.25, ובן/בת הזוג העצמאי/ת קיבל/ה פיצוי מהקרן על ירידת מחזורים.',
    check: (p) => [combatCond(p, 'combatLegacy', 'מערך לוחם', true), atLeast(p, 'tzav8Days', 120, '120 ימי צו 8'), oneOf(p, 'spouseWork', ['self_employed'], 'בן/בת זוג עצמאי/ת')],
    amount: (p) => (p.tzav8Days >= 240 ? '6,500 ₪' : '4,800 ₪'),
    steps: () => kerenSteps(L.kerenForm),
    documents: () => ['אישור ניכוי מס במקור (המענק חייב במס)', ...KEREN_COMMON_DOCS],
    deadline: '31.12.2026',
    urgent: true,
    sources: [S.takanon2026, S.kerenPage],
  },
  {
    id: 'legacy_emotional',
    title: 'החזר סיוע רגשי וזוגי (תקופת המלחמה)',
    category: 'legacy', provider: 'קרן הסיוע', claim: 'apply',
    summary: '30 ימי צו 8 בין 7.10.23 ל-31.12.25. החזר על טיפולים רגשיים (פסיכולוגיה, CBT, אומנות, עיסוי, יוגה טיפולית, אימון ועוד) וזוגיים (ייעוץ זוגי, סדנאות, ריטריט). עם 60 ימים (30 מהם ב-2025) – "סיוע משולב" עד 2,500 ₪ ללוחם / 1,000 ₪ לאחרים. לוחמים עם 120 ימים – טיפול נפשי עד 5,280 ₪ (עם ילדים עד 18) או 3,600 ₪.',
    check: (p) => [atLeast(p, 'tzav8Days', 30, '30 ימי צו 8 בין 7.10.23 ל-31.12.25')],
    amount: (p) => {
      if (isCombat(p.combatLegacy) && p.tzav8Days >= 120) return `טיפול נפשי עד ${(p.kidsUnder18 || 0) > 0 ? '5,280' : '3,600'} ₪ + סיוע רגשי/זוגי`;
      if (p.tzav8Days >= 60 && !known(p.combatLegacy)) return 'סיוע משולב עד 2,500 ₪ ללוחם / 1,000 ₪ לאחרים (אם 30 ימים מתוכם ב-2025)';
      if (p.tzav8Days >= 60) return `סיוע משולב עד ${isCombat(p.combatLegacy) ? '2,500' : '1,000'} ₪ (אם 30 ימים מתוכם ב-2025)`;
      return 'לפי קבלות, בתקרות התקנון';
    },
    steps: () => kerenSteps(L.kerenTherapy),
    documents: () => ['קבלות רשמיות על שם המשרת או בן/בת הזוג', 'לטיפול נפשי: צילום תעודה/רישיון המטפל', ...KEREN_COMMON_DOCS],
    deadline: '31.12.2026',
    urgent: true,
    sources: [S.takanon2026, S.kerenPage],
  },

  // ───────────── זכויות כלליות ─────────────
  {
    id: 'job_protection',
    title: 'הגנה מפני פיטורים ופגיעה בתנאי העבודה',
    category: 'rights', provider: 'חוק שירות המילואים', claim: 'info',
    summary: 'אסור לפטר בזמן המילואים, וגם 30 יום אחרי שירות של יותר מיומיים – אלא בהיתר ועדת התעסוקה. מי ששירת 60+ ימים בשנה (מהם 7 רצופים) – מוגן 60 יום. 60 יום אחרי השירות אסור לפגוע בתנאים או להוציא לחל"ת בלי הסכמה.',
    check: (p) => [oneOf(p, 'employment', ['employee', 'both'], 'שכיר/ה')],
    amount: () => 'פיצוי עד פי 5 מהשכר החודשי אם הזכות הופרה',
    steps: () => ['אם יש פגיעה – לפנות קודם למעסיק בכתב', 'אפשר לתבוע בוועדת התעסוקה במשרד הביטחון (יש סיוע משפטי חינם)', 'או להתלונן ביחידת האכיפה של משרד העבודה'],
    documents: () => ['אישור ימי שמ"פ', 'מכתב פיטורים / שינוי תנאים'],
    deadline: 'ערעור על החלטת הוועדה – 20 יום',
    sources: [S.kzDismissal],
  },
  {
    id: 'arnona',
    title: 'הנחה בארנונה למשרת מילואים פעיל',
    category: 'rights', provider: 'הרשות המקומית', claim: 'apply',
    summary: 'מחזיקי תעודת "משרת מילואים פעיל" – עד 5% הנחה בארנונה; מפקדים – עד 25%. לא תמיד אוטומטי; שוכרים צריכים להיות רשומים כמחזיקים בנכס. גובה ההנחה לפי החלטת הרשות.',
    check: (p) => [atLeast(p, 'days2026', 1, 'משרת מילואים פעיל')],
    amount: () => 'עד 5% (מפקדים עד 25%)',
    steps: () => ['להוציא תעודת משרת מילואים פעיל מאתר המילואים', 'לפנות למחלקת הארנונה ברשות המקומית ולבקש את ההנחה'],
    documents: () => ['תעודת משרת מילואים פעיל', 'חוזה שכירות (לשוכרים)'],
    deadline: 'לפי הרשות',
    notes: 'מקור לא רשמי (כתבה); לאמת מול הרשות המקומית.',
    sources: [S.arnonaIce],
  },
];

// Where each "apply" right is submitted: the form, the topic to pick in its dropdown
// (exact text of the IDF form), and the section of the Keren regulations to cite.
const FORMS = {
  keren_babysitter: [L.kerenForm, 'טיפול בילדים (בייביסיטר)', '3.3.2'],
  keren_home_repair: [L.kerenForm, 'פיצוי עבור שירותי בעל מקצוע בעקבות תקלות בבית', '3.3.1'],
  keren_camps: [L.kerenForm, 'השתתפות במימון קייטנות', '3.3.4'],
  keren_spouse_income: [L.kerenForm, 'אובדן הכנסה של בן/בת זוג', '3.3.5'],
  keren_birth_leave: [L.kerenForm, 'מענק לבת זוג שלא חזרה מחל"ד', '3.11.4'],
  keren_moving: [L.kerenForm, 'השתתפות בעלויות מעבר דירה', '3.8'],
  keren_pets: [L.kerenForm, 'פיצוי בגין שהות חיית מחמד בפנסיון לבעלי חיים', '3.7.3'],
  keren_equipment: [L.kerenForm, 'החזר בגין אובדן/נזק לציוד אישי או רכבים', '3.7.1'],
  keren_vehicle: [L.kerenForm, 'החזר בגין אובדן/נזק לציוד אישי או רכבים', '3.7.2'],
  keren_road6: [L.kerenForm, 'השתתפות בהוצאות נסיעה - כביש 6', '3.9'],
  keren_flights: [L.kerenForm, 'פיצוי בגין טיסות / ביטול חופשות', '3.5'],
  keren_abroad: [L.kerenForm, 'משרתים שמרכז חייהם בחו"ל-Living abroad', '3.4'],
  keren_lone: [L.kerenForm, 'סיוע / פיצוי אחר', '3.12'],
  keren_mental_2026: [L.kerenTherapy, 'השתתפות מוגדלת במימון טיפולים נפשיים לשנת 2026', 'מדיניות 2026'],
  student_tuition: [L.kerenStudents, 'השתתפות בשכר לימוד', '3.6.1'],
  student_tutoring: [L.kerenStudents, 'סיוע בשיעורים פרטיים', '3.6.2'],
  legacy_unemployed: [L.kerenForm, 'מענק חד"פ למשרתי המילואים שאינם עובדים', '3.11.1'],
  legacy_unemployed_spouse: [L.kerenForm, 'מענק חד"פ לבן/בת זוג שאינו עובד', '3.11.2'],
  legacy_spouse_self_employed: [L.kerenForm, 'מענק חדפ לבן/בת זוג עצמאי של משרתי מילואים', '3.11.5'],
  legacy_emotional: [L.kerenTherapy, 'סיוע רגשי / זוגי', '3.10'],
  self_employed_tax_track: [L.taxGrant, 'בקשה למענק לעוסקים משרתי מילואים', 'הוראת ביצוע – מתווה שני'],
};
for (const r of RIGHTS) {
  const f = FORMS[r.id];
  if (f) r.form = { url: f[0], topic: f[1], section: f[2] };
}

export const CATEGORY_LABEL = {
  urgent: '⏰ דחוף – הגשה עד 31.12.2026',
  automatic: '💰 תשלומים אוטומטיים מצה"ל (רק לוודא חשבון בנק)',
  income: '💼 תגמול על ימי המילואים',
  tax: '🧾 הטבות מס',
  business: '🏪 עצמאים ובעלי עסקים',
  keren: '🤝 קרן הסיוע – צריך להגיש בקשה',
  student: '🎓 סטודנטים',
  legacy: '📜 זכאויות מתקופת המלחמה (2023–2025)',
  rights: '⚖️ זכויות נוספות',
};

export { CHECKED };
