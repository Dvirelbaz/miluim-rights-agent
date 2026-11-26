// Copied from the classic agent (public/kb/forms.js) on 26.11.2026. From now on the RAG agent owns this
// copy: edit it here, in rag/. The classic agent keeps its own file and is not affected.

// Field-by-field map of the official Keren (קרן הסיוע) web forms, read from the live forms
// on 2026-11-14 by selecting each topic (nothing was submitted). Used to build a complete
// "form preview" for the client: every field in order, with the value to enter or how to fill it.
//
// Field kinds:
//   you     – personal detail the client types into the official form (never stored by us)
//   fixed   – a value we know (the topic, who is submitting)
//   profile – a value derived from the client's answers
//   amount  – amount to request
//   text    – free text; we draft it
//   file    – an upload slot; we list the documents that go in it
//   check   – a declaration checkbox (tick only if true)
//   sign    – signature pad

import { LINKS as L } from './sources.js';

const yesNo = (v) => (v === true ? 'כן' : v === false ? 'לא' : 'לבחור כן/לא לפי המצב');

const IDENTITY = [
  { label: 'תעודת זהות', kind: 'you', required: true, hint: 'מספר ת"ז של משרת/ת המילואים' },
  { label: 'שם פרטי', kind: 'you', required: true },
  { label: 'שם משפחה', kind: 'you', required: true },
  { label: 'כתובת EMAIL כמו שמופיעה באתר המילואים', kind: 'you', required: true, hint: 'חייב להיות זהה למייל הרשום באזור האישי באתר המילואים' },
  { label: 'האם הוכרת במהלך שירותך הסדיר כחייל בודד?', kind: 'profile', required: true, value: (p) => yesNo(p.loneSoldier) },
  { label: 'האם נפצעת במהלך מלחמת "חרבות ברזל"?', kind: 'you', required: true, hint: 'כן / לא' },
  { label: 'קרבה למשרת/ת המילואים', kind: 'fixed', required: true, value: () => 'אני משרת/ת המילואים', hint: 'אפשרויות נוספות: בן/בת זוג, בן/בת משפחה, קצין משא"ן/מפקד, בעל תפקיד (עו"ד/רו"ח), צוות מיצוי זכויות' },
  { label: 'מספר טלפון לחזרה', kind: 'you', required: true },
  { label: 'כתובת EMAIL ליצירת קשר (אם שונה מהמייל באתר המילואים)', kind: 'you', required: false },
];

const TAIL = [
  { label: 'סכום מבוקש', kind: 'amount', required: true },
  { label: 'טקסט חופשי', kind: 'text', required: false, hint: 'אסור לפרט דרגה, יחידה, תפקיד, מקצוע צבאי או מיקום' },
  { label: 'העלאת קבצים', kind: 'file', required: true, hint: 'עד 10 קבצים, 10MB בסך הכל; pdf/docx/jpeg/png/tif/bmp; בלי מסמכים עם ת"ז ובלי קבצים מוגני סיסמה' },
  { label: 'הנני מצהיר/ה כי כלל הנתונים שנמסרו במסגרת טופס זה נכונים', kind: 'check', required: true },
  { label: 'ויתור על סודיות רפואית עבור המסמכים שצורפו, לצורך בדיקת הבקשה בלבד', kind: 'check', required: true },
  { label: 'ידוע לי שפרטי חשבון הבנק מעודכנים באתר המילואים – התשלום ייכנס לחשבון הרשום בצה"ל', kind: 'check', required: true },
];
const SIGN = { label: 'חתימת המגיש/ה', kind: 'sign', required: true, hint: 'חותמים באצבע/עכבר על המסך' };

// Extra fields per topic of the general form (go.idf.il/AidFund).
const GENERAL_TOPICS = {
  babysitter: {
    topic: 'טיפול בילדים (בייביסיטר)',
    extra: [
      { label: 'טבלת חודשים: שנה + חודש + סכום ששולם', kind: 'profile', required: true, value: () => 'שורה לכל חודש: שנה, חודש וסכום ששילמת באותו חודש' },
      { label: 'פרטי נותן/ת השירות: שם מלא', kind: 'you', required: true },
      { label: 'פרטי נותן/ת השירות: מספר טלפון', kind: 'you', required: true, hint: 'הקרן עשויה להתקשר לאמת' },
      { label: 'פרטי נותן/ת השירות: כתובת מגורים', kind: 'you', required: true },
      { label: 'הצהרה שפרטי נותן/ת השירות נכונים ומסירתם בהסכמה', kind: 'check', required: true },
    ],
    declarations: [
      'ידוע לי שהאסמכתאות ייבדקו, וייתכן קשר טלפוני עם הבייביסיטר (או הוריו/ה אם קטין/ה)',
      'ידוע לי שייתכן שאדרש להציג התכתבויות עם הבייביסיטר על קביעת המועדים',
      'כל מופעי הבייביסיטר היו בשעות אחר הצהריים והערב (מ-16:00), חוץ מקיץ/חגים/השבתות',
    ],
  },
  homeRepair: { topic: 'פיצוי עבור שירותי בעל מקצוע בעקבות תקלות בבית', extra: [{ label: 'תאריך מתן השירות', kind: 'you', required: true, hint: 'חייב להיות בתוך תקופת המילואים' }] },
  camps: { topic: 'השתתפות במימון קייטנות', extra: [] },
  spouseIncome: { topic: 'אובדן הכנסה של בן/בת זוג', extra: [] },
  birthLeave: { topic: 'מענק לבת זוג שלא חזרה מחל"ד', extra: [] },
  moving: {
    topic: 'השתתפות בעלויות מעבר דירה',
    extra: [
      { label: 'כתובת למעבר הדירה', kind: 'you', required: true },
      { label: 'תאריך מעבר הדירה', kind: 'you', required: true },
      { label: 'העלאת קבצים – מעבר דירה', kind: 'file', required: true, hint: 'חוזה שכירות/רכישה וקבלות' },
    ],
  },
  pets: { topic: 'פיצוי בגין שהות חיית מחמד בפנסיון לבעלי חיים', extra: [] },
  equipment: {
    topic: 'החזר בגין אובדן/נזק לציוד אישי או רכבים',
    extra: [
      { label: 'העלאת תחקיר על הנזק שנגרם', kind: 'file', required: true, hint: 'חתום ע"י סא"ל ומעלה (מעל 30 יום – אל"מ)' },
      { label: 'קבלת קנייה על שם משרת המילואים', kind: 'file', required: true },
    ],
  },
  road6: {
    topic: 'השתתפות בהוצאות נסיעה - כביש 6',
    extra: [
      { label: 'מספר רכב', kind: 'you', required: true },
      { label: 'מספר נסיעות במצטבר', kind: 'you', required: true },
      { label: 'תאריך ממנו מבוקש ההחזר', kind: 'you', required: true },
      { label: 'תאריך עד אליו מבוקש ההחזר', kind: 'you', required: true },
      { label: 'הרכב והקבלות בבעלותי, בבעלות הוריי או בן/בת הזוג (רכב חברה – עם אישור ניכוי)', kind: 'check', required: true },
    ],
  },
  flights: { topic: 'פיצוי בגין טיסות / ביטול חופשות', extra: [{ label: 'הצהרה שאינני זכאי/ת לפיצוי מחברת התעופה ו/או ביטוח הנסיעות', kind: 'check', required: true }] },
  abroad: { topic: 'משרתים שמרכז חייהם בחו"ל-Living abroad', extra: [{ label: 'הצהרה שאינני זכאי/ת לפיצוי מחברת התעופה ו/או ביטוח הנסיעות', kind: 'check', required: true }] },
  other: { topic: 'סיוע / פיצוי אחר', extra: [] },
  unemployed: { topic: 'מענק חד"פ למשרתי המילואים שאינם עובדים', extra: [{ label: 'הצהרה שעברו 30 ימים מסיום שירות המילואים', kind: 'check', required: true }] },
  unemployedSpouse: { topic: 'מענק חד"פ לבן/בת זוג שאינו עובד', extra: [{ label: 'סימון אם קיבלת בעבר את מענק 4,500 ₪ לבן/בת זוג שאינו עובד', kind: 'check', required: false }] },
  spouseSelfEmployed: {
    topic: 'מענק חדפ לבן/בת זוג עצמאי של משרתי מילואים',
    extra: [
      { label: 'שם מלא של בן/בת הזוג', kind: 'you', required: true },
      { label: 'מספר טלפון של בן/בת הזוג', kind: 'you', required: true },
    ],
  },
  appeal: { topic: 'פניה לועדת ערר', extra: [{ label: 'מספר הפנייה שעליה מוגש הערעור (8 ספרות)', kind: 'you', required: true }] },
};

const THERAPY_BASE = [
  { label: 'קרבה למשרת/ת המילואים', kind: 'fixed', required: true, value: () => 'אני משרת/ת המילואים' },
  { label: 'תעודת זהות', kind: 'you', required: true },
  { label: 'שם מלא', kind: 'you', required: true },
  { label: 'מספר טלפון', kind: 'you', required: true },
  { label: 'כתובת EMAIL כפי שמופיעה באתר המילואים', kind: 'you', required: true },
  { label: 'שם המטפל או המכון', kind: 'you', required: true },
  { label: 'ישוב המטפל או המכון', kind: 'you', required: true },
  { label: 'כתובת המטפל או המכון', kind: 'you', required: true },
  { label: 'טלפון המטפל או המכון', kind: 'you', required: true },
];
const THERAPY_TAIL = [
  { label: 'סכום כולל מבוקש', kind: 'amount', required: true },
  { label: 'טקסט חופשי', kind: 'text', required: false },
  { label: 'העלאת קבצים (קבלות)', kind: 'file', required: true },
  { label: 'הנני מצהיר/ה כי כלל הנתונים בטופס נכונים', kind: 'check', required: true },
  { label: 'ידוע לי כי הקבלות שצורפו ייבדקו', kind: 'check', required: true },
  { label: 'הטיפול התקיים החל מ-7.10.2023 ואילך', kind: 'check', required: true },
  { label: 'התשלום, אם יאושר, יועבר לחשבון הבנק של המשרת הרשום בצה"ל', kind: 'check', required: true },
  { label: 'הקבלה אינה עבור רכישת מוצרים אלקטרוניים', kind: 'check', required: true },
];
const THERAPY_PRO = [
  { label: 'העלאת תעודת הסמכה/רישיון של המטפל', kind: 'file', required: true },
  { label: 'מספר הטיפולים שבוצעו', kind: 'you', required: true },
  { label: 'סכום כולל ששולם עבור כלל הטיפולים', kind: 'you', required: true },
];

const STUDENT_BASE = [
  { label: 'קרבה למשרת/ת המילואים', kind: 'fixed', required: true, value: () => 'אני משרת/ת המילואים' },
  { label: 'תעודת זהות', kind: 'you', required: true },
  { label: 'שם מלא', kind: 'you', required: true },
  { label: 'טלפון נייד', kind: 'you', required: true },
  { label: 'כתובת EMAIL כפי שמופיעה באתר המילואים', kind: 'you', required: true },
];
const STUDENT_TAIL = [
  { label: 'סכום כולל מבוקש', kind: 'amount', required: true },
  { label: 'טקסט חופשי', kind: 'text', required: false },
  { label: 'העלאת קבצים נוספים', kind: 'file', required: false },
  { label: 'הנני מצהיר/ה שכל הפרטים נכונים', kind: 'check', required: true },
  { label: 'התשלום, אם יאושר, יועבר לחשבון הבנק הרשום בצה"ל', kind: 'check', required: true },
  { label: 'ידוע לי שאם יתברר שקיבלתי מלגה במקביל – ייתכן קיזוז/השבה', kind: 'check', required: true },
];

// Which form + topic each right uses.
export const RIGHT_FORMS = {
  keren_babysitter: { form: 'general', topic: 'babysitter' },
  keren_home_repair: { form: 'general', topic: 'homeRepair' },
  keren_camps: { form: 'general', topic: 'camps' },
  keren_spouse_income: { form: 'general', topic: 'spouseIncome' },
  keren_birth_leave: { form: 'general', topic: 'birthLeave' },
  keren_moving: { form: 'general', topic: 'moving' },
  keren_pets: { form: 'general', topic: 'pets' },
  keren_equipment: { form: 'general', topic: 'equipment' },
  keren_vehicle: { form: 'general', topic: 'equipment' },
  keren_road6: { form: 'general', topic: 'road6' },
  keren_flights: { form: 'general', topic: 'flights' },
  keren_abroad: { form: 'general', topic: 'abroad' },
  keren_lone: { form: 'general', topic: 'other' },
  legacy_unemployed: { form: 'general', topic: 'unemployed' },
  legacy_unemployed_spouse: { form: 'general', topic: 'unemployedSpouse' },
  legacy_spouse_self_employed: { form: 'general', topic: 'spouseSelfEmployed' },
  keren_mental_2026: { form: 'therapy', topic: 'השתתפות בעלויות טיפול נפשי לשנת 2026', pro: true },
  legacy_emotional: { form: 'therapy', topic: 'בקשה להחזר עבור טיפול רגשי / טיפול זוגי / סיוע משולב - 2025 / טיפול נפשי ללוחמים (לפי סוג הטיפול)' },
  student_tuition: {
    form: 'students', topic: 'הגשת בקשה למענק לשנת תשפ"ו (2025-2026)',
    extra: [
      { label: 'גובה שכר לימוד שנתי ששילמתי', kind: 'you', required: true, hint: 'לפי גיליון התשלומים' },
      { label: 'צירוף אישור לימודים לשנת הלימודים', kind: 'file', required: true },
      { label: 'צירוף גיליון תשלומים לשנת הלימודים', kind: 'file', required: true },
    ],
  },
  student_tutoring: { form: 'students', topic: 'פיצוי בגין שיעורים פרטיים, ביטול קורס או קורס חוזר', extra: [] },
};

export const FORM_URLS = { general: L.kerenForm, therapy: L.kerenTherapy, students: L.kerenStudents };
export const FORM_TITLES = {
  general: 'טופס פנייה לקרן הסיוע (go.idf.il/AidFund)',
  therapy: 'טופס החזר טיפולים רגשיים/נפשיים (go.idf.il/TherapyComplete)',
  students: 'טופס סטודנטים (go.idf.il/StudentsComplete)',
};

// Returns the ordered field list of the official form for this right, or null.
export function formFields(rightId) {
  const m = RIGHT_FORMS[rightId];
  if (!m) return null;
  const topicField = (label) => ({ label: 'נושא פנייה', kind: 'fixed', required: true, value: () => label });
  if (m.form === 'general') {
    const t = GENERAL_TOPICS[m.topic];
    const decl = (t.declarations || []).map((label) => ({ label, kind: 'check', required: true }));
    return { url: FORM_URLS.general, title: FORM_TITLES.general, topic: t.topic,
      fields: [topicField(t.topic), ...IDENTITY, ...t.extra, ...TAIL, ...decl, SIGN] };
  }
  if (m.form === 'therapy') {
    return { url: FORM_URLS.therapy, title: FORM_TITLES.therapy, topic: m.topic,
      fields: [topicField(m.topic), ...THERAPY_BASE, ...(m.pro ? THERAPY_PRO : []), ...THERAPY_TAIL] };
  }
  return { url: FORM_URLS.students, title: FORM_TITLES.students, topic: m.topic,
    fields: [topicField(m.topic), ...STUDENT_BASE, ...(m.extra || []), ...STUDENT_TAIL] };
}

// Self-employed hub (go.idf.il/AidFundind): documents by business type, Oct 2023 onward.
export const SELF_EMPLOYED_DOCS = {
  'עוסק מורשה': ['אישור רו"ח בדבר פגיעה בהכנסות לכל תקופה דו-חודשית (נוסח להורדה בדף הקרן)', 'דוחות ESNA לשנת הפיצוי ולשנה שקדמה', 'אסמכתא על פיצויים שהתקבלו מרשות המסים', 'אישור ניכוי מס במקור (בלעדיו ינוכה 20%)'],
  'שכיר בעל שליטה בתאגיד': ['אישור רו"ח בדבר פגיעה בהכנסות', 'דוחות ESNA לשנת הפיצוי ולשנה שקדמה', 'נסח חברה מרשות התאגידים', 'אסמכתא על פיצויים מרשות המסים'],
  'עוסק פטור': ['הצהרת עוסק פטור לשנת הפיצוי ולשנה שקדמה', 'דוח קבלות לשנת הפיצוי ולשנה שקדמה', 'אסמכתא על פיצויים מרשות המסים'],
  'שכיר + עצמאי שאינו עונה להגדרה': ['דוחות ESNA (מורשה) או מסמכי עוסק פטור', 'אישור "תקופות ביטוח מעסיקים" מביטוח לאומי', '3 תלושי שכר 07–09/2023', 'אסמכתא על פיצויים מרשות המסים'],
};
