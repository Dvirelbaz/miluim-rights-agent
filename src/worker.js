// Cloudflare Worker: serves the static site from ./public and answers free-text questions
// at POST /api/ask with Workers AI (Free plan – the daily quota is a hard cap; when it runs
// out requests fail and nothing is charged). The answer is grounded in the knowledge base:
// the eligibility engine runs here too, and only its results + matching rights go in the prompt.

import { evaluate, profileText } from '../public/engine.js';
import { RIGHTS, CHECKED } from '../public/kb/rights.js';
import { FIELDS } from '../public/kb/fields.js';
import { CONTACTS } from '../public/kb/sources.js';

// Tried in order; if one is retired or fails, the next answers.
const MODELS = [
  '@cf/google/gemma-3-12b-it',
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/meta/llama-3.1-8b-instruct',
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
    const v = raw[f];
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
const fact = (r, p, detail) => [
  `• ${r.title} (${r.provider}): ${r.summary} | סכום: ${r.amount(p)} | מועד: ${r.deadline}${r.form ? ` | הגשה: ${r.form.url}` : ''}`,
  ...(detail ? [`  שלבים: ${r.steps(p).join('; ')}`, `  מסמכים: ${r.documents(p).join('; ')}`] : []),
].join('\n');

export function buildPrompt(question, p) {
  const res = evaluate(p);
  const eligible = res.eligible.map((x) => x.right);
  const matched = matchRights(question, 6, eligible);
  const top = new Set(matched.slice(0, 3));
  const extra = matched.filter((r) => !eligible.includes(r));
  const factOf = (r) => fact(r, p, top.has(r) || (eligible.includes(r) && r.claim === 'apply'));
  return [
    'אתה עוזר לזכויות של משרתי מילואים בישראל. ענה תמיד בעברית פשוטה וברורה, בלי מילים באנגלית.',
    'ענה אך ורק לפי העובדות שלמטה. אל תמציא סכומים, תנאים או קישורים. אם התשובה לא נמצאת בעובדות, אמור שאין לך מידע על כך והפנה ל: ' + `${CONTACTS.miluimHotline}, ${CONTACTS.kerenWhatsapp}.`,
    'אם השאלה לא קשורה לזכויות מילואים – סרב בנימוס במשפט אחד.',
    `העובדות מעודכנות ל-${CHECKED}. הזכאות נקבעה על ידי מנוע חוקים – אל תסתור אותה.`,
    '',
    `פרטי המשרת: ${profileText(p) || 'לא מולאו'}`,
    '',
    'זכויות שהמשרת זכאי להן לפי המנוע:',
    ...(eligible.length ? eligible.map(factOf) : ['(אין עדיין)']),
    '',
    'זכויות נוספות שקשורות לשאלה (הזכאות לא נבדקה או לא התקיימה):',
    ...(extra.length ? extra.map(factOf) : ['(אין)']),
    '',
    `השאלה: ${question}`,
    '',
    'כתוב תשובה של עד 180 מילים: מה מגיע, כמה, אילו מסמכים להכין ואיפה מגישים. השתמש ברשימה עם "- " כשיש כמה צעדים, וב-**מודגש** לשמות זכויות.',
  ].join('\n');
}

async function runAI(env, prompt, maxTokens) {
  let lastErr;
  for (const model of MODELS) {
    try {
      const r = await env.AI.run(model, {
        messages: [{ role: 'user', content: prompt }],
        max_tokens: maxTokens,
        temperature: 0.3,
      });
      const res = r && r.response;
      const text = typeof res === 'string' ? res : res ? JSON.stringify(res) : '';
      if (text.trim()) return text.trim();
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
  try {
    const raw = await request.text();
    if (raw.length > 6000) return json({ error: 'too_long' }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  const question = clip(body.question, 500);
  if (!question) return json({ error: 'bad_request' }, 400);
  const prompt = buildPrompt(question, sanitizeProfile(body.profile));
  try {
    return json({ text: await runAI(env, prompt, 600) });
  } catch (e) {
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
    return env.ASSETS.fetch(request);
  },
};
