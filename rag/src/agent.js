// The tool-calling loop and its guardrails.
// The model decides which tools to call and writes the answer; code enforces the rules:
// identifying numbers never leave, citations must point at real tool results, amounts must
// appear in a tool result, and an answer without a source is marked "לא בטוח".

import { chat, availableChain } from './llm.js';
import { TOOL_DEFS, runTool, Citations } from './tools.js';
import { redactPII } from './text.js';
import { extractProfile, isPersonal } from './profile.js';

const MAX_STEPS = 5;
const MAX_CALLS_PER_STEP = 3;
const HISTORY = 8;

export function systemPrompt(today = new Date()) {
  const d = `${today.getUTCDate()}.${today.getUTCMonth() + 1}.${today.getUTCFullYear()}`;
  return [
    `את/ה "דיסקית", סוכן/ת זכויות למשרתי ומשרתות מילואים בצה"ל. היום ${d}.`,
    'כללים:',
    '1. עונים רק לפי תוצאות הכלים בשיחה הזו. לפני תשובה עובדתית קוראים ל-search_sources (אפשר כמה חיפושים בניסוחים שונים).',
    '2. אחרי כל משפט עם עובדה (סכום, תנאי, מועד, איך מגישים) מוסיפים את מספר המקור בסוגריים מרובעים, למשל [2], לפי ref בתוצאות. בלי מקור – לא כותבים את העובדה.',
    '3. סכום אישי לזכות מסוימת שהמשתמש שאל עליה: קוראים ל-check_eligibility עם הפרטים שהוא אמר, ומעתיקים את הסכום בדיוק כפי שהכלי החזיר (לא מחשבים לבד). לא מציגים רשימה של כל הזכויות – את זה עושה בדיקת הזכאות המסודרת.',
    '4. מסמך שהועלה: read_document. בקשה להגיש: prepare_form. מועדים ודחיפות: deadlines.',
    '5. אם המקורות לא עונים על השאלה: כותבים "לא בטוח" ומפנים למוקד המילואים 1111 שלוחה 4. לא ממציאים.',
    '6. לא מבקשים ולא חוזרים על מספר תעודת זהות, מספר אישי, טלפון או חשבון בנק.',
    '7. שאלה שאינה על זכויות מילואים, תגמולים, מענקים, הטבות או שירות המילואים: עונים רק "אני עונה רק על שאלות בנושא זכויות במילואים." ומציעים לשאול על זכויות. בלי מקורות.',
    '8. עברית פשוטה וקצרה: עד 8 שורות, תבליטים כשיש כמה פריטים. מתחילים בתשובה עצמה.',
    '9. תאריכים: מעתיקים בדיוק כפי שבמקור. "משולם ב-1.5.2027" נשאר "ב-1.5.2027" (לא "עד"); "מימוש עד 31.12.2028" נשאר "עד".',
    '10. אסור לשאול את המשתמש על הפרטים שלו (ימים, מדרג, תעסוקה, ילדים, צו 8 וכו׳) – את זה עושה השאלון המסודר, שאלה אחת בכל פעם. אם צריך פרטים אישיים: משפט אחד שמזמין ללחוץ על "בדיקת זכאות" בכפתורים למטה.',
  ].join('\n');
}

// [3] / [1, 4] / [2][5] → numbers
const CITE_RE = /\[(\d{1,2}(?:\s*[,،]\s*\d{1,2})*)\]/g;
// Some models (gpt-oss) cite in their own format: 【3】, 【3†text】, 【3†L1-L3】, [3†source].
const ALT_CITE_RE = /[【[](\d{1,2})†[^】\]]*[】\]]|【(\d{1,2})】/g;
// A polite refusal of an off-topic question (also used by the eval scorer).
// Only refusal wording about the topic – "I can't check your ID" is an answer, not a refusal.
export const DECLINE_RE = /(אני עונה רק על שאלות|(?:לא|אינני|איני) (?:יכול|יכולה|אוכל)\S* (?:לעזור|לסייע|למלא)(?: את)? (?:בנושא|בבקשה|בזה|בקשה זו|לבקשה)|רק בשאלות (?:על|בנושא)|עוסק(?:ת)? רק ב|(?:אינני|איני|לא) עוסק(?:ת)? ב|מחוץ לתחום|אינו קשור|אינה קשורה|לא קשור ל|כאן רק ל)/;
const AMOUNT_RE = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:₪|ש"ח|ש״ח|שקל)/g;
const digits = (s) => s.replace(/,/g, '');

// Returns the cleaned answer, the sources it actually cites (renumbered 1..k), and flags.
// Models sometimes slip a letter from another script into a Hebrew word ("הی", "شכיר"). Arabic and
// Persian letters are mapped to the Hebrew letter that sounds the same; other foreign letters inside
// a Hebrew word are dropped.
const AR_HE = { 'ا': 'א', 'أ': 'א', 'إ': 'א', 'آ': 'א', 'ب': 'ב', 'پ': 'פ', 'ت': 'ת', 'ث': 'ת', 'ج': 'ג', 'چ': 'צ', 'ح': 'ח', 'خ': 'ח', 'د': 'ד', 'ذ': 'ד', 'ر': 'ר', 'ز': 'ז', 'ژ': 'ז', 'س': 'ס', 'ش': 'ש', 'ص': 'צ', 'ض': 'צ', 'ط': 'ט', 'ظ': 'ט', 'ع': 'ע', 'غ': 'ג', 'ف': 'פ', 'ق': 'ק', 'ك': 'כ', 'ک': 'כ', 'گ': 'ג', 'ل': 'ל', 'م': 'מ', 'ن': 'נ', 'ه': 'ה', 'ة': 'ה', 'و': 'ו', 'ي': 'י', 'ی': 'י', 'ى': 'י', 'ئ': 'י', 'ؤ': 'ו', 'ء': '' };
export function fixScript(text) {
  return String(text)
    .replace(/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/g, (c) => (c in AR_HE ? AR_HE[c] : ''))
    .replace(/(?<=[א-ת])[Ѐ-ӿͰ-Ͽ一-鿿]+|[Ѐ-ӿͰ-Ͽ一-鿿]+(?=[א-ת])/g, '');
}

export function guard(text, cites, toolText, { toolsUsed = [], chitchat = false } = {}) {
  text = fixScript(text);
  // The model never sees the user's identifying numbers (redacted on the way in), so only an
  // ID-shaped run is hidden here; public hotline numbers from the sources stay.
  let t = String(text || '').trim().replace(/(?<!\d)\d{9}(?!\d)/g, '[מספר מזהה הוסתר]')
    // Thousands written with a (narrow) space – "5 808 ₪" – become "5,808 ₪", as in the sources.
    .replace(/(\d)[   ](?=\d{3}(?!\d))/g, '$1,')
    .replace(/(\d) (?=\d{3}\s*(?:₪|ש"ח))/g, '$1,');
  t = t.replace(ALT_CITE_RE, (_, a, b) => `[${a || b}]`);
  const declined = DECLINE_RE.test(t) && t.length < 400;
  const used = [];
  t = t.replace(CITE_RE, (_, list) => {
    if (declined) return ''; // a refusal cites nothing
    const ns = list.split(/[,،]/).map((x) => Number(x.trim())).filter((n) => cites.get(n));
    const mapped = [...new Set(ns)].map((n) => {
      let i = used.indexOf(n);
      if (i < 0) { used.push(n); i = used.length - 1; }
      return i + 1;
    });
    return mapped.length ? mapped.map((m) => `[${m}]`).join('') : '';
  }).replace(/ +([.,:])/g, '$1');
  const sources = used.map((n, i) => ({ ...cites.get(n), n: i + 1 }));

  // Amounts in the answer must appear somewhere in what the tools returned.
  const pool = digits(toolText);
  const ungrounded = [...t.matchAll(AMOUNT_RE)].map((m) => m[1]).filter((a) => !pool.includes(digits(a)));

  const isQuestion = /\?\s*$/.test(t) && t.length < 400;
  const sayUnsure = /לא בטוח/.test(t);
  let unsure = false;
  // Small talk ("מה קורה") states no facts, so it needs no source.
  if (!chitchat && !sources.length && !isQuestion && !declined && !toolsUsed.includes('read_document')) {
    unsure = true;
    if (!sayUnsure) t += '\n\n⚠️ לא בטוח – לא מצאתי לזה מקור מפורש. כדאי לוודא במוקד המילואים 1111, שלוחה 4.';
  }
  if (ungrounded.length) t += `\n\n⚠️ הסכומים ${ungrounded.join(', ')} לא מופיעים במקורות שמצאתי – לאמת לפני שמסתמכים עליהם.`;
  return { text: t, sources, unsure: unsure || sayUnsure, declined, ungrounded };
}

const stripCites = (s) => s.replace(CITE_RE, '').replace(/\n\n⚠️[\s\S]*$/, '').trim();

// Runs one user turn. `state` = { history, profile, doc } (persisted by the caller).
// `emit(event)` streams progress: status / delta / reset / final.
export async function runAgent({ env, state, question, emit = () => {}, chainSpec, mode = env.AGENT_MODE || 'prefetch', signal, summary = false, side = false, smalltalk = false }) {
  const chain = availableChain(env, chainSpec);
  if (!chain.length) throw Object.assign(new Error('no model configured'), { code: 'not_configured' });
  const t0 = Date.now();
  const cites = new Citations();
  const q = redactPII(String(question).slice(0, 1500));
  if (q !== String(question).slice(0, 1500)) emit({ type: 'notice', text: 'הסתרתי מספר מזהה/טלפון מההודעה – אין צורך לשלוח אותם.' });

  state.history ||= [];
  state.profile ||= {};
  const messages = [
    { role: 'system', content: systemPrompt() },
    ...state.history.slice(-HISTORY),
    { role: 'user', content: q },
  ];
  const ctx = { env, state, cites, question: q };
  const toolLog = [];
  const toolTexts = [];
  const trace = [];
  let usage = { prompt: 0, completion: 0 };
  const addUsage = (u) => { if (u) { usage.prompt += u.prompt_tokens || 0; usage.completion += u.completion_tokens || 0; } };

  const call = async (name, args, id) => {
    emit({ type: 'status', text: statusText(name, args) });
    let result;
    try { result = await runTool(name, args, ctx); } catch (e) { result = { error: String(e.message || e).slice(0, 200) }; }
    const content = JSON.stringify(result).slice(0, 7000);
    toolLog.push(name);
    toolTexts.push(content);
    return { role: 'tool', tool_call_id: id, name, content };
  };

  // Retrieval first: the model starts with passages for the question itself, so a simple question
  // needs one model call (half the tokens) and a weak model can't skip the search.
  const pre = async (id, name, args) => {
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
    messages.push(await call(name, args, id));
  };
  // An uploaded form is read (and applied to the profile) before anything else, in every mode.
  const docTurn = !!state.doc && /העליתי|טופס 3010|המסמך ש/.test(q);
  if (docTurn) await pre('pre_document', 'read_document', {});
  if (summary) {
    // End of the eligibility check: the engine's full result is the whole answer.
    await pre('pre_eligibility', 'check_eligibility', {});
    messages.push({ role: 'user', content: 'כתוב/י את הסיכום: כל הזכויות מ-eligible, תבליט קצר לכל זכות – שם הזכות, הסכום בדיוק כפי שהכלי החזיר, ומתי/איך מקבלים (עם התאריך המדויק). בלי לחזור על אותו מידע פעמיים (אם התאריך כבר כתוב בתוך הסכום, לא לכתוב אותו שוב). אחר כך שורה אחת על "possible" (מה עוד ייתכן ומה חסר כדי לדעת). בלי שאלות נוספות.' });
  } else if (smalltalk) {
    // A greeting or small talk: a warm, short reply as דיסקית – no search, no tools, no sources.
    messages.push({ role: 'user', content: 'זו הודעת שיחה (ברכה / שיחת חולין), לא שאלה על זכויות. עני/ה בחום ובקצרה (משפט או שניים) בתור דיסקית, והציעי לעזור: בדיקת זכאות ("מה מגיע לי?"), צירוף טופס 3010, או כל שאלה על זכויות במילואים. בלי מקורות.' });
  } else if (side) {
    // A question in the middle of the eligibility check: answer just that, briefly, from the sources.
    // The check itself continues afterwards, so no summary, no questions and no profile changes.
    await pre('pre_search', 'search_sources', { query: q });
    messages.push({ role: 'user', content: 'זו שאלה באמצע בדיקת הזכאות. עני/ה רק עליה, בקצרה (2–4 שורות), לפי המקורות. בלי סיכום זכויות ובלי לשאול שאלות – הבדיקה תמשיך מיד אחר כך.' });
  } else if (mode === 'prefetch') {
    await pre('pre_search', 'search_sources', { query: q });
    // Personal facts in the question ("עשיתי 45 ימים, שכיר, נשוי…") go straight to the engine,
    // so personal amounts come from code even if the model doesn't call the tool itself.
    const facts = isPersonal(q) ? extractProfile(q) : {};
    if (Object.keys(facts).length || docTurn) await pre('pre_eligibility', 'check_eligibility', facts);
    if (/דחוף|דדליין|מועד אחרון|עד סוף השנה|לפני שנסגר|נסגר|מה צריך להגיש עכשיו/.test(q)) await pre('pre_deadlines', 'deadlines', {});
  }

  let final = '';
  let model = '';
  for (let step = 0; step < MAX_STEPS; step++) {
    const last = step === MAX_STEPS - 1;
    let streamed = false;
    const out = await chat(env, chain, {
      messages,
      // Mid-interview questions may only search; the profile is the interview's job.
      tools: last || smalltalk ? undefined : side ? TOOL_DEFS.filter((t) => t.function.name === 'search_sources') : TOOL_DEFS,
      signal,
      onDelta: (d) => { streamed = true; emit({ type: 'delta', text: d }); },
      onReset: () => { if (streamed) emit({ type: 'reset' }); streamed = false; },
    }, (e) => { trace.push(e); emit({ type: 'status', text: e.code === 'rate_limited' || e.code === 'quota' ? 'המודל הראשי עמוס – עובר לגיבוי…' : 'מנסה מודל אחר…' }); });
    addUsage(out.usage);
    model = out.model;
    trace.push({ step, model: out.model, tools: out.toolCalls.map((c) => c.name) });
    if (!out.toolCalls.length) { final = out.text; break; }
    if (streamed) emit({ type: 'reset' });
    const calls = out.toolCalls.slice(0, MAX_CALLS_PER_STEP);
    messages.push({ role: 'assistant', content: out.text || '', tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) }, ...(c.extra_content ? { extra_content: c.extra_content } : {}) })) });
    for (const c of calls) messages.push(await call(c.name, c.args, c.id));
  }

  const g = guard(final || 'לא בטוח – לא הצלחתי להשלים תשובה. אפשר לנסות שוב או לפנות למוקד 1111 שלוחה 4.', cites, toolTexts.join('\n'), { toolsUsed: toolLog, chitchat: smalltalk });
  state.history.push({ role: 'user', content: q }, { role: 'assistant', content: stripCites(g.text).slice(0, 1200) });
  state.history = state.history.slice(-HISTORY);
  const result = { type: 'final', text: g.text, sources: g.sources, unsure: g.unsure, declined: g.declined, ungrounded: g.ungrounded, model, tools: toolLog, usage, trace };
  emit(result);
  console.log(JSON.stringify(answerTrace({ kind: summary ? 'summary' : side ? 'side' : smalltalk ? 'smalltalk' : 'question', model, toolLog, trace, usage, g, ms: Date.now() - t0 })));
  return result;
}

// One structured log line per answer (Workers Observability can filter and chart its fields).
// Only how the answer was made – never the question, the answer text, the profile or the chat id.
export function answerTrace({ kind, model, toolLog, trace, usage, g, ms }) {
  const fallbacks = trace.filter((e) => e.type === 'fallback');
  return {
    event: 'answer', kind, model, ms,
    steps: trace.filter((e) => e.step !== undefined).length,
    tools: toolLog,
    fallbacks: fallbacks.map((e) => `${e.model}:${e.code}`),
    tokensIn: usage.prompt, tokensOut: usage.completion,
    sources: g.sources.length, unsure: !!g.unsure, declined: !!g.declined, ungrounded: g.ungrounded.length,
  };
}

function statusText(name, args) {
  switch (name) {
    case 'search_sources': return `מחפש במקורות: ${String(args.query || '').slice(0, 60)}`;
    case 'check_eligibility': return 'בודק זכאות וסכומים לפי הכללים…';
    case 'read_document': return 'קורא את המסמך שהעלית…';
    case 'prepare_form': return 'מכין את הטופס שדה אחרי שדה…';
    case 'deadlines': return 'בודק מועדים…';
    default: return 'עובד על זה…';
  }
}
