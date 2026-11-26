// Reads service periods from an image of form 3010 (same method as the classic agent):
// the browser blacks out ID/phone numbers first, a vision model reads the table, and the reading
// is checked against itself (rows vs dates, rows vs printed total) before it's trusted.
// The counting itself happens in code (rag/public/service.js), never in the model.

import { cleanPeriods, periodsScore, parseJSON, aiText } from './core/periods.js';

export const VISION_MODELS = [
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
];

const VISION_PROMPT = [
  'זו תמונה של מסמך צבאי ישראלי בעברית – בדרך כלל "אישור על שירות מילואים" (טופס 3010) או אישור שמ"פ.',
  'משימה: קרא את טבלת תקופות השירות. לכל שורה בטבלה (כל סבב/קריאה) החזר תאריך התחלה, תאריך סיום ומספר ימים כפי שכתובים.',
  'מספר הימים נמצא בדרך כלל בעמודה "ימים" / "מס׳ ימים" / "סה"כ ימים" / "ימי שמ"פ" באותה שורה. קרא אותו לכל שורה שיש בה מספר; רק אם בשורה באמת אין מספר ימים – null. אל תחשב ימים מהתאריכים.',
  'שים לב: המסמך מימין לשמאל; העמודה "מתאריך" היא ההתחלה ו"עד תאריך" הסיום. אם שני תאריכים בשורה – המוקדם הוא ההתחלה.',
  'tzav8: true רק אם בשורה כתוב צו 8 / סעיף 8 / חירום; false אם כתוב סוג אחר (אימון, תעסוקה מבצעית, צו 9 וכו\'); null אם לא כתוב.',
  'אל תמציא שורות. אל תחזיר טווח כולל של כל התקופות – רק את השורות עצמן. אם מופיע סה"כ ימים, החזר אותו ב-totalDays.',
  'ענה ב-JSON תקין בלבד, בלי טקסט נוסף, במבנה:',
  '{"docType": "טופס 3010 / אישור שמ\\"פ / אחר", "periods": [{"from": "DD/MM/YYYY", "to": "DD/MM/YYYY", "days": מספר או null, "type": "סוג השירות כפי שכתוב או null", "tzav8": true/false/null}], "totalDays": מספר או null}',
].join('\n');

export const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export async function readServiceImage(env, image) {
  let best = null;
  const readings = [];
  let lastErr;
  // Readings vary between runs, so Gemma gets a second look before the other models.
  for (const model of [VISION_MODELS[0], VISION_MODELS[0], ...VISION_MODELS.slice(1)]) {
    try {
      const r = await env.AI.run(model, {
        messages: [{ role: 'user', content: [{ type: 'text', text: VISION_PROMPT }, { type: 'image_url', image_url: { url: image } }] }],
        max_tokens: /gemma-4/.test(model) ? 3500 : 1500,
        temperature: 0,
        ...(/gemma-4/.test(model) ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      });
      const data = parseJSON(aiText(r).replace(/<think>[\s\S]*?<\/think>/g, ''));
      const periods = cleanPeriods(data?.periods);
      const totalDays = Number.isFinite(Number(data?.totalDays)) && Number(data.totalDays) > 0 ? Number(data.totalDays) : null;
      const { score, trusted } = periodsScore(periods, totalDays);
      const reading = { periods, docType: String(data?.docType || '').slice(0, 40), totalDays, score, trusted, model };
      readings.push(reading);
      if (!best || reading.score > best.score) best = reading;
      if (trusted) break;
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (/4006|neuron|allocation|quota|limit/i.test(msg)) {
        if (best?.periods.length) return best;
        throw Object.assign(new Error('busy'), { code: 'busy' });
      }
      lastErr = msg;
    }
  }
  if (best?.periods.length) return fillDays(best, readings);
  throw Object.assign(new Error(lastErr || 'no_periods'), { code: 'no_periods' });
}

// Readings differ between models and runs: a row whose day count is missing in the best reading
// takes it from another reading of the same row (same start and end dates), if one has it.
export function fillDays(best, readings) {
  const periods = best.periods.map((p) => {
    if (p.days) return p;
    const other = readings.flatMap((r) => r.periods).find((o) => o.days && o.from === p.from && o.to === p.to);
    return other ? { ...p, days: other.days } : p;
  });
  return { ...best, periods };
}
