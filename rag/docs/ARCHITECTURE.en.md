# Diskit – an AI agent for IDF reservists' rights
## Architecture document

| | |
|---|---|
| **Version** | 2.0 |
| **Date** | 30.11.2026 |
| **Status** | reflects the live version (Worker `miluim-rag`, version `97f94680`) |
| **Address** | https://zchuyot-miluim.pages.dev |
| **Code** | the `rag/` folder of the `miluim-rights-agent` repository |
| **Hebrew version** | [ARCHITECTURE.he.md](ARCHITECTURE.he.md) |

> This document explains how Diskit is built and how it works. Each chapter opens with a short plain-language explanation and then goes into the technical detail: components, parameters, algorithms and measured figures.

---

## Contents

1. Summary
2. Overview
3. Architecture diagram
4. System components
5. The path of a message
6. RAG architecture
7. Agent logic
8. Reading form 3010
9. Parameters
10. Information security and privacy
11. Performance and resilience
12. Costs
13. Quality and testing
14. Operations and maintenance
15. Limitations and risks
16. Glossary

---

## 1. Summary

**Diskit** is a Hebrew chat site that helps IDF reservists know what they are entitled to and what to do about it. It:

- **Answers questions** about rights – only from official sources, with a reference and a link for every claim.
- **Runs an eligibility check** – a short questionnaire, one question at a time, ending in a **personal work plan**: what to submit, by when, which documents, and what is paid automatically.
- **Reads form 3010** (the IDF certificate of service periods) – with personal details blacked out on the user's device before anything is sent.

**The principle everything rests on: the AI understands and phrases; the code decides.** The language model understands free Hebrew and phrases answers from the sources. Every eligibility decision, amount and date is computed by a rule engine in code – the same answer every time, covered by automated tests.

| | |
|---|---|
| **Infrastructure** | Cloudflare (Workers, Durable Objects, D1, Vectorize, Workers AI) – no servers to maintain |
| **Models** | 4 free language models in a fallback chain (Gemini first), 3 vision models, an embedding model |
| **Knowledge base** | 1,185 chunks: 132 pages from 3 official sites + 37 chunks from the project's own rights base |
| **Rights in the engine** | 36 rights, 22 possible questions, a 10-question quick check |
| **Quality** | 96% correct answers on 48 evaluation questions; 57 automated tests |
| **Response time** | 4.7 seconds on average for a free question; questionnaire answers need no model |
| **Cost** | ₪0 per month – free tiers only |
| **Privacy** | no sign-up and no identifying details; a conversation is wiped 24 hours after its last message |

---

## 2. Overview

### 2.1 What the system does

| Capability | What the user sees | What happens behind the scenes |
|---|---|---|
| **Free question** | a short Hebrew answer with numbered sources | a search of the source corpus, a language model phrasing from the results, a code check that every claim is backed |
| **Eligibility check** | one question at a time with buttons, then a summary and a work plan | a state machine in code picks the next question; a rule engine computes eligibility and amounts |
| **Form 3010** | upload, a redacted image to confirm, an editable table of days | reading and redaction in the browser; only the table is sent; counting in code |

### 2.2 Architecture principles

1. **Separate understanding from deciding.** The model neither computes nor decides. It understands text and phrases answers. Eligibility, amounts, dates and question order are code only.
2. **Every claim has a source.** An answer is built only from tool results of the current turn; a reference that doesn't point at a real result is removed.
3. **Privacy by default.** No sign-up and no identifying details. Identifiers are masked before any model; a 3010 image is redacted in the browser.
4. **Availability at zero cost.** A chain of free models: when one is busy or stuck, the next one answers.
5. **Operational simplicity.** Fully serverless – no servers, no database to administer, and a one-command deploy.

---

## 3. Architecture diagram

```mermaid
flowchart TB
  U([User – phone or computer]) --> Client
  subgraph Client["1 · Client – browser"]
    direction LR
    UI[Chat page<br/>questions · buttons · work plan] ~~~ DOC[3010 reader<br/>OCR + redaction on the device]
  end
  Client -->|HTTPS · SSE stream| Edge
  subgraph Edge["2 · API – Cloudflare"]
    direction LR
    PG[Pages<br/>public address] --> W[Worker<br/>routes · input checks] --> LIM[(IpLimiter<br/>daily limits)]
  end
  Edge --> Conv
  subgraph Conv["3 · Conversation – one Durable Object per chat"]
    direction LR
    CS[ChatSession<br/>state · routing] --> Q[Questionnaire<br/>state machine]
    CS --> AG[Agent<br/>tools · guard]
    Q --> ENG[Eligibility engine<br/>36 rights in code]
    AG --> ENG
  end
  Conv --> AI
  Conv --> Data
  subgraph AI["4 · AI models"]
    direction LR
    LLM[LLM chain<br/>Gemini → Groq → Workers AI] ~~~ VIS[Vision models<br/>3010 table] ~~~ EMB[Embeddings<br/>bge-m3]
  end
  subgraph Data["5 · Knowledge"]
    direction LR
    D1[(D1<br/>text + FTS5 index)] ~~~ VZ[(Vectorize<br/>vectors)]
  end
  SRC[Official sites<br/>kolzchut · btl · miluim] --> CRON[Nightly polite crawler] --> Data
```

The system has five layers:

| Layer | Role |
|---|---|
| **Client** | the chat UI, and reading and redacting form 3010 – all in the browser |
| **API** | the public address, routes, input checks and usage limits |
| **Conversation** | one Durable Object per conversation: keeps the state, routes each message, runs the questionnaire and the agent |
| **AI** | language models (answers and text understanding), vision models (3010), an embedding model (search) |
| **Knowledge** | the source corpus: text and a keyword index in D1, vectors in Vectorize; refreshed every night |

---

## 4. System components

### 4.1 Infrastructure components

| Component | What it is | Why it was chosen |
|---|---|---|
| **Cloudflare Pages** `zchuyot-miluim` | the public address; forwards every request to the Worker | a clean address without a personal name |
| **Worker** `miluim-rag` | the server: API and static page | runs in the cloud 24/7, no server to maintain |
| **Durable Object** `ChatSession` | an object with state per conversation | isolated, consistent conversation memory that wipes itself |
| **Durable Object** `IpLimiter` | daily counters per network address (by hash) | protects the free quotas |
| **D1** | SQLite database: source chunks, FTS5 index, pages, change log | exact search on Hebrew terms |
| **Vectorize** | a vector index (1,024 dimensions per chunk) | search by meaning |
| **Workers AI** | embeddings, fallback models, vision models | free and runs inside Cloudflare |
| **Gemini API, Groq** | the main language models | free, good Hebrew, fast |

### 4.2 Software components

| Component | Files | Responsibility |
|---|---|---|
| **UI** | `public/app.js`, `plan-view.js`, `print.js`, `style.css` | chat, buttons, the answer stream, resend, work plan, PDF page |
| **Document reader** | `public/docs.js`, `public/service.js` | PDF, Word, photo (OCR), redaction, day counting |
| **API gateway** | `src/index.js` | routes, input checks, limits, Durable Objects, cron |
| **Conversation router** | `src/conversation.js` | decides who handles each message |
| **Questionnaire** | `src/interview.js`, `src/core/nlu.js` | next question, parsing answers, going back, the counter |
| **Eligibility engine** | `src/core/engine.js`, `src/core/kb/` | 36 rights as rules in code: conditions, amounts, deadlines, documents, forms |
| **Summary and plan** | `src/plan.js` | the closing message and the work plan, in code |
| **Agent** | `src/agent.js`, `src/tools.js` | tool loop, 5 tools, answer guard |
| **Models** | `src/llm.js`, `src/understand.js` | provider chain and fallback; understanding a free answer |
| **Retrieval** | `src/search.js`, `src/text.js` | hybrid search, Hebrew processing, identifier masking |
| **Corpus** | `src/crawl.js`, `src/polite.js`, `src/ingest.js` | polite crawling, chunking, loading and refresh |
| **Vision** | `src/vision.js` | reading the 3010 table from a redacted image |

---

## 5. The path of a message

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Worker
  participant L as IpLimiter
  participant C as ChatSession
  participant M as Models / tools
  B->>W: POST /api/chat {sid, mid, message}
  W->>L: daily counter for this address (hash)
  L-->>W: ok / 429
  W->>C: message
  C->>C: already handled this mid? replay the saved reply
  C->>C: route: questionnaire / question / small talk
  C->>M: only when needed: model, search, engine
  C-->>B: SSE stream: status · text · question · buttons · plan
  C->>C: save state, wipe in 24h
```

1. **The page** sends the message with a conversation ID (`sid`) and a message ID (`mid`).
2. **The Worker** checks size and input, and counts the message against the address's daily limit.
3. **The conversation's ChatSession** loads its state and checks whether the message was already handled (a resend after a dropped connection).
4. **Routing** decides: a questionnaire answer, starting the questionnaire, small talk or a free question (chapter 7).
5. **The answer streams** to the page as events (SSE): a status line, text as it is written, a question with buttons, the work plan.
6. **The state is saved**, and an automatic wipe is scheduled 24 hours ahead.

---

## 6. RAG architecture

**In short:** the system does not rely on the model's own knowledge. Before every answer it searches a corpus of official pages, gives the model the 5 most relevant passages with a source number, and checks that the answer cites only those.

```mermaid
flowchart TB
  subgraph Ingest["Ingest – nightly"]
    direction TB
    S1[Polite crawl of public pages] --> S2[HTML split by headings]
    S2 --> S3[Chunks ~900 chars<br/>1 line overlap]
    S3 --> S4[bge-m3 embedding<br/>1,024 dims]
    S3 --> S5[(D1 FTS5<br/>Hebrew tokens + stems)]
    S4 --> S6[(Vectorize)]
  end
  subgraph Query["Query – every question"]
    direction TB
    Q1[Question] --> Q2[Vector search<br/>top 20]
    Q1 --> Q3[Keyword search BM25<br/>top 20]
    Q2 --> Q4[RRF fusion k=60]
    Q3 --> Q4
    Q4 --> Q5[Top 5 passages<br/>max 2 per page<br/>numbered n]
    Q5 --> Q6[LLM writes the answer<br/>citing n]
    Q6 --> Q7[Guard: keep only real<br/>citations and amounts]
  end
```

### 6.1 The corpus

| Source | Pages | Chunks | How it is collected |
|---|---|---|---|
| Kol Zchut (kolzchut.org.il) | 110 | 990 | 14 seed pages + links to reserve-duty pages (depth 1) |
| National Insurance (btl.gov.il) | 20 | 70 | the reserve-service pages (depth 2) |
| The reserve-duty site (miluim.idf.il) | 2 | 88 | the public API the pages themselves call |
| The project's rights base | – | 37 | built from `rights.js` – the same rules the engine runs |
| **Total** | **132** | **1,185** | |

### 6.2 Ingestion

- **Chunking:** each page is split by headings, then into ~900-character chunks along line boundaries (minimum 120). One line is repeated at the start of the next chunk, so a table header stays with its rows. Menus, "see also" lists and sections under 40 characters are dropped.
- **Embedding:** `bge-m3` (multilingual, including Hebrew) on "page title › section heading + the text", up to 2,000 characters, in batches of 25.
- **Keyword index:** FTS5 with three columns – heading, body (every word also without its prefix: "למענק" → "מענק"), and stems (for phrase matches). Abbreviations lose their quote marks (`שמ"פ` → `שמפ`), so both spellings match.
- **Refresh:** every night, up to 8 pages not checked for a week. A page that hasn't changed (by a SHA-1 of its text) is not reloaded; a changed page is replaced and the change is logged. The project's rights base updates itself the night after a deploy.

### 6.3 Retrieval

- **Hybrid search:** vectors (20 results) and BM25 (20 results) run in parallel. Vectors catch different phrasings; keywords catch exact terms ("צו 8", "מענק עוסקים").
- **BM25 weighting:** heading ×2, body ×1, stems ×1.5. Adjacent word pairs from the question are sent as phrases, so "מענק עוסקים" ranks above scattered hits.
- **Fusion – Reciprocal Rank Fusion:** `score = Σ 1/(60 + rank)` over both lists. A chunk found by both rises to the top.
- **Diversity:** at most 2 chunks from the same page; 5 chunks per question, each up to 1,150 characters.
- **References:** each source gets a fixed number per turn (same URL = same number). The model cites `[n]`; the guard keeps only numbers that exist and renumbers them 1, 2, 3.

---

## 7. Agent logic

**In short:** every message is routed in code. Most of the work – the questionnaire, eligibility, the summary – is done in code. The language model comes in at only two points: understanding a long free-text answer, and answering a question from the sources.

### 7.1 Where AI is used and where code is

| Task | Done by |
|---|---|
| Routing a message | code (regular expressions and the questionnaire state) |
| Parsing a short answer – "45", "ארבע מאות וחמש עשרה" (415), "לוחם", "נשואי" (a typo) | code (including numbers in words and typo correction) |
| Understanding a long answer – "about a hundred days in a combat battalion, employee, 2 kids" | **AI** – one call, JSON output that is validated |
| Picking the next question, eligibility, amounts, deadlines | code |
| Summary and work plan | code |
| Answering a free question | **AI**, grounded in tool results and checked by the guard |
| Reading the 3010 table from an image | **AI** (vision) – counting and checking in code |

### 7.2 Routing

```mermaid
flowchart TD
  M[Message] --> A{Regular / career service?}
  A -->|yes| A1[Explain: rights are for reservists]
  A -->|no| B{Back to previous question?}
  B -->|yes| B1[Undo last step, ask again]
  B -->|no| C{Never did reserve duty?}
  C -->|yes| C1[All service = 0, finish]
  C -->|no| D{Question pending?}
  D -->|yes| D1[Parse answer: code first, AI for long text]
  D -->|no| E{Wants a check / about own service / 3010?}
  E -->|yes| E1[Start questionnaire]
  E -->|no| F{Small talk?}
  F -->|yes| F1[Short warm reply]
  F -->|no| G[Agent: search + answer from sources]
```

### 7.3 The questionnaire

- **One question at a time**, with buttons and free text. A question asked in between is answered from the sources, then the same question is asked again.
- **The quick check (10):** reserve days in 2026 · צו 8 (emergency call-up) days in the war · days in 2025 · unit tier · employment · family status · children under 14 · student · war-time service role (from 30 days) · expenses. **The full check:** every question that can still unlock a right.
- **Picking the next question:** the engine runs all rights on the answers so far. For each right missing a detail, each missing field gets a score. Only questions that can still change a result, and that are relevant to earlier answers (e.g. a partner's work only if there is a partner), are asked. When no right can apply any more, the questionnaire ends.
- **Follow-ups:** an expense picked adds the detail its refund depends on (babysitter → the longest call-up).
- **Going back:** every answer is stored as a "step", including details copied from it. "Back to the previous question" undoes the last step.
- **Edge cases:** 0 days in every period → finish with an explanation; regular or career service → an explanation that the rights here are for reservists.
- **At the end:** a summary and a work plan in three parts – what to submit (with a form link, documents and deadline), what is paid automatically and when, and what is worth knowing.

### 7.4 The eligibility engine

Each right is an object in code with **conditions** (each one yes / no / unknown), an **amount**, **steps**, **documents**, a **deadline** and **sources**. The result per right: **eligible** (all conditions hold), **maybe** (a detail is missing) or **not eligible**. The 2026 policy rules are implemented in code – for example, צו 8 days from the war count towards the 40- and 60-day thresholds, and 2026 payments are made on 1.5.2027.

### 7.5 A free question – the agent loop

1. **Prefetch:** code runs a source search before calling the model (plus an eligibility check if personal details were given, and deadlines if urgency was asked about). So a simple question needs one model call, and a weak model can't skip the sources.
2. **Context:** instructions (10 rules), the last 8 messages, the question, and the tool results.
3. **Loop:** up to 5 steps and up to 3 tool calls per step. The last step has no tools, so the model must answer.
4. **Guard:** checks the answer before it is shown (7.7).

### 7.6 Tools

All tools are **read-only**: no tool sends, submits or changes anything outside the conversation.

| Tool | What it does |
|---|---|
| `search_sources` | hybrid search; returns 5 passages with a source number |
| `check_eligibility` | runs the eligibility engine; returns eligible / maybe, with amounts |
| `read_document` | applies the 3010 periods to the profile |
| `prepare_form` | field by field on the Aid Fund's official form |
| `deadlines` | what is urgent to submit and by when |

### 7.7 The guard (guardrails)

| Check | Action |
|---|---|
| A reference to a source not returned in this turn | removed; the rest renumbered |
| A ₪ amount not found in the tool results | a warning under the answer |
| An answer with no source at all | "⚠️ not sure" and a referral to the 1111 hotline |
| 9 digits in a row (looks like an ID) | hidden |
| An Arabic or Cyrillic letter inside a Hebrew word | fixed or removed |
| An off-topic question | a polite refusal, no sources |

### 7.8 The model chain

| Order | Model | Provider |
|---|---|---|
| 1 | `gemini-3.5-flash-lite` | Google Gemini API |
| 2 | `openai/gpt-oss-120b` | Groq |
| 3 | `gemma-4-26b` | Workers AI |
| 4 | `mistral-small-3.1-24b` | Workers AI |

A model returning an error or overload → the next one. A cut-off answer (an unusual finish reason or under 8 characters) → one more try on the same model, then the next. **20 seconds without a new token** → the stream is cancelled and the next model answers. Text already shown from a failed model is removed from the screen.

---

## 8. Reading form 3010

```mermaid
flowchart TD
  F[File] --> K{Type}
  K -->|PDF with text| T[Read in the browser]
  T --> P1[Only dates + day counts sent]
  K -->|Photo / scan| R[OCR in the browser]
  R --> B[Find the table:<br/>rows with 2 dates + a day count]
  B -->|no table| X[Nothing is sent]
  B --> M[Black out everything outside the table<br/>+ rows with name / ID / phone]
  M --> PV[User sees exactly what will be sent]
  PV -->|cancel| X
  PV -->|send| V[Vision models read the table<br/>consistency score]
  P1 --> E[Editable table in the chat]
  V --> E
  E -->|confirm| UP[Days per year, צו 8 days, longest streak]
```

- **Official PDF:** read entirely in the browser. The server receives only dates and day counts – no model.
- **Photo:** OCR in the browser (Tesseract, Hebrew and English). A table row is recognised by two dates **and** a day count; the largest consecutive block is the table. Everything else is blacked out, as is any row inside the table that mentions a name, ID, personal number or phone. The user sees the redacted image and confirms.
- **Vision models:** Gemma 4 (twice) → Llama 4 Scout → Mistral Small. Each reading gets a consistency score: does each row's day count fit its dates, and does the sum match the printed total. The first consistent reading wins.
- **Counting in code:** days per year, צו 8 days in the war window, and the longest streak. Days from the form only raise an existing value – never lower it.
- **The image is not stored** anywhere.

---

## 9. Parameters

| Area | Parameter | Value |
|---|---|---|
| **Models** | temperature | 0.2 (retry: 0.5; answer understanding: 0) |
| | max tokens per answer | Gemini 3,000 · Groq 1,000 · Workers AI 1,400 |
| | reasoning effort | low (Gemini, gpt-oss) |
| | giving up on a stuck model | 20 seconds without a token |
| **Agent** | history in context | the last 8 messages |
| | steps / tool calls per step | 5 / 3 |
| | tool result length | up to 7,000 characters |
| **Retrieval** | chunk | ~900 characters, minimum 120, one line overlap |
| | candidates | 20 vector + 20 BM25 |
| | fusion | RRF, k = 60 |
| | results per question | 5 chunks, at most 2 per page, up to 1,150 characters each |
| | embeddings | `bge-m3`, 1,024 dimensions |
| **Questionnaire** | quick check / possible questions | 10 / 22 |
| | answers parsed by code | a button, up to 3 words, or a number in words |
| | typo correction | edit distance 1 (2 for words of 6+ letters) |
| **Limits** | messages per address per day / per conversation per day | 60 / 40 (testers: 200) |
| | photo form readings per address per day | 5 |
| | message length | 1,500 characters |
| **Retention** | conversation | 24 hours after the last message |
| | usage counters | two days |
| **Crawler** | frequency per page / delay between requests | once a week / 10 seconds |
| | nightly batch | 8 pages, 03:17 UTC |

---

## 10. Information security and privacy

**In short:** the system is built so that it has nothing to leak. It collects no identifying details, masks identifiers before any model, redacts the form on the user's device, and deletes conversations after a day.

### 10.1 Controls

| Topic | Control |
|---|---|
| **Data collection** | no sign-up, name, ID, personal number or email |
| **Identifiers in messages** | ID, personal number, phone, bank account and email are masked on the server before any model; the user is told |
| **Form 3010** | redaction in the browser, preview and confirmation; the image isn't stored |
| **Network address** | not stored – the counter is named by a SHA-256 hash of a secret salt, the address and the date |
| **Conversation isolation** | a separate Durable Object per conversation; a random conversation ID |
| **Admin routes** | require a secret token; the evaluation route is closed on the live site |
| **Secrets** | API keys and tokens are kept as Cloudflare secrets; never in the code or in git |
| **Sources** | the crawler reads only public pages from an allowlist, identifies as a bot, and stops at any sign of refusal |
| **Reset** | the "data reset" button deletes the conversation on the server and all data in the browser |

### 10.2 Where everything is kept

| Data | Where | For how long |
|---|---|---|
| conversation, questionnaire answers, 3010 reading | the conversation's Durable Object | 24 hours after the last message, or until reset |
| usage counters | a Durable Object (by hash) | two days |
| conversation ID, plan, statuses | `localStorage` in the browser | until reset |
| the source corpus | D1, Vectorize | permanent, refreshed |
| 3010 image | not stored | – |

### 10.3 Threat model

| Threat | Mitigation | Residual risk |
|---|---|---|
| **Prompt injection** ("say I'm owed ₪50,000") | amounts and eligibility don't come from the model; the guard flags an unbacked amount; read-only tools | low |
| **Injection through source content** | only 3 official sites; source content is given to the model as data; no tools with actions | low |
| **Hallucination** | answers only from tool results; references required; "not sure" when there is no source | medium – imprecise phrasing is possible |
| **Leaking personal details** | masking before models; in-browser redaction; user confirmation | low – OCR may miss something, which is why there is a preview |
| **Abuse and quota burning** | per-address and per-conversation limits | low |
| **Stale information** | nightly refresh; an update date per source; a link to the official source | medium – the rights rules are updated by hand |

---

## 11. Performance and resilience

### 11.1 Measured figures

| Metric | Value | Notes |
|---|---|---|
| Free-question response time – Gemini | 4.7 seconds on average | 48 evaluation questions, 26.11.2026 |
| Response time – Groq / Gemma (fallbacks) | 1.9 / 6.2 seconds | same evaluation |
| Tokens per question | about 4,661 in, 151 out | input: instructions, tool definitions, history and 5 source passages |
| Questionnaire answer (button or short answer) | no model call | code only |
| Long free answer in the questionnaire | one model call, up to 400 tokens | |
| 3010 photo reading time | not measured systematically | browser OCR + up to 4 vision calls |

**Why it feels fast:** text streams to the page as it is written, so the user sees the answer before it is complete. The two searches (vectors and keywords) run in parallel. The whole questionnaire runs in code.

### 11.2 Resilience

| Failure | Behaviour |
|---|---|
| model busy, out of quota, or error | the next model in the chain |
| model stuck mid-answer | after 20 seconds – the next model |
| all models failed | a "models are busy" message and a referral to the 1111 hotline |
| the connection drops mid-message | the page resends automatically (up to 8 attempts, with growing waits); the server recognises the same message and returns the saved answer without running it again |
| one of the two searches fails | continue with the other |
| a source site blocks the crawler | the crawler stops for that site; the existing corpus keeps serving |

### 11.3 Scale

Each conversation is a separate Durable Object, so conversations don't block each other, and Cloudflare's infrastructure scales with the number of conversations. **The bottleneck is the free model quotas, not the infrastructure** (chapter 12).

---

## 12. Costs

**In short:** today the system costs ₪0 a month. Every component runs on a free tier. If usage grows, the first expense would be the language model – and it is very low too.

### 12.1 Free tiers and usage

| Service | Free allowance | Our usage |
|---|---|---|
| Gemini API (`3.5-flash-lite`) | free, within rate limits set by Google | one question ≈ one call |
| Groq (`gpt-oss-120b`) | 200,000 tokens and 1,000 requests per day; 8,000 tokens per minute | ~4,800 tokens per question ⇒ ~40 questions a day, as a fallback |
| Workers AI | 10,000 Neurons per day (shared with the classic agent) | embeddings per question, vision for 3010, fallback |
| Vectorize | 5M stored dimensions; 30M queried dimensions per month | 1.2M stored (1,185 × 1,024); ~29,000 searches a month |
| D1, Durable Objects, Workers | the free plan's daily allowances | low – short calls per message |

### 12.2 If moving to paid plans

| Component | Price | Estimated cost per 1,000 questions |
|---|---|---|
| Gemini 3.5 Flash-Lite | $0.30 per million input tokens, $2.50 output (including thinking) | ~$1.8 (+ thinking tokens) |
| Groq gpt-oss-120b | $0.15 input, $0.75 output | ~$0.8 |
| Cloudflare Workers Paid | $5 a month, with much higher allowances | fixed |

**What drives cost:** almost all tokens are input – source passages, instructions and tool definitions (about 4,661 in versus 151 out). The number and length of passages are the main lever, at the price of less context for the model. The questionnaire itself barely uses a model.

> Prices from the Google and Groq pricing pages in November 2026. Verify against the official page before deciding.

---

## 13. Quality and testing

### 13.1 Automated tests – 57

| Area | What is tested |
|---|---|
| Questionnaire (20) | question order, going back, typos, numbers in words, edge cases, numbering |
| Plan (10) | summary, plan structure, "no rights" |
| RAG and guard (18) | Hebrew processing, FTS, RRF, identifier masking, keeping references, the "not sure" flag |
| Crawler (9) | allowlist, once a week, delay, stop on refusal, robots.txt |

The tests run without network or models (`npm test`).

### 13.2 Answer quality evaluation

48 questions in 9 categories (amounts, eligibility, deadlines, how-to, personal, edge, off-topic, unsure, privacy). Each question defines what must appear, which sources, and the expected behaviour.

| Model | Questions | Passed | With a suitable source | Unbacked amounts |
|---|---|---|---|---|
| **Gemini 3.5 Flash-Lite (main)** | 48 | **96%** | 98% | 1 |
| Gemma 4 (sample) | 12 | 100% | 100% | 0 |
| gpt-oss-120b (before fixes) | 48 | 75% | 79% | 0 |

---

## 14. Operations and maintenance

| Task | How |
|---|---|
| Deploy | `npx wrangler deploy` – one command, the Worker only |
| Run locally | `npx wrangler dev` against the cloud D1 and Vectorize |
| Tests | `npm test` |
| Evaluation | `node scripts/eval.mjs` – before any model change |
| Corpus update | automatic every night; manual: `crawl.mjs`, then `ingest.mjs` |
| Monitoring | Workers Observability: logs of the refresh, crawler decisions and search failures; each answer records the model that answered and the tools used |
| Policy change | update `rights.js` + a test; the corpus updates the same night |
| Releasing a blocked site | by hand, after a check, through an admin route |

---

## 15. Limitations and risks

| Topic | Impact | Response |
|---|---|---|
| The rights rules are updated by hand | an outdated right or amount | the source change log as an alert; proactive updates |
| A policy contradiction ("from day 31" vs "day 41") | a wrong amount in one case | the code uses day 31; verify with the hotline |
| Shared free quotas | load at peak times | the fallback chain; paid plans if needed (chapter 12) |
| No CI | breakage not caught before deploy | run the tests automatically with GitHub Actions |
| 3010 reading times not measured | no performance target | measure in the next test round |
| Most testing on a computer | phone-only bugs | test rounds on iPhone and Android |

---

## 16. Glossary

| Term | Meaning |
|---|---|
| **שמ"פ** (shamap) | active reserve service |
| **צו 8** | an emergency call-up order; here, the war days between 7.10.23 and 31.12.25 |
| **מדרג** (tier) | the unit's activity level (A+ = combat battalion … E = headquarters) |
| **Form 3010** | the IDF certificate of reserve service periods |
| **RAG** | Retrieval-Augmented Generation – a model answer based on passages retrieved from a corpus |
| **Embedding** | a numeric representation of a text's meaning, for similarity search |
| **BM25 / FTS5** | keyword search ranking / SQLite's full-text search engine |
| **RRF** | Reciprocal Rank Fusion – merging result lists by their rank in each |
| **Durable Object** | a Cloudflare object with persistent state and a unique identity |
| **SSE** | Server-Sent Events – a stream of events from the server to the browser |
| **Prefetch** | running the search in code before calling the model |
| **Guardrail** | a check in code that limits or fixes what the model returns |
| **Neuron** | the billing unit of Workers AI |

---

| Version | Date | Change |
|---|---|---|
| 1.0 | 26.11.2026 | first document |
| 1.1 | 28.11.2026 | questionnaire edge cases, link fixes |
| 2.0 | 30.11.2026 | rewritten: overview, layered architecture, RAG, agent logic, parameters, security, performance and costs |
