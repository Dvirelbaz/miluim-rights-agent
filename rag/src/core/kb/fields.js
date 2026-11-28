// Copied from the classic agent (public/kb/fields.js) on 26.11.2026. From now on the RAG agent owns this
// copy: edit it here, in rag/. The classic agent keeps its own file and is not affected.

// The client profile the agent collects. Each field has the Hebrew question the agent
// asks, its type, and (for choices) the allowed values. `priority` orders the interview:
// lower numbers are asked first because they unlock the most rights.

export const TIERS = ['A+', 'A', 'B', 'C', 'D', 'E'];
export const TIER_LABEL = { 'A+': "א'+", A: "א'", B: "ב'", C: "ג'", D: "ד'", E: "ה'" };

export const FIELDS = {
  days2026: {
    priority: 1, type: 'number',
    label: 'ימי שמ"פ ב-2026',
    question: 'כמה ימי מילואים (שמ"פ) עשית בשנת 2026 עד היום, בכל סוגי הצווים יחד? אפשר מספר משוער.',
    short: "כמה ימי מילואים עשית ב-2026?",
    hint: "כל סוגי הצווים יחד. מספר משוער זה בסדר. יש לך טופס 3010? אפשר לצרף אותו ב-📎 במקום לענות – אין ממה לחשוש, הוא נקרא רק אחרי שהפרטים האישיים מושחרים.",
  },
  tier: {
    priority: 2, type: 'choice', options: [...TIERS, 'unknown'],
    label: 'מדרג הפעילות של היחידה',
    question: 'באיזה מדרג פעילות היחידה שלך? (א\'+ = גדוד לוחם, א\' = חטיבה, ב\' = אוגדה, ג\' = הגמ"ר, ד\' = הדרכה/אבטחה, ה\' = פיקודים ומטות). אם לא ידוע – כתוב "לא יודע", ואפשר לברר במוקד 1111 שלוחה 4 ואז 1.',
    short: "באיזה מדרג היחידה שלך?",
    hint: "א'+ גדוד לוחם · א' חטיבה · ב' אוגדה · ג' הגמ\"ר · ד' הדרכה/אבטחה · ה' מטות",
  },
  employment: {
    priority: 3, type: 'choice', options: ['employee', 'self_employed', 'both', 'unemployed', 'student_only'],
    label: 'מצב תעסוקתי',
    question: 'מה המצב התעסוקתי שלך? שכיר / עצמאי (או בעל חברה) / גם וגם / לא עובד / סטודנט בלבד',
    short: "מה את/ה עושה ביום-יום?",
    hint: "בעל/ת חברה נחשב/ת עצמאי/ת",
  },
  partner: {
    priority: 4, type: 'choice', options: ['married', 'partner', 'none', 'ex_with_child'],
    label: 'מצב משפחתי',
    question: 'מה המצב המשפחתי? נשוי/אה / ידועים בציבור / רווק/ה / גרוש/ה עם ילד משותף',
    short: "מה המצב המשפחתי?",
    hint: "",
  },
  kidsUnder14: {
    priority: 5, type: 'number',
    label: 'ילדים עד גיל 14',
    question: 'כמה ילדים יש לך מתחת לגיל 14? (ואם יש ילדים 14–18, כמה?)',
    short: "כמה ילדים יש לך עד גיל 14?",
    hint: "",
  },
  kidsUnder18: {
    priority: 5.5, type: 'number',
    label: 'ילדים עד גיל 18',
    question: 'וכמה ילדים יש לך מתחת לגיל 18 בסך הכל?',
    short: "וכמה ילדים עד גיל 18 בסך הכל?",
    hint: "",
  },
  isStudent: {
    priority: 6, type: 'bool',
    label: 'סטודנט/ית',
    question: 'האם את/ה סטודנט/ית (תואר, מכללה, מה"ט, מכינה או לימודי תעודה) בשנת הלימודים תשפ"ו?',
    short: "לומד/ת השנה?",
    hint: "תואר, מכללה, מה\"ט, מכינה או לימודי תעודה (תשפ\"ו)",
  },
  maxStreak2026: {
    priority: 7, type: 'number',
    label: 'הרצף הארוך ביותר ב-2026',
    question: 'מה היה הרצף הארוך ביותר של ימי מילואים רצופים ב-2026?',
    short: "מה היה הרצף הכי ארוך ב-2026?",
    hint: "ימים רצופים בתעסוקה אחת",
  },
  tzav8Days: {
    priority: 8, type: 'number',
    label: 'ימי צו 8 (7.10.23–31.12.25)',
    question: 'כמה ימי צו 8 עשית במלחמה, בין 7.10.23 ל-31.12.25 (בערך)? הגשה על התקופה הזו נסגרת ב-31.12.26.',
    short: "כמה ימי צו 8 עשית במלחמה?",
    hint: "בין 7.10.23 ל-31.12.25 · ההגשה עליהם נסגרת ב-31.12.26",
  },
  // Keren regulations (2023–2025) and the 2025 payments split service by מערך: לוחם / הגמ"ר / עורפי.
  combatLegacy: {
    priority: 9, type: 'choice', options: ['combat', 'hagmar', 'rear', 'unknown'],
    label: 'מערך בשירות 2023–2025',
    question: 'באיזה מערך שירתת בצו 8 בין 2023 ל-2025?',
    short: "באיזה מערך שירתת ב-2023–2025?",
    hint: "מערך לוחם = יחידה קדמית, כולל תומכי לחימה בה. ההגדרה הרשמית לפי צה\"ל.",
  },
  days2025: {
    priority: 10, type: 'number',
    label: 'ימי מילואים ב-2025',
    question: 'כמה ימי מילואים עשית בשנת 2025?',
    short: "כמה ימי מילואים עשית ב-2025?",
    hint: "קובע נקודות זיכוי במס ב-2026",
  },
  // Tax credit points (סעיף 39ב) are for service "כלוחם" per army orders, confirmed by an IDF certificate.
  combat2025: {
    priority: 10.5, type: 'choice', options: ['combat', 'combat_support', 'hagmar', 'rear', 'unknown'],
    label: 'תפקיד במילואים ב-2025',
    question: 'מה היה התפקיד שלך במילואים ב-2025?',
    short: "מה היה התפקיד שלך במילואים ב-2025?",
    hint: "נקודות הזיכוי במס ניתנות ללוחמים לפי אישור צה\"ל",
  },
  tzav8MaxStreak: {
    priority: 11, type: 'number',
    label: 'הרצף הארוך בצו 8',
    question: 'מה היה הרצף הארוך ביותר שלך בצו 8 (עד 31.12.25)?',
    short: "מה היה הרצף הכי ארוך בצו 8?",
    hint: "עד 31.12.25",
  },
  spouseWork: {
    priority: 12, type: 'choice', options: ['employee', 'self_employed', 'not_working'],
    label: 'עיסוק בן/בת הזוג',
    question: 'מה העיסוק של בן/בת הזוג? שכיר/ה / עצמאי/ת / לא עובד/ת',
    short: "מה בן/בת הזוג עושה?",
    hint: "",
  },
  spouseIncomeHit: {
    priority: 13, type: 'bool',
    label: 'פגיעה בהכנסת בן/בת הזוג',
    question: 'האם ההכנסה של בן/בת הזוג נפגעה בגלל המילואים שלך (ירידה בשעות, חל"ת, פיטורים, ירידה במחזור)?',
    short: "ההכנסה של בן/בת הזוג נפגעה בגלל המילואים?",
    hint: "פחות שעות, חל\"ת, פיטורים או ירידה במחזור",
  },
  birthLeaveExtended: {
    priority: 14, type: 'bool',
    label: 'הארכת חופשת לידה',
    question: 'האם הייתה לידה ב-2026 ובן/בת הזוג האריכו את חופשת הלידה (לא חזרו לעבודה 21 יום+ אחרי דמי הלידה) בזמן שהיית במילואים?',
    short: "הייתה לידה ב-2026 עם הארכת חופשת לידה?",
    hint: "21 יום ומעלה אחרי דמי הלידה, בזמן שהיית במילואים",
  },
  specialNeedsChild: {
    priority: 15, type: 'bool',
    label: 'ילד עם צרכים מיוחדים',
    question: 'האם יש לך ילד עם צרכים מיוחדים (לפי חוק חינוך מיוחד) או ילד שמקבל גמלת ילד נכה?',
    short: "יש ילד עם צרכים מיוחדים?",
    hint: "לפי חוק חינוך מיוחד, או גמלת ילד נכה",
  },
  commanderRole: {
    priority: 16, type: 'choice', options: ['magad', 'samagad_mp', 'samap_mm', 'none'],
    label: 'תפקיד פיקודי',
    question: 'האם את/ה מפקד/ת במילואים? מג"ד / סמג"ד או מ"פ / סמ"פ או מ"מ / לא',
    short: "את/ה מפקד/ת במילואים?",
    hint: "",
  },
  studentDays: {
    priority: 17, type: 'number',
    label: 'ימי שירות בשנת הלימודים',
    question: 'כמה ימי מילואים עשית בין 23.10.25 ל-30.9.26 (שנת הלימודים תשפ"ו)?',
    short: "כמה ימי מילואים בשנת הלימודים?",
    hint: "בין 23.10.25 ל-30.9.26",
  },
  livesAbroad: {
    priority: 18, type: 'bool',
    label: 'מרכז חיים בחו"ל',
    question: 'האם מרכז החיים שלך בחו"ל (גר/ה ועובד/ת בחו"ל)?',
    short: "מרכז החיים שלך בחו\"ל?",
    hint: "גר/ה ועובד/ת בחו\"ל",
  },
  loneSoldier: {
    priority: 19, type: 'bool',
    label: 'משרת/ת בודד/ה',
    question: 'האם את/ה מוכר/ת כמשרת/ת מילואים בודד/ה?',
    short: "את/ה מוכר/ת כמשרת/ת בודד/ה?",
    hint: "",
  },
  expenses: {
    priority: 20, type: 'multi',
    options: ['babysitter', 'homeRepair', 'camps', 'moved', 'pets', 'equipment', 'vehicle', 'road6', 'flights', 'therapy', 'tutoring'],
    label: 'הוצאות שהיו בזמן המילואים',
    question: 'היו לך הוצאות כאלה בזמן המילואים? בייביסיטר / בעל מקצוע לתקלה בבית / קייטנות / מעבר דירה / פנסיון לחיית מחמד / נזק לציוד אישי / מצבר או פנצ\'ר / כביש 6 / טיסה או חופשה שבוטלה / טיפול רגשי / שיעורים פרטיים (לסטודנטים)',
    short: "היו לך הוצאות בגלל המילואים?",
    hint: "אפשר לסמן כמה. צריך קבלות.",
  },
};

// The largest believable answer per number question (the war period 7.10.23–31.12.25 is 817 days).
export const NUMBER_MAX = { days2026: 366, days2025: 365, maxStreak2026: 366, tzav8Days: 820, tzav8MaxStreak: 820, studentDays: 366, kidsUnder14: 20, kidsUnder18: 20 };
export const numberMax = (field) => NUMBER_MAX[field] ?? 400;

export const OPTION_LABELS = {
  employee: 'שכיר/ה', self_employed: 'עצמאי/ת', both: 'שכיר/ה וגם עצמאי/ת', unemployed: 'לא עובד/ת',
  student_only: 'סטודנט/ית בלבד', married: 'נשוי/אה', partner: 'ידועים בציבור', none: 'ללא',
  ex_with_child: 'גרוש/ה עם ילד משותף', not_working: 'לא עובד/ת', magad: 'מג"ד', samagad_mp: 'סמג"ד/מ"פ',
  samap_mm: 'סמ"פ/מ"מ', unknown: 'לא ידוע', babysitter: 'בייביסיטר', homeRepair: 'בעל מקצוע לבית',
  camps: 'קייטנות', moved: 'מעבר דירה', pets: 'פנסיון לחיות', equipment: 'נזק לציוד אישי',
  vehicle: 'מצבר/פנצ\'ר', road6: 'כביש 6', flights: 'טיסה/חופשה שבוטלה', therapy: 'טיפול רגשי',
  tutoring: 'שיעורים פרטיים', combat: 'לוחם/ת', combat_support: 'תומך/ת לחימה', hagmar: 'הגמ"ר',
  rear: 'עורף / מטה / תפקיד אחר',
};
