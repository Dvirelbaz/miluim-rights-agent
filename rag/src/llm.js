// Model providers behind one interface: chat(messages, tools) → { text, toolCalls, usage }.
// External providers speak the OpenAI chat-completions format; Workers AI is the free fallback.
// A "model spec" is "provider:model", e.g. "groq:openai/gpt-oss-120b" or "workers:@cf/google/gemma-4-26b-a4b-it".

export const PROVIDERS = {
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', key: 'GROQ_API_KEY' },
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: 'GEMINI_API_KEY' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', key: 'OPENROUTER_API_KEY' },
};

export const DEFAULT_CHAIN = 'gemini:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b,workers:@cf/google/gemma-4-26b-a4b-it,workers:@cf/mistralai/mistral-small-3.1-24b-instruct';

export function parseSpec(spec) {
  const i = spec.indexOf(':');
  return { provider: spec.slice(0, i), model: spec.slice(i + 1), spec };
}

// Specs from the env chain whose provider is usable (key present / AI binding bound).
export function availableChain(env, chain = env.MODEL_CHAIN || DEFAULT_CHAIN) {
  return chain.split(',').map((s) => s.trim()).filter(Boolean).map(parseSpec)
    .filter((m) => (m.provider === 'workers' ? !!env.AI : !!env[PROVIDERS[m.provider]?.key]));
}

export class RateLimited extends Error {
  constructor(msg, retryAfter) { super(msg); this.code = 'rate_limited'; this.retryAfter = retryAfter; }
}

// ───────── OpenAI-compatible (Groq, Gemini, OpenRouter), streaming ─────────

// Gemini 3 requires the thought signature it returned on a function call to come back exactly as
// received. Calls the app ran itself (the pre-steps: search, eligibility, deadlines) never had one;
// for those Google documents a dummy value that skips validation ("function calls … executed
// deterministically by the client"): https://ai.google.dev/gemini-api/docs/thought-signatures
const DUMMY_SIGNATURE = 'skip_thought_signature_validator';
function withThoughtSignatures(messages) {
  return messages.map((msg) => {
    if (msg.role !== 'assistant' || !msg.tool_calls?.length) return msg;
    const calls = msg.tool_calls.map((c, i) => (i === 0 && !c.extra_content?.google?.thought_signature
      ? { ...c, extra_content: { google: { thought_signature: DUMMY_SIGNATURE } } }
      : c));
    return { ...msg, tool_calls: calls };
  });
}
// Other providers don't know the field.
const stripExtra = (messages) => messages.map((msg) => (msg.tool_calls ? { ...msg, tool_calls: msg.tool_calls.map(({ extra_content, ...c }) => c) } : msg));

async function chatOpenAI(env, m, { messages, tools, onDelta, maxTokens = 1400, temperature = 0.2, signal }) {
  const p = PROVIDERS[m.provider];
  // Gemini 3 spends part of the budget thinking (answers were cut off at 1,400); Groq's free tier
  // counts max_tokens toward its 8K tokens-per-minute request size, so it gets less.
  const budget = m.provider === 'gemini' ? 3000 : m.provider === 'groq' ? 1000 : maxTokens;
  const body = {
    model: m.model,
    messages: m.provider === 'gemini' ? withThoughtSignatures(messages) : stripExtra(messages),
    temperature,
    max_tokens: budget,
    stream: true,
    ...(tools?.length ? { tools, tool_choice: 'auto' } : {}),
    ...(m.provider === 'groq' && /gpt-oss/.test(m.model) ? { reasoning_effort: 'low' } : {}),
    ...(m.provider === 'gemini' ? { reasoning_effort: 'low' } : {}),
    stream_options: { include_usage: true },
  };
  const r = await fetch(p.url, {
    method: 'POST',
    headers: { authorization: `Bearer ${env[p.key]}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (r.status === 429 || r.status === 503) throw new RateLimited(`${m.spec} ${r.status}: ${(await r.text()).slice(0, 200)}`, r.headers.get('retry-after'));
  if (!r.ok) throw new Error(`${m.spec} HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);

  let text = '';
  const calls = [];
  let usage = null;
  let finishReason = null;
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    // A stream that stops sending mid-answer (the model hangs) is abandoned after STALL_MS, so the
    // chain falls back to the next model instead of leaving the answer stuck half-written.
    let timer;
    const stalled = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('stream stalled')), STALL_MS); });
    let chunk;
    try { chunk = await Promise.race([reader.read(), stalled]); } catch (e) { reader.cancel().catch(() => {}); throw e; } finally { clearTimeout(timer); }
    const { value, done } = chunk;
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let j;
      try { j = JSON.parse(data); } catch { continue; }
      if (j.error) throw new Error(`${m.spec}: ${JSON.stringify(j.error).slice(0, 300)}`);
      if (j.usage) usage = j.usage;
      if (j.x_groq?.usage) usage = j.x_groq.usage;
      if (j.choices?.[0]?.finish_reason) finishReason = j.choices[0].finish_reason;
      const d = j.choices?.[0]?.delta;
      if (!d) continue;
      if (typeof d.content === 'string' && d.content) {
        text += d.content;
        onDelta?.(d.content);
      }
      for (const tc of d.tool_calls || []) {
        const idx = tc.index ?? calls.length;
        calls[idx] ||= { id: tc.id || `call_${idx}`, name: '', arguments: '' };
        if (tc.extra_content) calls[idx].extra_content = tc.extra_content; // Gemini 3 thought signature
        if (tc.id) calls[idx].id = tc.id;
        if (tc.function?.name) calls[idx].name += tc.function.name;
        if (tc.function?.arguments) calls[idx].arguments += tc.function.arguments;
      }
    }
  }
  return { text, toolCalls: calls.filter(Boolean).map(parseCall), usage, model: m.spec, finishReason };
}

function parseCall(c) {
  let args = c.arguments;
  if (typeof args === 'string') {
    try { args = args.trim() ? JSON.parse(args) : {}; } catch { args = { _raw: args }; }
  }
  return { id: c.id || `call_${Math.random().toString(36).slice(2, 9)}`, name: c.name, args: args || {}, ...(c.extra_content ? { extra_content: c.extra_content } : {}) };
}

// ───────── Workers AI ─────────

// Reasoning models spend their budget thinking unless told not to.
const isReasoning = (model) => /gemma-4|qwen3|nemotron|glm|deepseek/.test(model);

// Workers AI chat messages: tool results as role "tool" work for the function-calling models,
// but some only accept string content.
function workersMessages(messages) {
  return messages.map((msg) => {
    if (msg.role === 'assistant' && msg.tool_calls) {
      return { role: 'assistant', content: msg.content || '', tool_calls: msg.tool_calls };
    }
    return { ...msg, content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content) };
  });
}

async function chatWorkers(env, m, { messages, tools, onDelta, maxTokens = 1400, temperature = 0.2 }) {
  const input = {
    messages: workersMessages(messages),
    max_tokens: isReasoning(m.model) ? maxTokens + 1500 : maxTokens,
    temperature,
    ...(tools?.length ? { tools } : {}),
    ...(isReasoning(m.model) ? { chat_template_kwargs: { enable_thinking: false } } : {}),
  };
  let r;
  try {
    r = await env.AI.run(m.model, input);
  } catch (e) {
    const msg = String(e?.message || e);
    if (/4006|neuron|allocation|quota|daily/i.test(msg)) throw Object.assign(new RateLimited(`${m.spec}: ${msg}`), { code: 'quota' });
    if (/3040|capacity|429|too many/i.test(msg)) throw new RateLimited(`${m.spec}: ${msg}`);
    throw new Error(`${m.spec}: ${msg.slice(0, 300)}`);
  }
  // Two response shapes: legacy { response, tool_calls:[{name, arguments}] } and OpenAI-style choices.
  const choice = r?.choices?.[0]?.message;
  let text = choice ? (choice.content || '') : (typeof r?.response === 'string' ? r.response : r?.response ? JSON.stringify(r.response) : '');
  const rawCalls = choice?.tool_calls || r?.tool_calls || [];
  const toolCalls = rawCalls.map((c) => parseCall({ id: c.id, name: c.function?.name || c.name, arguments: c.function?.arguments ?? c.arguments }));
  text = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (text && onDelta && !toolCalls.length) onDelta(text);
  return { text, toolCalls, usage: r?.usage || null, model: m.spec };
}

const STALL_MS = 20000;

// Is a text answer cut off? It is when the model stopped for an unusual reason (recitation / safety /
// length), when a streamed answer ended with no stop reason at all, when it is a word or two ("אני"),
// or when a short answer stops in the middle of a word – Gemini once ended "…לעצמאים ובעלי עס" after
// 18 tokens with no warning, and the guard then marked the whole answer "not sure".
export function isCutOff(out, streamed) {
  if (out.toolCalls.length) return false;
  const t = out.text.trim();
  if (!t) return false; // an empty answer is an error of its own
  if (t.length < 8) return true;
  if (streamed && !out.finishReason) return true;
  if (out.finishReason && !/^(stop|tool_calls|function_call|eos|end_turn)$/i.test(out.finishReason)) return true;
  return t.length < 80 && /\p{L}$/u.test(t);
}

// ───────── one call, with fallback down the chain ─────────

export async function chat(env, chain, opts, log = () => {}) {
  let lastErr;
  for (const m of chain) {
    try {
      let out;
      // An answer that stopped for an unusual reason (recitation / safety / length) is cut off
      // mid-sentence: try the same model once more, then fall back to the next one.
      for (let attempt = 0; attempt < 2; attempt++) {
        out = m.provider === 'workers' ? await chatWorkers(env, m, opts) : await chatOpenAI(env, m, attempt ? { ...opts, temperature: 0.5 } : opts);
        if (isCutOff(out, m.provider !== 'workers')) {
          log({ type: 'cut_off', model: m.spec, finish: out.finishReason, attempt });
          opts.onReset?.();
          out = null;
          continue;
        }
        break;
      }
      if (!out) throw new Error(`${m.spec}: answer cut off twice`);
      if (!out.text && !out.toolCalls.length) throw new Error(`${m.spec}: empty answer`);
      return out;
    } catch (e) {
      lastErr = e;
      log({ type: 'fallback', model: m.spec, error: String(e.message || e).slice(0, 200), code: e.code || 'error' });
      // Text already streamed from a failed model is discarded by the caller (it sends a reset).
      opts.onReset?.();
    }
  }
  throw lastErr || new Error('no model available');
}
