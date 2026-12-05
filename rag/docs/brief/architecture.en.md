# Diskit – an AI agent for IDF reservists' rights
## Architecture overview

**Live:** zchuyot-miluim.pages.dev · **Infrastructure:** Cloudflare Workers, fully serverless · **Cost:** ₪0 a month · **Current as of:** December 2026 · [עברית](architecture.he.md)

> **In short:** I built a Hebrew AI agent that tells IDF reservists what they are entitled to and what to do about it. It answers only from official sources, with a citation for every claim. It runs a short eligibility check, one question at a time, and ends with a personal work plan. It also reads a photographed form 3010, after the personal details on it are blacked out on the device itself.
>
> **The principle everything rests on:** the model handles language; code handles facts. Eligibility, amounts and deadlines come from a rules engine – the model only words the answer and cites it.

| 36 rights in the engine | 1,185 source passages | 96% on the eval (48 questions) | 59 tests + CI | p50 4.5 s · p95 7.1 s |
|---|---|---|---|---|

## 1. Architecture

```mermaid
flowchart LR
  U["Browser<br/>chat · questionnaire<br/>3010: OCR + redaction<br/>on the device"]
  subgraph CF["Cloudflare – serverless"]
    direction LR
    P["Pages<br/>public address"]
    W["Worker<br/>API gateway<br/>limits · nightly cron"]
    DO["Durable Object<br/>per chat<br/>router · questionnaire<br/>agent · guard"]
    D1[("D1 + FTS5<br/>passages · rights")]
    VZ[("Vectorize<br/>bge-m3 · 1,024 dims")]
    WAI["Workers AI<br/>embeddings · vision<br/>fallback LLMs"]
  end
  LLM["Gemini 3.5 Flash-Lite<br/>Groq gpt-oss-120b"]
  SRC["Official sources<br/>BTL · Kol Zchut · IDF"]
  U -->|"HTTPS · SSE"| P --> W --> DO
  DO --> D1
  DO --> VZ
  DO --> WAI
  DO --> LLM
  W -.->|"weekly crawl"| SRC
```

| Component | Role | Why I chose it |
|---|---|---|
| **Browser** | Right-to-left Hebrew chat, answer buttons, PDF reading and OCR of form 3010 | The document is redacted before anything leaves the device |
| **Worker** | The API gateway: routing, input checks, usage limits, nightly cron | Serverless – nothing to maintain, and free |
| **Durable Object** | One instance per chat: memory, profile, questionnaire, agent and guard | Consistent state per chat, and resuming a dropped stream without duplicates |
| **D1 + Vectorize** | Source passages, a keyword index (FTS5) and a vector index | Hybrid search on one platform |
| **Model providers** | Gemini and Groq by API; Workers AI for fallback, embeddings and vision | A free chain with automatic fallback |

## 2. The path of a message

1. **Routing in code:** an answer to a questionnaire question – a button, a number in words, even a typo – is parsed in code, so the questionnaire never waits for a model.
2. **Retrieval before the model (prefetch):** for a free question the search runs before the model is called. The model gets the passages up front, which saves a tool round.
3. **The agent loop:** the model words an answer from the tool results and can ask for more tools, up to 5 steps.
4. **Guard:** a citation of a source that was not returned is removed. A ₪ amount that is not in the tool results is flagged. An answer with no source gets "not sure" and a referral to the 1111 call center.
5. **Streaming:** the answer goes out as SSE; if the connection drops, the server returns the stored answer.

```mermaid
flowchart TB
  M["User message<br/>IDs and phone numbers masked"] --> R{"Router – code"}
  R -->|"answer to a pending question"| Q["Questionnaire engine<br/>parsed in code · no LLM"]
  Q --> PL["Rules engine → personal work plan<br/>eligibility and amounts in code"]
  R -->|"free question"| PF["Prefetch: hybrid search<br/>BM25 + vectors → RRF"]
  PF --> L["Agent loop – LLM<br/>up to 5 steps · 3 tool calls per step"]
  L <-->|"tool calls"| T["5 tools"]
  L --> G["Guard<br/>citations · unbacked amounts · not sure"]
  G --> S["SSE stream to the browser"]
  PL --> S
```

## 3. Models

| Role | Model | Notes |
|---|---|---|
| **Main model** | Gemini 3.5 Flash-Lite | 96% on the eval, good Hebrew and tool calling, low reasoning effort |
| **Fallback 1** | gpt-oss-120b (Groq) | Fast (1.9 s), limited daily quota |
| **Fallbacks 2–3** | Gemma 4 26B, Mistral Small 3.1 (Workers AI) | Always available, on the same platform |
| **Embeddings** | bge-m3 (Workers AI) | Multilingual, 1,024 dimensions, good at Hebrew |
| **Vision (form 3010)** | Gemma 4 → Llama 4 Scout → Mistral Small | Reads the table into JSON; the reading is checked against the day total |

**Chain and fallback:** when a model is overloaded, blocked, stalled for 20 seconds or returns a cut-off answer, the agent moves to the next one automatically. I set the order by evaluation, not by feel: gpt-oss scored 75% before the fixes, Gemini 96%.

## 4. Tools

| Tool | What it does | Where the answer comes from |
|---|---|---|
| `search_sources` | Hybrid search of the official sources; returns numbered passages to cite | D1 + Vectorize |
| `check_eligibility` | Which rights apply and how much, from anonymous details | The rules engine |
| `deadlines` | Filing and payment deadlines: what is urgent and how many days are left | The rules engine |
| `prepare_form` | Prepares an official form field by field: what to pick, what to write, what to attach | The rights base |
| `read_document` | Returns what was read from the uploaded document: service periods and days | Reading of form 3010 |

All tools are **read-only**, and none takes an action on the user's behalf. So prompt injection can at most spoil the wording – it cannot change an amount or trigger an action.

## 5. Capabilities (skills)

| Capability | How it is built |
|---|---|
| **Free question** | RAG: hybrid search, an answer with citations, and the guard. Also answers "how much do I get" through the rules engine |
| **Eligibility check and work plan** | A short questionnaire – 10 of 22 possible questions, one at a time, no model. It ends in a personal plan: rights, amounts, deadlines and steps |
| **Reading form 3010** | A PDF is read in the browser. A photo goes through OCR (Tesseract) and redaction on the device, then a vision model. The day count itself is done in code |
| **Forms and deadlines** | Guided form filling, and a reminder of what is urgent |

## 6. RAG architecture

- **Knowledge base:** 133 pages from three official sites, plus a rights base I wrote – 1,185 passages in all.
- **Crawler:** an allowlist, weekly per page, 10 s between requests; a declared bot that respects robots.txt and stops on any refusal.
- **Chunking:** by headings, about 900 characters per passage with a one-line overlap. Each passage keeps its URL, title, date and topic.
- **Hybrid search:** 20 BM25 results (FTS5, with Hebrew prefix stripping) plus 20 vector results, fused with RRF (k=60). This matters in Hebrew: exact terms like "Tzav 8" are found even when vector search misses them.
- **Passage selection:** 5 passages per question, at most 2 per page, each with a source number the model cites.

## 7. Safety, privacy and reliability

| Area | How I handled it |
|---|---|
| **Hallucination** | Amounts and eligibility are computed in code. The guard flags an unbacked amount; with no source the answer is "not sure" |
| **Personal details** | ID numbers, phones, bank accounts and emails are masked before any model. Form 3010 is redacted in the browser and shown for approval; the image is never stored |
| **Retention** | No sign-up. A chat is deleted after 24 hours. The logs record how an answer was built, never what was asked |
| **Page security** | CSP, SRI on CDN libraries, and usage limits per address and per chat |
| **Reliability** | A chain of 4 models, cut-off detection, and stream resume. The questionnaire keeps working even when every model is down |

## 8. Quality and measurement

- **An eval set I built:** 48 questions in 9 categories. Each is scored on three measures: correct content, a citation of the right source, and the right behaviour (declining, "not sure", no ID numbers). The main model scores 96%.
- **CI with a quality gate:** 59 unit tests run on every change. On a push to main, a local Worker answers a 16-question sample, and the run fails below 85%.
- **A real example:** one run dropped to 88% with no code change. I traced it to the model stopping mid-word while reporting a normal finish. I added detection and a test, and the next run passed at 100%.
- **Monitoring:** a JSON line per answer: model, time, steps, tools, fallbacks, tokens and sources.

## 9. Key decisions

| Decision | Why | Trade-off |
|---|---|---|
| Eligibility and amounts in code, not in the model | Accurate, testable, and robust to injection | Every policy change needs a code update and a test |
| RAG rather than fine-tuning | The information changes every month, and every claim needs a source | Depends on retrieval quality |
| My own agent loop, no framework | Full control of the chain, the guard and the stream | More code to maintain |
| Search before the model (prefetch) | Saves a round and shortens response time | Input tokens even when not needed |
| Free models with a fallback chain | ₪0, and available even when a provider fails | Quotas the providers can change |

**At a larger scale I would add:** a staging environment and a separate development database, alerts and an SLO, a paid model (about $1.8 per 1,000 questions), and a dedicated eval set for document redaction.

## 10. Tech stack

| Area | Technologies |
|---|---|
| **Platform and data** | JavaScript (ES modules) on Cloudflare Workers · Durable Objects, D1 (SQLite + FTS5), Vectorize |
| **AI and browser** | Gemini API, Groq, Workers AI · pdf.js, mammoth and Tesseract.js in the browser, no framework |
| **Quality and docs** | node:test, my own eval set, GitHub Actions · Markdown and Mermaid |
