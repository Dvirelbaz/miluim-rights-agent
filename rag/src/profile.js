// Reads anonymous profile facts out of a free Hebrew sentence ("עשיתי 45 ימים השנה בגדוד לוחם,
// שכיר, נשוי עם שני ילדים בני 3 ו-6"), without AI. When a question carries such facts, the agent
// runs the eligibility engine on them before the model writes, so personal amounts always come
// from code even if the model forgets to call check_eligibility.

const L = 'A-Za-z0-9֐-׿';
const B = `(?<![${L}])`; // Hebrew-aware word start
const E = `(?![${L}])`; // Hebrew-aware word end
const re = (s, f = '') => new RegExp(s.replace(/\\b</g, B).replace(/\\b>/g, E), f);

const NUM_WORDS = { אחד: 1, אחת: 1, שני: 2, שתי: 2, שניים: 2, שתיים: 2, שלושה: 3, שלוש: 3, ארבעה: 4, ארבע: 4, חמישה: 5, חמש: 5 };
const TIER = { א: 'A', ב: 'B', ג: 'C', ד: 'D', ה: 'E' };

export function extractProfile(text) {
  const t = String(text || '').replace(/[״“”]/g, '"').replace(/[׳’`]/g, "'").replace(/\s+/g, ' ');
  const p = {};

  // Day counts: "45 ימים", "45 ימי מילואים", "45 יום". The year decides the field.
  for (const m of t.matchAll(new RegExp(`(\\d{1,3})\\s*(?:ימי|ימים|יום)${E}`, 'g'))) {
    const n = Number(m[1]);
    const around = t.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40);
    if (/צו\s*8|חרבות ברזל|במלחמה/.test(around)) p.tzav8Days ??= n;
    else if (/2025|שנה שעברה|אשתקד/.test(around)) p.days2025 ??= n;
    else if (/2024|2023/.test(around)) continue;
    else if (/ברצף|רצופים|רצוף/.test(around) && p.days2026 !== undefined) p.maxStreak2026 ??= n;
    else p.days2026 ??= n;
  }

  // Unit tier: "מדרג א'+", "מדרג ב'", or a description.
  const tier = /מדרג\s*([אבגדה])\s*'?\s*(\+)?/.exec(t);
  if (tier) p.tier = tier[2] ? 'A+' : TIER[tier[1]];
  // "גדוד", "בגדוד", "בגדוד לוחם", "הגדוד שלי" – a one-letter prefix is allowed.
  else if (new RegExp(`(?<![֐-׿])[בוהל]?גדוד${E}`).test(t)) p.tier = 'A+';
  else if (/חטיבה|חטיבתי/.test(t)) p.tier = 'A';
  else if (/אוגדה|אוגדתי/.test(t)) p.tier = 'B';
  else if (/הגמ"?ר|הגנה מרחבית/.test(t)) p.tier = 'C';
  if (/לא יודע(ת)? (את )?(ה)?מדרג/.test(t)) p.tier = 'unknown';

  // Work.
  const employee = re('\\b<(שכיר|שכירה)\\b>').test(t);
  const self = /עצמאי|עצמאית|בעל(ת)? עסק|בעל(ת)? חברה|יש לי עסק/.test(t);
  if (employee && self) p.employment = 'both';
  else if (self) p.employment = 'self_employed';
  else if (employee) p.employment = 'employee';
  else if (/לא עובד|לא עובדת|מובטל|מובטלת/.test(t)) p.employment = 'unemployed';
  if (/סטודנט|סטודנטית|לומד(ת)? (ב)?(תואר|אוניברסיטה|מכללה)/.test(t)) p.isStudent = true;

  // Family.
  if (/גרוש(ה)?.{0,25}ילד/.test(t)) p.partner = 'ex_with_child';
  else if (re('\\b<(נשוי|נשואה|נשואים)\\b>').test(t)) p.partner = 'married';
  else if (/ידועים בציבור|ידוע(ה)? בציבור|בת הזוג שלי|בן הזוג שלי|בת זוג|בן זוג/.test(t)) p.partner = 'partner';
  else if (re('\\b<(רווק|רווקה)\\b>').test(t)) p.partner = 'none';

  // Children: "שני ילדים בני 3 ו-6", "3 ילדים", "ילד בן 4", "בלי ילדים".
  if (/בלי ילדים|אין לי ילדים|אין ילדים/.test(t)) {
    p.kidsUnder14 = 0;
    p.kidsUnder18 = 0;
  } else {
    const kids = new RegExp(`(\\d|אחד|אחת|שני|שתי|שניים|שתיים|שלושה|שלוש|ארבעה|ארבע|חמישה|חמש)?\\s*(ילד|ילדה|ילדים|ילדות)${E}(?:\\s*(?:בני|בנות|בן|בת|בגילאי|בגיל)\\s*([\\d\\s,ו\\-]+))?`).exec(t);
    if (kids) {
      const count = kids[1] ? Number(kids[1]) || NUM_WORDS[kids[1]] : /ילדים|ילדות/.test(kids[2]) ? null : 1;
      const ages = kids[3] ? (kids[3].match(/\d{1,2}/g) || []).map(Number) : [];
      if (ages.length) {
        p.kidsUnder14 = ages.filter((a) => a < 14).length;
        p.kidsUnder18 = ages.filter((a) => a < 18).length;
      } else if (count && /קטנים|קטנות|פעוט|בגן|תינוק/.test(t)) {
        p.kidsUnder14 = count;
      }
    }
  }
  return p;
}

// A question that talks about the asker's own situation ("עשיתי", "אני", "מגיע לי").
export const isPersonal = (text) => /עשיתי|שירתתי|אני |מגיע לי|מגיעה לי|זכאי|זכאית|שלי\b|יש לי/.test(String(text));
