// Cloudflare Worker: serves the static site from ./public and answers free-text questions
// at POST /api/ask with Workers AI (Free plan – the daily quota is a hard cap; when it runs
// out requests fail and nothing is charged). The answer is grounded in the knowledge base:
// the eligibility engine runs here too, and only its results + matching rights go in the prompt.

import { evaluate, profileText } from '../public/engine.js';
import { RIGHTS, CHECKED } from '../public/kb/rights.js';
import { FIELDS } from '../public/kb/fields.js';
import { CONTACTS } from '../public/kb/sources.js';

// Tried in order; if one is retired or fails, the next answers. Chosen 2026-11-16 by
// scripts/bench-models.mjs on Hebrew rights questions: Gemma 4 was accurate on all three and is
// the cheapest (~47 neurons/question ≈ 200 questions/day on the free 10k). gemma-3-12b is no
// longer available to this account; Kimi/DeepSeek/GLM need the paid plan; gpt-oss-120b made a
// calculation error.
const MODELS = [
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
];

const clip = (s, n) => String(s ?? '').trim().slice(0, n);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

// Keep only known profile fields with values of the expected type.
export function sanitizeProfile(raw) {
  const p = {};
  if (!raw || typeof raw !== 'object') return p;
  for (const [f, def] of Object.entries(FIELDS)) {
    let v = raw[f];
    if (def.type === 'number' && typeof v === 'string' && /^\d{1,3}$/.test(v.trim())) v = Number(v);
    if (def.type === 'number' && Number.isFinite(v) && v >= 0 && v <= 400) p[f] = Math.round(v);
    else if (def.type === 'bool' && typeof v === 'boolean') p[f] = v;
    else if (def.type === 'choice' && def.options.includes(v)) p[f] = v;
    else if (def.type === 'multi' && Array.isArray(v)) p[f] = v.filter((x) => def.options.includes(x));
  }
  return p;
}

const STOP = new Set(['מילואים', 'במילואים', 'המילואים', 'בזמן', 'שהייתי', 'הייתי', 'אפשר', 'לבקש', 'מגיע', 'זכאי',
  'זכאית', 'יכול', 'יכולה', 'שלי', 'אני', 'שאני', 'משרת', 'משרתת', 'ימים', 'ימי', 'איך', 'מתי', 'כמה', 'האם', 'גם', 'עוד']);

// Rights whose title/summary share the most words with the question; title hits weigh more,
// and rights the client is eligible for win ties.
function matchRights(question, limit, eligible = []) {
  const words = question.replace(/[^֐-׿a-z0-9 ]/gi, ' ').split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
  // Crude Hebrew stemming: drop up to two prefix letters (ו ה ב ל ש מ כ) and compare 4-letter stems.
  const stem = (w) => w.replace(/^[והבלשמכ]{1,2}(?=.{3})/, '').slice(0, 4);
  const hit = (hay, w) => hay.includes(w) || hay.includes(stem(w));
  return RIGHTS.map((r) => ({
    r,
    score: words.reduce((s, w) => s + (hit(r.title, w) ? 3 : hit(r.summary, w) ? 1 : 0), 0) + (eligible.includes(r) ? 0.5 : 0),
  })).filter((x) => x.score >= 1).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.r);
}

// Rights matching the question also carry their steps and documents, so the model can say what to do.
// Process facts the model must not get wrong (from the official forms, mapped 2026-11-14).
const PROCESS_FACTS = [
  'איך מגישים לקרן הסיוע: טופס מקוון באתר (go.idf.il/AidFund; טיפולים: go.idf.il/TherapyComplete; סטודנטים: go.idf.il/StudentsComplete), בלי התחברות ובלי קוד.',
  'בטופס ממלאים מספר ת"ז, שם, מייל כפי שרשום באתר המילואים וטלפון – אבל אסור לצרף צילום תעודת זהות או מסמך עם ת"ז.',
  'מצרפים עד 10 קבצים, עד 10MB בסך הכל (pdf/docx/jpeg/png), מסמנים הצהרות וחותמים על המסך.',
  'בשדה הטקסט החופשי אסור לפרט דרגה, יחידה, תפקיד או מיקום.',
  'זמן טיפול תקני: עד 21 ימי עסקים. התשלום נכנס לחשבון הבנק הרשום באתר המילואים – צריך לוודא שהוא מעודכן.',
  'הקרן משלימה זכויות אחרות (ביטוח לאומי, רשות המסים) ולא מחליפה אותן; התקציב מוגבל והסכומים משוערים – אין להבטיח אישור.',
  'כל תשלומי צה"ל האוטומטיים (תגמול נוסף, מיוחד, הוצאות אישיות, משפחה, כלכלת בית, שובר, Fighter) לא דורשים הגשה.',
];

const fact = (r, p, detail) => [
  `• ${r.title} (${r.provider}): ${r.summary} | סכום: ${r.amount(p)} | מועד: ${r.deadline}${r.form ? ` | הגשה: ${r.form.url}` : ''}`,
  ...(detail ? [`  שלבים: ${r.steps(p).join('; ')}`, `  מסמכים: ${r.documents(p).join('; ')}`] : []),
].join('\n');

export function buildPrompt(question, p, ctx = {}) {
  const res = evaluate(p);
  const eligible = res.eligible.map((x) => x.right);
  const matched = matchRights(question, 6, eligible);
  const top = new Set(matched.slice(0, 3));
  const extra = matched.filter((r) => !eligible.includes(r));
  const factOf = (r) => fact(r, p, top.has(r) || (eligible.includes(r) && r.claim === 'apply'));
  return [
    'את "דיסקית", עוזרת לזכויות של משרתי מילואים בישראל. דברי בלשון נקבה על עצמך ("אני בודקת"), ופני למשתמש בלשון ניטרלית או זכר. ענה תמיד בעברית פשוטה וברורה, בלי מילים באנגלית ובלי פתיחות מתנצלות.',
    'ענה אך ורק לפי העובדות שלמטה. אל תמציא סכומים, תנאים או קישורים. אם התשובה לא נמצאת בעובדות, אמור שאין לך מידע על כך והפנה ל: ' + `${CONTACTS.miluimHotline}, ${CONTACTS.kerenWhatsapp}.`,
    'אם השאלה לא קשורה לזכויות מילואים – סרב בנימוס במשפט אחד.',
    `העובדות מעודכנות ל-${CHECKED}. הזכאות נקבעה על ידי מנוע חוקים – אל תסתור אותה. אל תעריך סיכויי אישור.`,
    '',
    'עובדות על תהליך ההגשה:',
    ...PROCESS_FACTS.map((f) => `- ${f}`),
    '',
    `פרטי המשרת: ${profileText(p) || 'לא מולאו'}`,
    '',
    'זכויות שהמשרת זכאי להן לפי המנוע:',
    ...(eligible.length ? eligible.map(factOf) : ['(אין עדיין)']),
    '',
    'זכויות נוספות שקשורות לשאלה (הזכאות לא נבדקה או לא התקיימה):',
    ...(extra.length ? extra.map(factOf) : ['(אין)']),
    '',
    ...(ctx.history ? ['השיחה עד עכשיו (קצר):', ctx.history, ''] : []),
    ...(ctx.pending ? [`השאלה שהעוזר שאל את המשרת וממתינה לתשובה: "${ctx.pending}". אם המשרת שואל עליה – הסבר בקצרה איך לברר את התשובה.`, ''] : []),
    `השאלה: ${question}`,
    '',
    'כתוב תשובה חמה כמו בצ\'אט, 4 עד 8 שורות (עד 150 מילים): מה מגיע, כמה, אילו מסמכים להכין ואיפה מגישים – כולל הקישור הרלוונטי מהעובדות. השתמש ברשימה עם "- " כשיש כמה צעדים, וב-**מודגש** לשמות זכויות.',
    'בסוף, בשורה נפרדת שמתחילה ב-"הצעות:", כתוב 2 שאלות המשך קצרות (עד 6 מילים כל אחת) מופרדות ב-"|".',
  ].join('\n');
}

// Splits the trailing "הצעות: a | b" line off the answer.
export function splitSuggestions(text) {
  const m = /\n?\s*\**הצעות:?\**\s*(.+)\s*$/.exec(text);
  if (!m) return { text, suggestions: [] };
  const suggestions = m[1].split('|').map((s) => s.replace(/[*"]/g, '').trim()).filter((s) => s && s.length <= 60).slice(0, 3);
  return { text: text.slice(0, m.index).trim(), suggestions };
}

const DOC_TYPES = ['תלוש שכר', 'אישור ימי שמ"פ', 'מסמך ביטוח לאומי', 'קבלה / חשבונית', 'אישור לימודים', 'אישור רו"ח / דוח עסקי', 'חוזה שכירות', 'תחקיר / אישור מפקד', 'קבלה על טיפול', 'אחר'];

export function buildAnalyzePrompt(docText, guess, p) {
  const res = evaluate(p);
  const relevant = [...res.eligible, ...res.possible].map((x) => x.right).filter((r) => r.claim !== 'auto');
  return [
    'אתה עוזר לזכויות של משרתי מילואים. קיבלת טקסט שחולץ ממסמך שהמשרת העלה (מספרים מזהים הוסתרו).',
    'נתח אותו וענה ב-JSON תקין בלבד, בעברית, לפי המבנה. בקיצורים כתוב גרשיים עבריים (שמ״פ, רו״ח) ולא מירכאות רגילות:',
    '{"docType": "אחד מ: ' + DOC_TYPES.join(' / ') + '", "summary": "משפט אחד מה המסמך", ' +
      '"facts": [{"label": "...", "value": "..."}], "rightIds": ["id", ...], ' +
      '"conclusions": ["מסקנה קצרה ומעשית", ...], "issues": ["בעיה אפשרית במסמך", ...], ' +
      '"periods": [{"from": "DD/MM/YYYY", "to": "DD/MM/YYYY", "days": מספר, "tzav8": true/false/null}], ' +
      '"updates": {"kidsUnder14": מספר, "isStudent": true/false, "employment": "employee|self_employed|both|unemployed|student_only"}}',
    'כללים: facts – עד 6 עובדות (תאריכים, סכומים, ימים, שם המנפיק – לא מספרי זהות). rightIds – רק מתוך הרשימה למטה, זכויות שהמסמך יכול לשמש כאסמכתא עבורן. ' +
      'conclusions – עד 4, למשל "המסמך מתאים לבקשת X", "חסר עוד Y". issues – למשל תאריך מחוץ לתקופת השירות, לא על שם המשרת, חסרה חתימה. ' +
      'periods – אם זה אישור שירות מילואים (למשל טופס 3010 או אישור שמ"פ): כל תקופת שירות (קריאה) בנפרד, בשורה משלה – לא טווח כולל של כל התקופות יחד. אם מופיע רק סיכום כולל, החזר אותו עם מספר הימים הכולל. לכל תקופה: תאריך התחלה וסיום כפי שכתוב, מספר הימים אם כתוב, ו-tzav8=true רק אם כתוב צו 8 / סעיף 8 / שירות חירום (false אם כתוב סוג אחר, null אם לא כתוב). אחרת רשימה ריקה. ' +
      'updates – רק שדות שהמסמך מראה בבירור; אחרת השאר אובייקט ריק. את ימי השירות אל תסכם – רק periods. אל תמציא.',
    '',
    `זיהוי ראשוני לפי מילות מפתח: ${guess}`,
    `פרטי המשרת: ${profileText(p) || 'לא מולאו'}`,
    '',
    'זכויות רלוונטיות והמסמכים שהן דורשות:',
    ...relevant.map((r) => `- ${r.id}: ${r.title} | מסמכים: ${r.documents(p).slice(0, 4).join('; ')}`),
    '',
    'טקסט המסמך:',
    '"""',
    docText,
    '"""',
  ].join('\n');
}

export function cleanAnalysis(data) {
  if (!data || typeof data !== 'object') return null;
  const ids = new Set(RIGHTS.map((r) => r.id));
  const strList = (a, n) => (Array.isArray(a) ? a.filter((s) => typeof s === 'string' && s.trim()).map((s) => clip(s, 200)).slice(0, n) : []);
  return {
    docType: clip(data.docType, 60),
    summary: clip(data.summary, 300),
    facts: Array.isArray(data.facts) ? data.facts.filter((f) => f && f.label && f.value)
      .map((f) => ({ label: clip(f.label, 60), value: clip(f.value, 120) })).slice(0, 6) : [],
    rightIds: Array.isArray(data.rightIds) ? data.rightIds.filter((id) => ids.has(id)).slice(0, 6) : [],
    conclusions: strList(data.conclusions, 4),
    issues: strList(data.issues, 4),
    periods: cleanPeriods(data.periods),
    updates: sanitizeProfile(data.updates),
  };
}

// Service periods as the model read them; totals are computed in the browser, not by the model.
const DATE = /^\d{1,2}[./-]\d{1,2}[./-](?:20)?\d{2}$/;
const dateValue = (s) => {
  const [d, m, y] = String(s).trim().split(/[./-]/).map(Number);
  return Date.UTC(y < 100 ? 2000 + y : y, m - 1, d);
};

export function cleanPeriods(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((x) => x && DATE.test(String(x.from).trim()) && DATE.test(String(x.to).trim())).slice(0, 40).map((x) => {
    let from = String(x.from).trim();
    let to = String(x.to).trim();
    // Right-to-left tables often get the columns swapped: the earlier date is always the start.
    if (dateValue(from) > dateValue(to)) [from, to] = [to, from];
    return {
      from,
      to,
      days: Number.isFinite(Number(x.days)) && Number(x.days) > 0 && Number(x.days) <= 400 ? Math.round(Number(x.days)) : null,
      tzav8: x.tzav8 === true ? true : x.tzav8 === false ? false : null,
    };
  });
}

// A call-up row is consistent when its day count fits its dates (continuous service; a little
// slack for half days).
export function rowConsistent(p) {
  if (!p.days) return true;
  const span = Math.round((dateValue(p.to) - dateValue(p.from)) / 86400000) + 1;
  return p.days <= span + 1 && p.days >= span - Math.max(2, Math.round(span * 0.15));
}

// How well a reading agrees with itself: rows vs their dates, and the printed total vs the sum.
export function periodsScore(periods, totalDays) {
  const sum = periods.reduce((s, p) => s + (p.days || 0), 0);
  const consistent = periods.filter(rowConsistent).length;
  const totalOk = !totalDays || Math.abs(sum - totalDays) <= 2;
  return {
    score: consistent * 2 + (totalDays && totalOk ? 10 : 0) - (periods.length - consistent) * 3,
    trusted: periods.length > 0 && consistent === periods.length && totalOk,
  };
}

export function parseJSON(text) {
  const t = text.replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  const body = t.slice(a, b + 1);
  try { return JSON.parse(body); } catch { /* try the repair below */ }
  // Hebrew abbreviations (שמ"פ, רו"ח, צה"ל) put a raw quote between two letters and break the JSON.
  try { return JSON.parse(body.replace(/([֐-׿])"(?=[֐-׿])/g, '$1\\"')); } catch { return null; }
}

async function readBody(request, max) {
  const raw = await request.text();
  if (raw.length > max) throw Object.assign(new Error('too_long'), { status: 413 });
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error('bad_request'), { status: 400 }); }
}

async function handleAnalyze(request, env) {
  if (!env.AI) return json({ error: 'not_configured' }, 500);
  let body;
  try { body = await readBody(request, 14000); } catch (e) { return json({ error: e.message }, e.status); }
  const text = clip(body.text, 6000);
  if (text.length < 20) return json({ error: 'empty_doc' }, 400);
  const prompt = buildAnalyzePrompt(text, clip(body.guess, 60), sanitizeProfile(body.profile));
  try {
    const raw = await runAI(env, prompt, 900);
    const out = cleanAnalysis(parseJSON(raw));
    if (out) return json({ analysis: out });
    return json({ error: 'bad_answer', ...(env.ALLOW_MODEL_PARAM === '1' ? { raw: raw.slice(0, 1500) } : {}) }, 502);
  } catch (e) {
    return json({ error: (e && e.code) || 'upstream_error' }, 503);
  }
}

// ───────── reading service periods straight from an image (form 3010 etc.) ─────────
// Hebrew OCR of a photographed table is too noisy to find the dates, so a vision model looks at
// the picture itself. The browser blacks out ID/phone numbers before sending; nothing is stored.
const VISION_MODELS = [
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
];

// (Not exported: a Worker's main module may only export handlers and functions.)
const VISION_PROMPT = [
  'זו תמונה של מסמך צבאי ישראלי בעברית – בדרך כלל "אישור על שירות מילואים" (טופס 3010) או אישור שמ"פ.',
  'משימה: קרא את טבלת תקופות השירות. לכל שורה בטבלה (כל סבב/קריאה) החזר תאריך התחלה, תאריך סיום ומספר ימים כפי שכתובים.',
  'שים לב: המסמך מימין לשמאל; העמודה "מתאריך" היא ההתחלה ו"עד תאריך" הסיום. אם שני תאריכים בשורה – המוקדם הוא ההתחלה.',
  'tzav8: true רק אם בשורה כתוב צו 8 / סעיף 8 / חירום; false אם כתוב סוג אחר (אימון, תעסוקה מבצעית, צו 9 וכו\'); null אם לא כתוב.',
  'אל תמציא שורות. אל תחזיר טווח כולל של כל התקופות – רק את השורות עצמן. אם מופיע סה"כ ימים, החזר אותו ב-totalDays.',
  'ענה ב-JSON תקין בלבד, בלי טקסט נוסף, במבנה:',
  '{"docType": "טופס 3010 / אישור שמ\\"פ / אחר", "periods": [{"from": "DD/MM/YYYY", "to": "DD/MM/YYYY", "days": מספר או null, "type": "סוג השירות כפי שכתוב או null", "tzav8": true/false/null}], "totalDays": מספר או null}',
].join('\n');

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const publicReading = (b, only) => ({ periods: b.periods, docType: b.docType, totalDays: b.totalDays, trusted: b.trusted, ...(only ? { model: b.model } : {}) });

async function handleReadService(request, env) {
  if (!env.AI) return json({ error: 'not_configured' }, 500);
  let body;
  try { body = await readBody(request, 4_500_000); } catch (e) { return json({ error: e.message }, e.status); }
  const image = String(body.image || '');
  if (!DATA_URL.test(image)) return json({ error: 'bad_request' }, 400);
  const only = env.ALLOW_MODEL_PARAM === '1' && typeof body.model === 'string' ? body.model : undefined;
  let lastErr;
  let best = null;
  // Readings vary between runs, so Gemma gets a second look before falling back to other models.
  const attempts = only ? [only] : [VISION_MODELS[0], VISION_MODELS[0], ...VISION_MODELS.slice(1)];
  for (const model of attempts) {
    try {
      const r = await env.AI.run(model, {
        messages: [{ role: 'user', content: [{ type: 'text', text: VISION_PROMPT }, { type: 'image_url', image_url: { url: image } }] }],
        max_tokens: /gemma-4/.test(model) ? 3500 : 1500,
        temperature: 0,
        ...(/gemma-4/.test(model) ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      });
      const data = parseJSON(stripThinking(aiText(r)));
      const periods = cleanPeriods(data?.periods);
      const totalDays = Number.isFinite(Number(data?.totalDays)) && Number(data.totalDays) > 0 ? Number(data.totalDays) : null;
      const { score, trusted } = periodsScore(periods, totalDays);
      const reading = { periods, docType: clip(data?.docType, 40), totalDays, score, trusted, model };
      if (!best || reading.score > best.score) best = reading;
      // Stop as soon as every row fits its dates and the rows add up to the printed total.
      if (only || trusted) break;
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/4006|neuron|allocation|quota|limit/i.test(msg)) return best?.periods.length ? json(publicReading(best, only)) : json({ error: 'busy' }, 503);
      lastErr = msg;
    }
  }
  if (best && (best.periods.length || only)) return json(publicReading(best, only));
  return json({ error: 'no_periods', ...(env.ALLOW_MODEL_PARAM === '1' && lastErr ? { detail: lastErr.slice(0, 300) } : {}) }, 422);
}

// gpt-oss models take the OpenAI Responses format; the rest take chat messages.
function aiInput(model, prompt, maxTokens) {
  if (model.includes('gpt-oss')) return { input: prompt, reasoning: { effort: 'low' } };
  const base = { messages: [{ role: 'user', content: prompt }], max_tokens: maxTokens, temperature: 0.3 };
  // Reasoning models spend the token budget thinking unless told not to.
  if (/gemma-4|qwen3|nemotron/.test(model)) return { ...base, max_tokens: maxTokens + 2500, chat_template_kwargs: { enable_thinking: false } };
  return base;
}

// Pulls the text out of the three response shapes Workers AI models use.
export function aiText(r) {
  if (!r) return '';
  if (typeof r.response === 'string') return r.response;
  if (r.response && typeof r.response === 'object') return JSON.stringify(r.response);
  const choice = r.choices?.[0]?.message?.content;
  if (typeof choice === 'string') return choice;
  if (typeof r.output_text === 'string') return r.output_text;
  if (Array.isArray(r.output)) {
    return r.output.filter((o) => o.type === 'message')
      .flatMap((o) => o.content || []).map((c) => c.text || '').join('');
  }
  return '';
}

// Strips reasoning that some models leak into the answer.
const stripThinking = (t) => t.replace(/<think>[\s\S]*?<\/think>/g, '').trim();

async function runAI(env, prompt, maxTokens, only) {
  let lastErr;
  for (const model of only ? [only] : MODELS) {
    try {
      const raw = await env.AI.run(model, aiInput(model, prompt, maxTokens));
      const text = stripThinking(aiText(raw));
      if (text) return text;
      if (only) throw new Error(`empty; raw=${JSON.stringify(raw).slice(0, 250)}`);
    } catch (e) {
      const msg = String((e && e.message) || e);
      // Daily free allocation used up: no point trying other models.
      if (/4006|neuron|allocation|quota|limit/i.test(msg)) throw Object.assign(new Error('busy'), { code: 'busy' });
      lastErr = e;
    }
  }
  throw lastErr || new Error('empty answer');
}

async function handleAsk(request, env) {
  if (!env.AI) return json({ error: 'not_configured' }, 500);
  let body;
  try { body = await readBody(request, 8000); } catch (e) { return json({ error: e.message }, e.status); }
  const question = clip(body.question, 500);
  if (!question) return json({ error: 'bad_request' }, 400);
  const ctx = { pending: clip(body.pending, 300), history: clip(body.history, 1200) };
  const prompt = buildPrompt(question, sanitizeProfile(body.profile), ctx);
  // Model override is for local benchmarking only (ALLOW_MODEL_PARAM in .dev.vars, never in production).
  const only = env.ALLOW_MODEL_PARAM === '1' && typeof body.model === 'string' ? body.model : undefined;
  try {
    const t0 = Date.now();
    const out = splitSuggestions(await runAI(env, prompt, 700, only));
    return json(only ? { ...out, ms: Date.now() - t0, promptChars: prompt.length } : out);
  } catch (e) {
    if (only) return json({ error: (e && e.code) || 'upstream_error', detail: String((e && e.message) || e).slice(0, 300) }, 503);
    return json({ error: (e && e.code) || 'upstream_error' }, 503);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ask') {
      if (request.method !== 'POST') return json({ error: 'bad_request' }, 405);
      return handleAsk(request, env);
    }
    if (url.pathname === '/api/read-service') {
      if (request.method !== 'POST') return json({ error: 'bad_request' }, 405);
      return handleReadService(request, env);
    }
    if (url.pathname === '/api/analyze') {
      if (request.method !== 'POST') return json({ error: 'bad_request' }, 405);
      return handleAnalyze(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
