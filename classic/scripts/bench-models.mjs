// Compares Workers AI models on the same Hebrew questions through the local dev server.
// Needs `wrangler dev` running with ALLOW_MODEL_PARAM=1 in .dev.vars.
// Usage: node scripts/bench-models.mjs <out.json> <model,model,...> [questionIndexes]

import fs from 'node:fs';

const [, , out = 'bench.json', modelsArg = '', qArg = '0'] = process.argv;
const models = modelsArg.split(',').filter(Boolean);
const QUESTIONS = [
  {
    question: 'אשתי עצמאית והכנסתה ירדה בזמן שהייתי במילואים, מה אפשר לבקש?',
    profile: { days2026: 50, tier: 'A', partner: 'married', kidsUnder14: 2, maxStreak2026: 21, spouseWork: 'self_employed', spouseIncomeHit: true },
  },
  {
    question: 'איך מגישים לקרן הסיוע ומה הסיכוי שיאשרו?',
    profile: { days2026: 62, tier: 'A+', employment: 'self_employed', partner: 'married', kidsUnder14: 2 },
  },
  {
    question: 'אני סטודנט ועשיתי 55 ימים בשנת הלימודים, כמה יחזירו לי משכר הלימוד ומתי מגישים?',
    profile: { days2026: 55, tier: 'B', isStudent: true, studentDays: 55, employment: 'student_only' },
  },
];

const results = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : [];
for (const qi of qArg.split(',').map(Number)) {
  for (const model of models) {
    const t0 = Date.now();
    let row;
    try {
      const res = await fetch('http://127.0.0.1:8787/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...QUESTIONS[qi], model }),
      });
      const data = await res.json();
      row = { model, q: qi, status: res.status, ms: Date.now() - t0, text: data.text, suggestions: data.suggestions, error: data.error && `${data.error}: ${data.detail || ''}` };
    } catch (e) {
      row = { model, q: qi, error: String(e), ms: Date.now() - t0 };
    }
    results.push(row);
    console.log(`${model} q${qi} ${row.status ?? ''} ${row.ms}ms ${row.error ?? ''} ${(row.text || '').slice(0, 80).replace(/\n/g, ' ')}`);
    fs.writeFileSync(out, JSON.stringify(results, null, 2));
  }
}
