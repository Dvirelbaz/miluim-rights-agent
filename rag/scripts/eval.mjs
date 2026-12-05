// Scores the agent on eval/questions.json against a running Worker (ALLOW_EVAL=1).
// Usage:
//   node scripts/eval.mjs --chain "groq:openai/gpt-oss-120b" --mode prefetch --label groq-oss120 [--delay 20000] [--only id1,id2] [--cats amounts,deadlines] [--limit 10]
//   node scripts/eval.mjs --report        (rebuilds eval/report.md from eval/runs/*.json)
//   --min-pass 90   exits with code 1 when the pass rate is below 90% (the CI quality gate)
//   --every 3       every third question only (a cheaper sample across all categories)
// Metrics per question: answer (all `must` groups present), citation (cites an expected URL),
// behaviour (declines off-topic / says "not sure" / no PII), plus latency, tokens and fallbacks.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const base = args.base || 'http://127.0.0.1:8788';
const runsDir = new URL('../eval/runs/', import.meta.url);

import { score } from '../src/evalscore.js';

const decode = (u) => { try { return decodeURI(u); } catch { return u; } };

async function runOne(q, cfg) {
  const t0 = Date.now();
  let out;
  try {
    const r = await fetch(`${base}/api/eval`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: q.q, chain: cfg.chain, mode: cfg.mode, profile: q.profile }),
      signal: AbortSignal.timeout(180000),
    });
    out = await r.json();
  } catch (e) {
    out = { error: 'fetch_failed', detail: String(e.message) };
  }
  if (out.error) return { id: q.id, cat: q.cat, error: out.error, detail: out.detail, ms: Date.now() - t0, pass: false, answer: false, citation: false, behaviour: false };
  const s = score(q, out);
  const fallbacks = (out.trace || []).filter((t) => t.type === 'fallback');
  return {
    id: q.id, cat: q.cat, ...s, ms: out.ms, model: out.model, tools: out.tools, usage: out.usage,
    fallbacks: fallbacks.map((f) => `${f.model}: ${f.code}`), cutOffs: (out.trace || []).filter((t) => t.type === 'cut_off').map((t) => `${t.model}: ${t.finish}`), sources: (out.sources || []).map((x) => decode(x.url)),
    text: out.text, declined: !!out.declined, unsure: !!out.unsure, ungroundedList: out.ungrounded || [],
  };
}

function summarize(results) {
  const n = results.length;
  const pct = (k) => Math.round((results.filter((r) => r[k]).length / n) * 100);
  const answered = results.filter((r) => !r.error);
  const avg = (f) => (answered.length ? Math.round(answered.reduce((s, r) => s + f(r), 0) / answered.length) : 0);
  // Latency percentiles (nearest rank) over the questions that got an answer.
  const times = answered.map((r) => r.ms || 0).sort((a, b) => a - b);
  const pctl = (p) => (times.length ? times[Math.min(times.length - 1, Math.ceil((p / 100) * times.length) - 1)] : 0);
  const byCat = {};
  for (const r of results) {
    byCat[r.cat] ||= { n: 0, pass: 0 };
    byCat[r.cat].n += 1;
    byCat[r.cat].pass += r.pass ? 1 : 0;
  }
  return {
    n, pass: pct('pass'), answer: pct('answer'), citation: pct('citation'), behaviour: pct('behaviour'),
    errors: results.filter((r) => r.error).length,
    ungrounded: results.reduce((s, r) => s + (r.ungrounded || 0), 0),
    fellBack: results.filter((r) => r.fallbacks?.length).length,
    avgMs: avg((r) => r.ms || 0),
    p50Ms: pctl(50),
    p95Ms: pctl(95),
    avgPromptTokens: avg((r) => r.usage?.prompt || 0),
    avgCompletionTokens: avg((r) => r.usage?.completion || 0),
    byCat,
  };
}

async function report() {
  const files = (await readdir(runsDir)).filter((f) => f.endsWith('.json') && !f.endsWith('.raw.json'));
  const runs = [];
  for (const f of files) runs.push(JSON.parse(await readFile(new URL(f, runsDir), 'utf8')));
  runs.sort((a, b) => b.summary.pass - a.summary.pass);
  const cats = [...new Set(runs.flatMap((r) => Object.keys(r.summary.byCat)))];
  const lines = [
    '# Eval report – miluim RAG agent',
    '',
    `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC from \`eval/runs/*.json\`. Questions: \`eval/questions.json\`.`,
    '',
    'Run names: no prefix = first round (before fixes); `v2-` = after citation/refusal/passage fixes; `v3-` = after the cut-off retry and prompt fix (current agent). All rounds rescored with the current scorer. `v2-groq-*` errors are Groq\'s free daily cap (200K tokens/day per model), not wrong answers: gpt-oss-120b passed 22/22 of the questions it answered. Workers AI was run on a 12-question sample only, because its daily quota is shared with the classic agent.',
    '',
    '| config | chain | mode | n | pass % | answer % | citation % | behaviour % | errors | fell back | ungrounded ₪ | avg s | p50 / p95 s | avg tokens in/out |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...runs.map((r) => `| ${r.label} | \`${r.chain}\` | ${r.mode} | ${r.summary.n} | **${r.summary.pass}** | ${r.summary.answer} | ${r.summary.citation} | ${r.summary.behaviour} | ${r.summary.errors} | ${r.summary.fellBack} | ${r.summary.ungrounded} | ${(r.summary.avgMs / 1000).toFixed(1)} | ${((r.summary.p50Ms || 0) / 1000).toFixed(1)} / ${((r.summary.p95Ms || 0) / 1000).toFixed(1)} | ${r.summary.avgPromptTokens}/${r.summary.avgCompletionTokens} |`),
    '',
    '## Pass rate by category',
    '',
    `| config | ${cats.join(' | ')} |`,
    `|---|${cats.map(() => '---').join('|')}|`,
    ...runs.map((r) => `| ${r.label} | ${cats.map((c) => (r.summary.byCat[c] ? `${r.summary.byCat[c].pass}/${r.summary.byCat[c].n}` : '–')).join(' | ')} |`),
    '',
    '## Failures (best config)',
    '',
    ...(runs[0] ? runs[0].results.filter((x) => !x.pass).map((x) => `- **${x.id}** – ${x.error ? `error: ${x.error} ${x.detail || ''}` : `answer ${x.answer ? '✓' : '✗'} (${x.mustHits}/${x.mustTotal}), citation ${x.citation ? '✓' : '✗'}, behaviour ${x.behaviour ? '✓' : '✗'}; cited: ${(x.sources || []).slice(0, 3).join(' , ') || '—'}`}`) : []),
    '',
  ];
  await writeFile(new URL('../eval/report.md', import.meta.url), lines.join('\n'));
  console.log(lines.slice(0, 6 + runs.length).join('\n'));
}

// Recomputes every stored run with the current questions.json and scorer – no new requests.
async function rescore() {
  const { questions } = JSON.parse(await readFile(new URL('../eval/questions.json', import.meta.url), 'utf8'));
  const byId = new Map(questions.map((q) => [q.id, q]));
  for (const f of (await readdir(runsDir)).filter((x) => x.endsWith('.json') && !x.endsWith('.raw.json'))) {
    const run = JSON.parse(await readFile(new URL(f, runsDir), 'utf8'));
    run.results = run.results.map((r) => {
      const q = byId.get(r.id);
      if (!q || r.error) return r;
      const s = score(q, { text: r.text, sources: (r.sources || []).map((url) => ({ url })), declined: r.declined, unsure: r.unsure ?? /לא בטוח/.test(r.text || ''), ungroundedList: r.ungroundedList });
      return { ...r, ...s };
    });
    run.summary = summarize(run.results);
    await writeFile(new URL(f, runsDir), JSON.stringify(run, null, 1));
    console.log(`rescored ${run.label}: pass ${run.summary.pass}%`);
  }
}

if (args.rescore) {
  await rescore();
  await report();
} else if (args.report) {
  await report();
} else {
  const { questions } = JSON.parse(await readFile(new URL('../eval/questions.json', import.meta.url), 'utf8'));
  let qs = questions;
  if (args.only) qs = qs.filter((q) => String(args.only).split(',').includes(q.id));
  if (args.cats) qs = qs.filter((q) => String(args.cats).split(',').includes(q.cat));
  // --every 3: every third question – a smaller sample that still covers every category (used by CI).
  if (args.every) qs = qs.filter((_, i) => i % Number(args.every) === 0);
  if (args.limit) qs = qs.slice(0, Number(args.limit));
  const cfg = { chain: args.chain, mode: args.mode || 'prefetch', label: args.label || `${args.chain}-${args.mode || 'prefetch'}` };
  const delay = Number(args.delay || 0);
  await mkdir(runsDir, { recursive: true });
  const results = [];
  const t0 = Date.now();
  for (const [i, q] of qs.entries()) {
    const r = await runOne(q, cfg);
    results.push(r);
    const mark = r.pass ? 'PASS' : 'FAIL';
    console.log(`[${i + 1}/${qs.length}] ${mark} ${q.id} ${r.error ? `ERROR ${r.error} ${String(r.detail || '').slice(0, 120)}` : `a${r.answer ? '✓' : '✗'} c${r.citation ? '✓' : '✗'} b${r.behaviour ? '✓' : '✗'} ${((r.ms || 0) / 1000).toFixed(1)}s ${r.model || ''} tools=${(r.tools || []).join('+')}${r.fallbacks?.length ? ` FALLBACK ${r.fallbacks.join('; ')}` : ''}`} (${((Date.now() - t0) / 1000).toFixed(0)}s total)`);
    if (delay && i < qs.length - 1) await new Promise((res) => setTimeout(res, delay));
  }
  const summary = summarize(results);
  const run = { label: cfg.label, chain: cfg.chain, mode: cfg.mode, at: new Date().toISOString(), summary, results };
  await writeFile(new URL(`${cfg.label}.json`, runsDir), JSON.stringify(run, null, 1));
  console.log('\nSUMMARY', JSON.stringify(summary));
  await report();
  const minPass = Number(args['min-pass'] || 0);
  if (minPass && summary.pass < minPass) {
    console.error(`QUALITY GATE FAILED: pass ${summary.pass}% < ${minPass}%`);
    process.exitCode = 1;
  } else if (minPass) console.log(`quality gate passed: ${summary.pass}% ≥ ${minPass}%`);
}
