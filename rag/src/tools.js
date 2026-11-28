// The agent's tools. Facts come from retrieval; amounts, conditions and form fields come from
// deterministic code (src/core/engine.js and src/core/kb/) – never from the model.

import { evaluate, submissionPacket, remainingFields } from './core/engine.js';
import { RIGHTS, CHECKED } from './core/kb/rights.js';
import { FIELDS, numberMax } from './core/kb/fields.js';
import { CONTACTS, SOURCES } from './core/kb/sources.js';
import { updatesFromPeriods, describePeriods } from '../public/service.js';
import { hybridSearch } from './search.js';

// ───────── citation registry (one per agent turn) ─────────
// Every source a tool shows the model gets a number; the model cites [n]; the UI shows chips.
export class Citations {
  constructor() { this.list = []; }
  add({ url, title, source, date, heading }) {
    let c = this.list.find((x) => x.url === url);
    if (!c) {
      c = { n: this.list.length + 1, url, title, source, date, headings: [] };
      this.list.push(c);
    }
    if (heading && !c.headings.includes(heading) && heading !== title) c.headings.push(heading);
    return c.n;
  }
  get(n) { return this.list.find((x) => x.n === n); }
}

// ───────── profile (anonymous answers only) ─────────

const ENUMS = Object.fromEntries(Object.entries(FIELDS).filter(([, f]) => f.options).map(([k, f]) => [k, f.options]));
export function sanitizeProfile(raw = {}) {
  const p = {};
  for (const [k, def] of Object.entries(FIELDS)) {
    const v = raw[k];
    if (v === undefined || v === null || v === '') continue;
    if (def.type === 'number') {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0 && n <= numberMax(k)) p[k] = Math.round(n);
    } else if (def.type === 'bool') {
      if (typeof v === 'boolean') p[k] = v;
      else if (v === 'true' || v === 'כן') p[k] = true;
      else if (v === 'false' || v === 'לא') p[k] = false;
    } else if (def.type === 'multi') {
      const arr = (Array.isArray(v) ? v : [v]).filter((x) => def.options.includes(x));
      if (arr.length || Array.isArray(v)) p[k] = [...new Set(arr)];
    } else if (def.options.includes(v)) {
      p[k] = v;
    }
  }
  return p;
}

// ───────── tool definitions (OpenAI function format) ─────────

const profileProps = {};
for (const [k, f] of Object.entries(FIELDS)) {
  const desc = `${f.label}${f.hint ? ` (${f.hint})` : ''}`.slice(0, 160);
  if (f.type === 'number') profileProps[k] = { type: 'integer', description: desc };
  else if (f.type === 'bool') profileProps[k] = { type: 'boolean', description: desc };
  else if (f.type === 'multi') profileProps[k] = { type: 'array', items: { type: 'string', enum: f.options }, description: desc };
  else profileProps[k] = { type: 'string', enum: f.options, description: desc };
}
profileProps.tier.description = "מדרג פעילות היחידה: A+ = גדוד לוחם (א'+), A = חטיבה (א'), B = אוגדה (ב'), C = הגמ\"ר (ג'), D = הדרכה/אבטחה (ד'), E = מטות (ה'), unknown = לא יודע";
profileProps.employment.description = 'employee = שכיר, self_employed = עצמאי/בעל חברה, both = שכיר וגם עצמאי, unemployed = לא עובד, student_only = סטודנט בלבד';
profileProps.partner.description = 'married = נשוי/אה, partner = ידועים בציבור, none = רווק/ה, ex_with_child = גרוש/ה עם ילד משותף';

const FORM_RIGHTS = RIGHTS.filter((r) => r.form).map((r) => r.id);

export const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'search_sources',
      description: 'חיפוש במקורות הרשמיים (ביטוח לאומי, כל זכות, אתר המילואים, מאגר הזכויות). מחזיר קטעים עם מספר מקור ref לציטוט. קרא לזה לפני כל תשובה עובדתית.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: 'שאילתת חיפוש קצרה בעברית, עם המונחים המדויקים (למשל "מענק עוסקים צו 8")' } },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'check_eligibility',
      description: 'בודק בקוד אילו זכויות מגיעות לפי פרטים אנונימיים שהמשתמש מסר, ומחשב סכומים. מעביר רק פרטים שנאמרו במפורש; פרטים קודמים בשיחה נשמרים. סכומים אישיים – רק מכאן.',
      parameters: { type: 'object', properties: profileProps },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_document',
      description: 'מחזיר את מה שנקרא מהמסמך האחרון שהמשתמש העלה (טופס 3010 / אישור שמ"פ): סבבי שירות, ימים בכל שנה, ימי צו 8. הפרטים מתעדכנים אוטומטית.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'prepare_form',
      description: 'מכין את הטופס הרשמי להגשה (קרן הסיוע וכו\') שדה אחרי שדה: מה לבחור, מה לכתוב, אילו מסמכים לצרף וקישור.',
      parameters: {
        type: 'object',
        properties: { right_id: { type: 'string', enum: FORM_RIGHTS, description: 'מזהה הזכות (מתוך check_eligibility)' } },
        required: ['right_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'deadlines',
      description: 'מועדי הגשה ותשלום: מה דחוף, כמה ימים נשארו, ומועדים לפי הזכויות של המשתמש.',
      parameters: { type: 'object', properties: {} },
    },
  },
];

// ───────── implementations ─────────

const CLAIM = { auto: 'אוטומטי', apply: 'צריך להגיש', auto_or_apply: 'אוטומטי לשכירים / להגיש לאחרים' };
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

function rightItem(it, cites, p) {
  const r = it.right;
  const refs = r.sources.map((s) => cites.add({ url: s.url, title: s.title, source: 'מאגר הזכויות', date: CHECKED }));
  return {
    id: r.id,
    title: r.title,
    amount: it.amount,
    claim: CLAIM[r.claim] || r.claim,
    deadline: r.deadline,
    ...(r.urgent ? { urgent: true } : {}),
    ...(it.missing ? { missing: it.needs } : {}),
    refs,
  };
}

const dayMs = 86400000;
const todayISO = () => new Date().toISOString().slice(0, 10);

export async function runTool(name, args, ctx) {
  const { env, state, cites } = ctx;
  switch (name) {
    case 'search_sources': {
      const query = String(args.query || ctx.question || '').slice(0, 200);
      const hits = await hybridSearch(env, query, { k: ctx.k || 5 });
      if (!hits.length) return { passages: [], note: 'לא נמצאו מקורות. אם אין מקור – לכתוב "לא בטוח" ולהפנות ל-1111.' };
      return {
        passages: hits.map((h) => ({
          ref: cites.add(h),
          source: h.source,
          title: h.title,
          heading: h.heading,
          updated: h.date,
          // Whole chunks (≤ ~1,100 chars): a cap in the last line ("תקרת הפיצוי: עד 1,000 ש\"ח") must not be cut off.
          text: clip(h.text, ctx.passageChars || 1150),
        })),
      };
    }
    case 'check_eligibility': {
      const given = sanitizeProfile(args);
      state.profile = { ...state.profile, ...given };
      const p = state.profile;
      const res = evaluate(p);
      const eligible = res.eligible.map((it) => rightItem(it, cites, p));
      const possible = res.possible.filter((it) => it.right.kind !== 'expense').slice(0, 8).map((it) => rightItem(it, cites, p));
      const next = remainingFields(p, Object.keys(p).length < 4 ? 'quick' : 'all').slice(0, 3).map((f) => FIELDS[f].short || FIELDS[f].question);
      return {
        profile: Object.fromEntries(Object.entries(p).map(([k, v]) => [FIELDS[k]?.label || k, v])),
        eligible,
        possible,
        questions_to_ask: next,
        note: `הסכומים מחושבים בקוד לפי כללי מאגר הזכויות (נבדק ${CHECKED}) והם הערכה. להציג אותם כפי שהם.`,
      };
    }
    case 'read_document': {
      const doc = state.doc;
      if (!doc || !doc.periods?.length) return { found: false, note: 'לא הועלה מסמך שנקרא. אפשר להעלות טופס 3010 בכפתור 📎.' };
      const { updates, summary } = updatesFromPeriods(doc.periods, state.profile);
      state.profile = { ...state.profile, ...updates };
      return {
        found: true,
        docType: doc.docType,
        trusted: doc.trusted,
        periods: describePeriods(doc.periods),
        days_by_year: summary.byYear,
        longest_2026: summary.maxStreak2026,
        tzav8_days: summary.tzav8Known ? summary.tzav8Days : 'לא מצוין בטופס',
        summary_ranges_not_counted: summary.ranges.length,
        profile_updated: Object.fromEntries(Object.entries(updates).map(([k, v]) => [FIELDS[k]?.label || k, v])),
        note: doc.trusted ? 'הקריאה עקבית (השורות מסתכמות לסה"כ).' : 'הקריאה לא אומתה במלואה – לבקש מהמשתמש לבדוק את התאריכים.',
      };
    }
    case 'prepare_form': {
      const r = RIGHTS.find((x) => x.id === args.right_id);
      if (!r) return { error: 'זכות לא מוכרת' };
      const packet = submissionPacket(r, state.profile);
      const ref = cites.add({ url: r.form?.url || r.sources[0].url, title: packet?.formTitle || r.provider, source: 'טופס רשמי', date: CHECKED });
      if (!packet) {
        return { right: r.title, ref, link: r.form?.url, steps: r.steps(state.profile), documents: r.documents(state.profile), note: 'מוגש באזור האישי של הגורם – לא בטופס קרן הסיוע.' };
      }
      return {
        right: r.title,
        ref,
        link: packet.url,
        form: packet.formTitle,
        topic_to_choose: packet.topic,
        amount: packet.amount,
        fields: packet.rows.map((row) => ({
          field: row.label,
          ...(row.kind === 'you' ? { fill: 'למלא בעצמך בטופס (לא לשלוח לי)' } : {}),
          ...(row.value ? { value: row.value } : {}),
          ...(row.list?.length ? { attach: row.list } : {}),
          ...(row.kind === 'check' ? { fill: 'לסמן רק אם נכון' } : {}),
          ...(row.kind === 'sign' ? { fill: 'חתימה על המסך' } : {}),
        })),
        free_text_draft: packet.freeText,
      };
    }
    case 'deadlines': {
      const today = todayISO();
      const left = (iso) => Math.ceil((Date.parse(iso) - Date.parse(today)) / dayMs);
      const res = evaluate(state.profile);
      const mine = new Set([...res.eligible, ...res.possible].map((it) => it.right.id));
      const urgent = RIGHTS.filter((r) => r.urgent).map((r) => ({
        title: r.title, deadline: r.deadline, days_left: left('2026-12-31'), relevant_to_you: mine.has(r.id), refs: r.sources.map((s) => cites.add({ url: s.url, title: s.title, source: 'מאגר הזכויות', date: CHECKED })),
      }));
      const yours = RIGHTS.filter((r) => !r.urgent && mine.has(r.id) && Object.keys(state.profile).length).map((r) => ({
        title: r.title, deadline: r.deadline, refs: r.sources.slice(0, 1).map((s) => cites.add({ url: s.url, title: s.title, source: 'מאגר הזכויות', date: CHECKED })),
      }));
      return {
        today,
        urgent_until_2026_12_31: urgent,
        your_rights: yours.slice(0, 12),
        general: [
          { fact: 'בקשות לקרן הסיוע על הוצאות מ-2026: עד שנה ממועד ההוצאה.', ref: cites.add({ ...SOURCES.kerenPage, source: 'מאגר הזכויות', date: CHECKED }) },
          { fact: 'תגמול נוסף ותגמול מיוחד על 2026 משולמים אוטומטית ב-1.5.2027.', ref: cites.add({ ...SOURCES.kzSpecial, source: 'מאגר הזכויות', date: CHECKED }) },
          { fact: 'כל הבקשות על התקופה 7.10.2023–31.12.2025 (קרן הסיוע ומענקי עצמאים) נסגרות ב-31.12.2026.', ref: cites.add({ ...SOURCES.taxGrant, source: 'מאגר הזכויות', date: CHECKED }) },
        ],
      };
    }
    default:
      return { error: `unknown tool ${name}` };
  }
}

export const CONTACT_LINE = `לבירור: ${CONTACTS.miluimHotline}.`;
