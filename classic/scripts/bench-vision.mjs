// Sends an image to the local /api/read-service with each vision model and prints the periods.
// Needs `wrangler dev` with ALLOW_MODEL_PARAM=1. Usage: node scripts/bench-vision.mjs <image> [model,...]
import fs from 'node:fs';

const [, , file, modelsArg = '@cf/google/gemma-4-26b-a4b-it,@cf/meta/llama-4-scout-17b-16e-instruct,@cf/mistralai/mistral-small-3.1-24b-instruct'] = process.argv;
const ext = file.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
const image = `data:image/${ext};base64,${fs.readFileSync(file).toString('base64')}`;
for (const model of modelsArg.split(',')) {
  const t0 = Date.now();
  const res = await fetch('http://127.0.0.1:8787/api/read-service', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image, model }),
  });
  const data = await res.json().catch(() => ({}));
  console.log(`\n### ${model} ${res.status} ${Date.now() - t0}ms ${data.error || ''} ${data.detail || ''}`);
  for (const p of data.periods || []) console.log(`  ${p.from} → ${p.to}  days=${p.days}  tzav8=${p.tzav8}`);
  if (data.totalDays) console.log(`  total=${data.totalDays}`);
}
