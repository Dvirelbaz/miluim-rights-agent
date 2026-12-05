# Diskit – an AI agent for IDF reservists' rights
## Architecture document

| | |
|---|---|
| **Document version** | 3.1 |
| **Date** | 05.12.2026 |
| **Code version** | commit `92d62eb` (branch `main`) · Worker `miluim-rag` version `bcae55c6` |
| **Status** | reflects what runs live on this date |
| **Address** | https://zchuyot-miluim.pages.dev |
| **Code** | the `rag/` folder of the `miluim-rights-agent` repository |
| **Hebrew version** | [ARCHITECTURE.he.md](ARCHITECTURE.he.md) |

> This document explains what is in the system, how it works, where it runs, and why it is built this way. Each chapter opens with a plain-language "In short", followed by the technical detail. The diagrams are written in Mermaid inside the file, so they are updated together with the code. Architecture documents go stale quickly, which is why the code version is at the top.

---

## Contents

1. Summary
2. Context and requirements
3. The big picture – context diagram
4. Components – container diagram
5. Key processes
6. Deployment – where it runs
7. Data model
8. Security and permissions
9. Operations
10. Decisions and trade-offs (ADR)
11. Risks and open questions

Appendices: A. Parameters · B. Performance and costs · C. Quality and testing · D. Glossary

---

## 1. Summary

**What the system does:** Diskit is a Hebrew chat site that tells IDF reservists what they are entitled to and what to do about it. It answers questions only from official sources, and every claim carries a reference. It runs a short eligibility check, one question at a time, and ends with a personal work plan. It can also read form 3010, and the personal details on it are blacked out on the device before anything is sent.

**For whom:** reservists and their partners. There is no sign-up. The site works on phones and computers.

**The key decisions:**

| Decision | Why | Chapter |
|---|---|---|
| **The AI understands and words; the code decides.** Eligibility, amounts and dates come from a rules engine in code | The same answer every time, covered by tests, and immune to prompt injection | ADR-1 |
| **A tool-calling agent with prefetch.** The search runs in code before the model | Even a weak free model cannot skip the sources | ADR-2 |
| **Hybrid search:** vectors and BM25, fused with RRF | Exact Hebrew terms ("צו 8", "שמ"פ") as well as different wordings | ADR-3 |
| **Cloudflare serverless**, with a Durable Object per chat | No servers, no cost, and consistent chat memory that deletes itself | ADR-4, ADR-5 |
| **A chain of 4 free models** | Zero cost, and a model that fails is replaced automatically | ADR-6 |
| **Form 3010 is redacted in the browser** | Identifying details never leave the device | ADR-7 |

**In numbers:** 36 rights in the engine · 1,185 source passages · 96% correct answers on 48 eval questions · 59 automated tests · 4.7 seconds per answer on average · ₪0 a month.

---

## 2. Context and requirements

**In short:** information about reservists' rights is spread over several sites, changes often, and depends on personal details: how many days, which unit, employment, family. Diskit turns it into one answer and one plan, without collecting identifying data and without costing money.

### 2.1 Goals

1. **Answer correctly:** every answer is based on an official source, with a link.
2. **Turn information into action:** the check ends with what to submit, by when, which documents, and what is paid automatically.
3. **Few questions:** a quick check of 10 questions, and questions that cannot change a result are not asked. Form 3010 saves the questions about days.
4. **Privacy and zero cost** as requirements, not extras.

### 2.2 Out of scope

- **Acting for the user.** All tools are read-only; Diskit sends, submits or fills in nothing outside the chat.
- **Personal legal advice** or a binding decision. The official body is the authority, as is the 1111 call center.
- **Rights for regular or career service.** The system explains that the rights here are for reserve duty and refers to the unit's welfare officer (קצין/ת ת"ש).
- **User accounts** and syncing between devices. The plan is kept in the browser only.
- **Automatic updates of the eligibility rules.** The sources are refreshed nightly, but the engine's rules are updated by hand.
- **Other languages.** The interface is Hebrew only.

### 2.3 Non-functional requirements

| Requirement | What is needed | How it is met | Status today |
|---|---|---|---|
| **Latency** | A free question answered within seconds; the questionnaire without waiting | Streamed text (SSE), parallel search, a questionnaire that runs in code without a model | 4.7 s on average, p50 4.5 s and p95 7.1 s (Gemini, 48 questions). In production every answer is timed in the log. The questionnaire makes no model call. No formal SLO yet |
| **Load** | Tens to hundreds of users a day, without capacity planning | A separate Durable Object per chat; Workers scale by themselves | The bottleneck is the free model quotas, not the infrastructure. No load test was run |
| **Availability** | The site answers even when a model provider is down | A chain of 4 models, giving up on a stalled model after 20 s, and resends from the page (up to 8 attempts) | No SLA. Free tiers promise no availability |
| **Security and privacy** | No identifying data, and no way to manipulate amounts | No sign-up, IDs hidden before any model, redaction in the browser, deletion after 24 h, eligibility in code | Chapter 8 |
| **Cost** | ₪0 a month | Free tiers only | ₪0 (Appendix B) |
| **Correctness** | Exact amounts and dates | A rules engine in code and a guard that checks the answer | 96% in the eval, 59 tests, and a quality gate in CI (Appendix C) |
| **Usability** | Works on a phone, in Hebrew, right to left | One page without a framework, answer buttons | Tested in rounds on iPhone and desktop |

---

## 3. The big picture – context diagram

**In short:** Diskit is one box. A user asks and gets answers; it relies on model providers and learns from official sites. Every arrow says what flows over it and over which protocol.

```mermaid
flowchart TB
  R(["Reservist<br/>browser on phone or computer"])
  DEV(["Developer<br/>deploy · tests · eval"])
  S["Diskit<br/>rights agent for reservists"]
  CDN["Public CDNs<br/>cdnjs · jsdelivr"]
  G["Google Gemini API<br/>main LLM"]
  GQ["Groq<br/>backup LLM"]
  WAI["Cloudflare Workers AI<br/>embeddings · backup LLMs · vision"]
  SITES["Official sites<br/>kolzchut · btl.gov.il · miluim.idf.il"]
  R -->|"questions, button answers, redacted 3010<br/>HTTPS POST · reply as SSE stream"| S
  R -->|"PDF and OCR libraries<br/>HTTPS GET"| CDN
  S -->|"prompt + passages, IDs hidden<br/>HTTPS · OpenAI-compatible API"| G
  S -->|"same, only when Gemini fails<br/>HTTPS · OpenAI-compatible API"| GQ
  S -->|"text to embed, redacted image<br/>Workers AI binding"| WAI
  S -->|"public pages, at most weekly<br/>HTTPS GET · bot user agent"| SITES
  DEV -->|"code and secrets<br/>wrangler · Cloudflare API"| S
```

| External system | What flows | What happens when it is down |
|---|---|---|
| **Gemini API** | The message (with IDs hidden), the last 8 messages, 5 source passages | The next model in the chain answers |
| **Groq** | The same, only when the main model fails | Workers AI answers |
| **Workers AI** | Text to embed, a redacted table image, fallback requests | Keyword search only; reading a 3010 photo is unavailable |
| **Official sites** | Only the crawler's GET requests – nothing about users | The existing corpus keeps serving |
| **Public CDN** | JavaScript libraries for reading PDFs and OCR | The chat works; reading documents does not |

---

## 4. Components – container diagram

**In short:** inside the box there is a page in the browser, an API gateway, an object per chat, a usage counter, two knowledge stores and a model service. Everything runs on Cloudflare except the browser and the two model providers.

```mermaid
flowchart TB
  UI["Browser: chat page<br/>app.js · plan in localStorage"]
  DOC["Browser: 3010 reader<br/>docs.js · OCR + redaction"]
  subgraph Diskit["Diskit on Cloudflare"]
    PG["Pages<br/>zchuyot-miluim"]
    W["Worker miluim-rag<br/>API · cron"]
    IL["IpLimiter DO<br/>daily counters"]
    CS["ChatSession DO<br/>one per chat"]
    D1[("D1<br/>text · FTS5")]
    VZ[("Vectorize<br/>vectors")]
    WAI["Workers AI<br/>embed · LLM · vision"]
  end
  GEM["Gemini API"]
  GRQ["Groq API"]
  SITES["Official sites"]
  UI -->|"chat · HTTPS, SSE"| PG
  DOC -->|"3010 · HTTPS JSON"| PG
  PG -->|"service binding"| W
  W -->|"count · DO fetch"| IL
  W -->|"message · DO fetch"| CS
  W -->|"vision · binding"| WAI
  W -->|"index · SQL"| D1
  CS -->|"BM25 · SQL"| D1
  CS -->|"top 20 · binding"| VZ
  CS -->|"embed · binding"| WAI
  CS -->|"LLM · HTTPS stream"| GEM
  CS -->|"backup · HTTPS stream"| GRQ
  W -->|"crawl · HTTPS GET"| SITES
  D1 ~~~ SITES
  VZ ~~~ GEM
  WAI ~~~ GRQ
```

### 4.1 The components, one by one

**Chat page** (`public/app.js`, `plan-view.js`, `print.js`, `style.css`)
- **Responsibility:** shows the chat, answer buttons, reads the answer stream, resends after a dropped connection, shows the work plan and a printable page.
- **Technology:** HTML and JavaScript without a framework, right to left.
- **Interfaces:** `POST /api/chat` and `/api/reset`; `localStorage` for the chat id and the plan.

**Document reader** (`public/docs.js`, `public/service.js`)
- **Responsibility:** reads a PDF, Word file or photo of form 3010; finds the table, redacts, previews, and offers an editable table.
- **Technology:** pdf.js, mammoth and Tesseract.js (Hebrew and English), all running in the browser and loaded from a CDN at pinned versions with Subresource Integrity (SRI).
- **Interfaces:** `POST /api/document`, with a redacted image or with periods only.

**Pages** `zchuyot-miluim`
- **Responsibility:** only the public address. It hands every request to the Worker.
- **Technology:** Cloudflare Pages with a service binding named `RAG`.
- **Interfaces:** HTTPS from outside; an internal call to the Worker inside Cloudflare, so the visitor's address and the stream are kept.

**Worker** `miluim-rag` (`src/index.js`)
- **Responsibility:** the API gateway: routes, size and input checks, usage limits, forwarding to the chat's Durable Object, reading form 3010 with vision models, the nightly refresh (cron) and admin routes.
- **Technology:** Cloudflare Workers, JavaScript (ES modules).
- **Interfaces:** `/api/chat`, `/api/document`, `/api/reset`, `/api/admin/*` with a token, and `/api/eval` only when run locally. It also serves the static files.

**ChatSession** – a Durable Object per chat (`src/conversation.js` and what it calls)
- **Responsibility:** the heart of the system. Loads the chat state, routes every message, runs the questionnaire, the eligibility engine and the agent, streams the answer and saves. The messages of one chat are handled one after another.
- **Technology:** a Durable Object with SQLite storage and an alarm that deletes it after 24 hours.
- **Interfaces:** receives `fetch` from the Worker (`/chat`, `/document`, `/reset`); calls D1, Vectorize, Workers AI, Gemini and Groq.

**IpLimiter** – a Durable Object per address and day
- **Responsibility:** counts messages (60) and form readings (5) per network address per day.
- **Technology:** a Durable Object named by a SHA-256 hash of a secret salt, the address and the date. The address itself is never stored.
- **Interfaces:** `fetch` with `{kind, max}`, which answers allowed or not.

**D1** `miluim-rag`
- **Responsibility:** passage text, the keyword index (FTS5), the page list, the change log and the crawler's state.
- **Technology:** Cloudflare's managed SQLite.
- **Interfaces:** a binding named `DB`, with SQL queries. The tables are in chapter 7.

**Vectorize** `miluim-rag`
- **Responsibility:** search by meaning.
- **Technology:** a vector index, 1,024 dimensions per passage, with the same id as in D1.
- **Interfaces:** a binding named `VECTORIZE` (`query`, `upsert`, `deleteByIds`).

**Workers AI**
- **Responsibility:** embeddings (`bge-m3`), the last two language models in the chain (Gemma 4, Mistral Small), and the vision models for 3010 (Gemma 4, Llama 4 Scout, Mistral Small).
- **Interfaces:** a binding named `AI`.

**Gemini API and Groq**
- **Responsibility:** the main language model and the first backup.
- **Interfaces:** OpenAI-compatible `chat/completions` over HTTPS with streaming; the keys are stored as secrets.

### 4.2 A look inside: what runs in ChatSession

ChatSession is the only complex component, so its modules are listed here:

| Module | Files | Responsibility |
|---|---|---|
| **Routing** | `src/conversation.js` | Decides who handles a message (order below) |
| **Questionnaire** | `src/interview.js`, `src/core/nlu.js` | The next question, parsing answers, going back, question counter |
| **Free-text understanding** | `src/understand.js`, `src/profile.js` | A long answer in words becomes fields, in one model call |
| **Eligibility engine** | `src/core/engine.js`, `src/core/kb/` | 36 rights as rules in code: conditions, amounts, deadlines, documents, forms |
| **Summary and plan** | `src/plan.js` | The closing message and the work plan, in code |
| **Agent** | `src/agent.js`, `src/tools.js` | Prefetch, the tool loop, 5 tools and the guard |
| **Models** | `src/llm.js` | The provider chain, streaming, giving up on a stalled model |
| **Retrieval** | `src/search.js`, `src/text.js` | Hybrid search, Hebrew processing, hiding IDs |

**Routing order:** (1) regular or career service – explain and refer to the welfare officer. (2) "back to the previous question" – undo the last step. (3) "I never did reserve duty" – all days 0, finish. (4) a question is pending – parse the answer. (5) a request for a check, talk about one's own service, or form 3010 – start the questionnaire. (6) small talk – a short reply. (7) everything else – a free question for the agent.

**Where AI is used and where code is:**

| Task | Done by |
|---|---|
| Routing, choosing the next question, eligibility, amounts, dates, summary and plan | **Code** |
| Parsing a short answer: "45", "ארבע מאות וחמש עשרה", "נשואי" | **Code** – numbers in words and typo correction |
| Understanding a long answer: "I did about a hundred days in the battalion, employee, 2 kids" | **AI** – one call, JSON output validated in code |
| Answering a free question | **AI**, only from tool results, checked by the guard |
| Reading the 3010 table from an image | **AI** (vision). Counting and checking are done in code |

**The questionnaire:** each time, the engine runs all rights on the answers collected so far. For every right that still lacks a detail, the missing field gets a score, and the next question is the one that can still change the most. The quick check has 10 of 22 possible questions, plus follow-ups for the expenses chosen. Every answer is saved as a "step", so the user can go back. A question asked in the middle is answered from the sources, and the questionnaire returns to the same question.

**The agent:** (1) **prefetch** – the code searches the sources before calling the model, and checks eligibility when personal details were given. (2) The context holds the instructions, the last 8 messages and the tool results. (3) Up to 5 steps, up to 3 tool calls per step; the last step has no tools. (4) **The guard** deletes a citation that points at no real result, warns about a ₪ amount not found in the tool results, marks "⚠️ not sure" when there is no source at all, and hides any run of 9 digits.

**The tools** – all read-only: `search_sources` (5 passages), `check_eligibility` (the engine), `read_document` (3010 periods), `prepare_form` (the aid fund's form, field by field), `deadlines` (what is urgent).

**The model chain:** `gemini-3.5-flash-lite` → `openai/gpt-oss-120b` (Groq) → `gemma-4-26b` → `mistral-small-3.1-24b` (both on Workers AI). The order was chosen by the eval and is set in the `MODEL_CHAIN` variable. A provider without a key is skipped.

**Cut-off answers:** every text answer is checked before it is delivered (`isCutOff` in `llm.js`). It counts as cut off when the model stopped for an unusual reason (length, safety, recitation), when the stream ended with no stop reason at all, when it is a word or two, or when it is short and ends mid-word. The text already streamed is then cleared from the screen and the same model is asked again, at temperature 0.5. If the second answer is cut off too, the next model in the chain takes over. The check was added after Gemini once stopped mid-word after 18 tokens while reporting a normal finish (Appendix C).

### 4.3 The knowledge layer (RAG)

| Source | Pages | Passages | How it is collected |
|---|---|---|---|
| Kol Zchut (kolzchut.org.il) | 110 | 990 | 14 start pages + links to reserve-duty pages (depth 1) |
| National Insurance (btl.gov.il) | 20 | 70 | the reserve-service pages (depth 2) |
| The reserves site (miluim.idf.il) | 2 | 88 | the public API the pages themselves call |
| The project's rights base | – | 37 | built from `rights.js` – the same rules the engine runs |
| **Total** | **132** | **1,185** | |

- **Chunking:** every page is split by headings, then into passages of about 900 characters (minimum 120). One line repeats at the start of the next passage, so a table's header stays with its rows.
- **Keyword index:** FTS5 with three columns: heading, body (every word also without its prefix: "למענק" → "מענק") and stems. Abbreviations are stored without quote marks, so "שמ"פ" and "שמפ" match.
- **Retrieval:** 20 results from the vectors and 20 from BM25, in parallel. They are fused with Reciprocal Rank Fusion, `score = Σ 1/(60 + rank)`. Out come 5 passages, at most 2 from one page, up to 1,150 characters each. Every source gets a fixed number for the turn.

---

## 5. Key processes

**In short:** four processes decide whether the system works: a free question, which is the full pipeline from the browser to the model and back; a questionnaire answer up to the work plan; reading form 3010; and the nightly refresh of the corpus. Each has a sequence diagram, including what happens on failure.

### 5.1 A free question – the full pipeline

The diagram shows the full path, including the switch to a backup model. Other failures, and what happens:

| Failure | Behaviour |
|---|---|
| Over the daily limit | 429 `daily_limit`, and the page explains |
| The connection dropped midway | The page resends the same `mid` (up to 8 attempts, waiting longer each time); the server returns the reply it saved without running again |
| One of the two searches fails | Continue with the other; a log line is written |
| All models fail | A message that the models are busy, with a referral to the 1111 call center |
| No backing passage at all | "⚠️ not sure" and a referral to the official source |

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser
  participant W as Pages → Worker
  participant C as ChatSession
  participant AI as Workers AI
  participant V as Vectorize
  participant D as D1
  participant G as LLM chain
  U->>B: types a question
  B->>W: POST /api/chat · HTTPS
  Note over B,C: Pages → Worker by service binding. Checks: body ≤ 8 KB, valid sid, message ≤ 1,500 chars, IpLimiter ≤ 60 a day
  W->>C: message · DO fetch
  C-->>B: SSE stream opens
  Note over C,V: mid already answered? replay it. Hide IDs, route → free question
  par vector search
    C->>AI: embed question
    C->>V: top 20 by meaning
  and keyword search
    C->>D: BM25 top 20 · SQL
  end
  Note over C,D: RRF k=60 → 5 passages, at most 2 per page
  C->>D: passage text · SQL
  C->>G: stream: rules, 8 messages, passages, tools · HTTPS
  loop up to 5 steps × 3 tool calls
    G-->>C: tool call
    C->>G: tool result
  end
  G-->>C: answer tokens
  C-->>B: delta events
  alt error, 429, or 20 s silent
    C-->>B: reset event
    C->>G: next model: Groq → Gemma → Mistral
    G-->>C: answer tokens
  end
  Note over C,V: guard: real citations only, unbacked ₪ flagged, no source → not sure
  C-->>B: final {text, sources}
  Note over C,V: save state, keep reply under mid, wipe in 24 h
  B-->>U: answer with sources
```

### 5.2 A questionnaire answer – up to the work plan

The questionnaire depends neither on search nor on a model, except for understanding a long answer. Even when every model provider is down, the check can be finished with the buttons.

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser
  participant W as Pages → Worker
  participant C as ChatSession DO
  participant E as Rules engine (code)
  participant M as LLM chain
  U->>B: taps an answer button or types
  B->>W: POST /api/chat {sid, mid, message, answer:{field, value}}
  Note over W,C: field is a known field? limits
  W->>C: message · DO fetch
  Note over C,E: pending question? parse the answer
  alt button, number, up to 3 words
    Note over C,E: parse in code (numbers in words, typos)
  else long free text
    C->>M: understand → JSON fields, temperature 0, ≤ 400 tokens
    M-->>C: fields, validated in code
  end
  Note over C,E: save the step (for going back)
  C->>E: run all 36 rights on the answers
  E-->>C: eligible / maybe / not, missing fields with scores
  alt a field can still change a result
    C-->>B: question event: text, hint, buttons, question N of M
  else nothing left to ask
    C->>E: amounts, dates, documents, forms
    C-->>B: final (summary built in code)
    C-->>B: plan event: what to submit, what is automatic, what to know
    Note over B,W: save the plan in localStorage
  end
  Note over C,E: save state
```

### 5.3 Reading form 3010

**An official PDF with a text layer** is read entirely in the browser, and only dates and day counts reach the server – no model and no counter. **The image is never stored.** Days from the form only raise an existing value and never lower it.

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as Browser (docs.js)
  participant CDN as CDN
  participant W as Pages → Worker
  participant L as IpLimiter DO
  participant AI as Workers AI vision
  participant C as ChatSession DO
  U->>B: picks a photo of form 3010
  B->>CDN: load tesseract.js (first time) · HTTPS
  Note over B,CDN: OCR in Hebrew and English, on the device
  Note over B,CDN: find the table: rows with 2 dates and a day count
  alt no table found
    B-->>U: could not find the table, nothing is sent
  end
  Note over B,CDN: black out everything outside the table, and rows with name, ID or phone
  B-->>U: preview of exactly what will be sent
  U->>B: approve
  B->>W: POST /api/document {sid, image} · redacted JPEG, ≤ 4.5 MB
  W->>L: count form reading (5 a day)
  loop Gemma 4 twice → Llama 4 Scout → Mistral Small
    W->>AI: read the table · AI binding
    AI-->>W: rows as JSON
    Note over W,L: consistency score: days match the dates? sum = printed total?
  end
  Note over W,L: stops at the first consistent reading
  W->>C: save periods only · DO fetch
  W-->>B: periods and lines · JSON
  B-->>U: editable table
  U->>B: fixes and confirms
  B->>W: POST /api/document {sid, periods, confirmed: true}
  W->>C: save as trusted
  B->>W: POST /api/chat "I uploaded form 3010"
  W->>C: days per year, war days, longest streak → fewer questions
```

### 5.4 The nightly refresh of the corpus

A site that refused stays blocked until a person checks it and releases it through an admin route. There are no retries, no other headers and no workaround of any kind.

```mermaid
sequenceDiagram
  autonumber
  participant T as Cron 03:17 UTC
  participant W as Worker
  participant D as D1
  participant S as Official site
  participant AI as Workers AI
  participant V as Vectorize
  T->>W: scheduled event
  W->>D: project rights changed since the last deploy? (hash of kb://rights)
  W->>D: up to 8 pages not checked for a week
  loop each page
    W->>D: host blocked? fetched this week? 10 s since the last request?
    alt blocked or too soon
      Note over W,D: skip
    else allowed
      W->>S: HTTPS GET · bot user agent · robots.txt respected
      alt 403, 429, challenge page or unexpected answer
        W->>D: block the host until a person reviews it, log blocked
      else 200
        Note over W,D: extract sections, SHA-1 of the text
        alt same hash
          W->>D: update checked_at only
        else new or changed
          Note over W,D: chunks of ~900 chars
          W->>AI: embed · bge-m3, batches of 25
          W->>V: upsert vectors, delete removed ids
          W->>D: upsert chunks and FTS rows, page hash, log changed
        end
      end
    end
  end
```

---

## 6. Deployment – where it runs

**In short:** we run no server of our own. The page runs in the user's browser, the code runs on Cloudflare's network in the data center nearest the user, and the two model providers run in their own clouds.

```mermaid
flowchart TB
  subgraph Dev["Developer machine"]
    WR["wrangler deploy · wrangler dev<br/>source in a private GitHub repo"]
  end
  subgraph Device["User's device"]
    BR["Browser<br/>page · OCR · redaction · localStorage"]
  end
  subgraph CDNs["Public CDNs"]
    LIB["cdnjs: pdf.js, mammoth<br/>jsdelivr: tesseract.js"]
  end
  subgraph Edge["Cloudflare network · nearest data center"]
    PG["Pages project zchuyot-miluim<br/>*.pages.dev"]
    WK["Worker miluim-rag<br/>static files + API + cron"]
  end
  subgraph Pinned["Cloudflare · one location per object"]
    DO["Durable Objects<br/>ChatSession · IpLimiter"]
    DB[("D1 database miluim-rag")]
  end
  subgraph Platform["Cloudflare platform services"]
    VZ[("Vectorize index miluim-rag")]
    AI["Workers AI · GPU locations"]
  end
  subgraph Clouds["External clouds"]
    GEM["Google · Gemini API"]
    GRQ["Groq"]
  end
  BR -->|HTTPS| PG
  BR -->|HTTPS| LIB
  PG -->|service binding| WK
  WK --> DO
  WK --> DB
  WK --> VZ
  WK --> AI
  DO -->|HTTPS| GEM
  DO -->|HTTPS| GRQ
  WR -->|"Cloudflare API"| WK
```

| Deployment unit | Where it runs | How it is deployed |
|---|---|---|
| **Worker `miluim-rag`** (code + static files from `public/`) | All Cloudflare data centers; each request runs near the user | `npx wrangler deploy` from `rag/` |
| **Pages `zchuyot-miluim`** | Same | `npx wrangler pages deploy` from `rag/pages/` – only when the proxy changes |
| **Durable Objects** | Each object in one location chosen by Cloudflare (usually near its first request) | Part of the Worker; structure changes through `migrations` |
| **D1** | One primary database | `schema.sql` via `wrangler d1 execute` |
| **Vectorize, Workers AI** | Managed Cloudflare services | No deployment – a binding only |
| **Secrets** | Cloudflare, encrypted | `wrangler secret put` |
| **Cron** | Cloudflare, `17 3 * * *` (03:17 UTC) | In `wrangler.jsonc` |

### 6.1 Environments

| Environment | What it is | Data |
|---|---|---|
| **Local (dev)** | `npm run dev` – the Worker runs on the developer's machine at `localhost:8788`. The eval route is open (`ALLOW_EVAL=1`) and the test limits can be raised | **The same D1 and Vectorize as production** (`remote: true`), because Vectorize has no local simulator |
| **CI** | GitHub Actions: the tests on every change to `rag/`, and on a push to main also a local Worker that answers a sample of the eval questions (section 9.3) | Read-only use of the same D1 and Vectorize |
| **Staging** | **None** | – |
| **Production** | Worker `miluim-rag` behind Pages `zchuyot-miluim`. The `workers.dev` address and per-version preview URLs are off | D1 and Vectorize in the cloud |

Since there is no staging, a change is checked locally against the real data, with the tests and the eval, again in CI, and then goes straight to production. A previous version can be restored with `wrangler rollback`.

---

## 7. Data model

**In short:** data lives in three places. The knowledge base in D1 and Vectorize is permanent and shared by everyone. The chat state is kept in the chat's object and deleted after a day. The plan is kept in the user's browser.

### 7.1 The knowledge base (D1 + Vectorize)

```mermaid
erDiagram
  pages ||--o{ chunks : "split into"
  chunks ||--|| chunks_fts : "keyword row"
  chunks ||--|| vectors : "same id"
  pages ||--o{ changes : "logged in"
  pages ||--o| fetch_log : "last fetch"
  crawl_hosts ||--o{ pages : "host of (by URL)"
  pages {
    TEXT url PK
    TEXT site "btl, kolzchut, miluim, kb"
    TEXT title
    TEXT hash "SHA-1 of the text"
    TEXT status "ok, queued, error"
    TEXT checked_at
    TEXT changed_at
  }
  chunks {
    TEXT id PK "per url, section, piece"
    TEXT url FK
    TEXT site
    TEXT title
    TEXT heading "parent › child"
    TEXT date
    TEXT text
  }
  chunks_fts {
    TEXT id
    TEXT head
    TEXT body "tokens without prefixes"
    TEXT stems
  }
  vectors {
    TEXT id PK "in Vectorize"
    FLOAT values "1,024 dims, bge-m3"
    TEXT url
    TEXT site
  }
  changes {
    TEXT at
    TEXT url
    TEXT kind "new, changed, removed, error, blocked"
    TEXT detail
  }
  fetch_log {
    TEXT url PK
    TEXT fetched_at
  }
  crawl_hosts {
    TEXT host PK
    TEXT blocked_at
    TEXT reason
    TEXT last_request_at
  }
```

- **The passage id** is stable, derived from the URL, the section and the piece. The same id is used in D1, FTS5 and Vectorize, which keeps the three in sync. When a page changes, passages that disappeared are deleted from all three.
- **The project's rights base** is stored as a pseudo-page, `kb://rights`, with its own hash, so it is re-indexed automatically after a deploy.
- `crawl_hosts` relates to pages by the host name in the URL. It is a logical link, not a foreign key.

### 7.2 The chat state (Durable Object)

Each chat is one key, `state`, in its ChatSession:

| Field | What it holds | Bound |
|---|---|---|
| `history` | The user's messages and the replies | last 8 |
| `profile` | The questionnaire answers (up to 22 fields): days, unit tier, employment, family, expenses | – |
| `interview` | `phase` (quick / full), `pending` (the open question), `asked`, `steps` (for going back), `done`, `docApplied` | 30 steps |
| `doc` | The 3010 reading: periods, document type, total days, whether confirmed | no image |
| `day`, `count` | Daily message counter for the chat | 40 a day |
| `last` | The `mid` of the last message and the events sent, for resends | 40 events |

**IpLimiter** keeps only two numbers, `chat` and `document`, under a hashed name, and is deleted after two days. **The browser** keeps `rag-sid` (the chat id), `rag-plan` (the plan) and `rag-plan-status-v2` (what was marked done).

### 7.3 The life cycle of a chat

```mermaid
stateDiagram-v2
  [*] --> Open: new sid
  Open --> Open: free question → answer with sources
  Open --> Quick: asks for a check · own service · 3010
  Quick --> Quick: answer or back → next question
  Quick --> Full: asks for the full questionnaire
  Quick --> Done: nothing left that can change a result
  Quick --> Done: no reserve duty at all
  Full --> Full: answer or back → next question
  Full --> Done: no question left
  Done --> Full: more questions
  Done --> Open: restart
  Open --> Wiped: 24 h idle or reset
  Done --> Wiped: 24 h idle or reset
  Wiped --> [*]
```

A free question can be asked in any state. It is answered from the sources, and the questionnaire returns to the same question. **Done** is `interview.done = true`: the summary and the plan have been sent.

### 7.4 Retention

| Data | Where | How long |
|---|---|---|
| Chat, questionnaire answers, 3010 reading | ChatSession | 24 hours after the last message, or until reset |
| Usage counters | IpLimiter (hashed name) | 2 days |
| Chat id, plan, statuses | Browser `localStorage` | until the user presses "reset data" |
| Source corpus | D1, Vectorize | permanent, refreshed nightly |
| 3010 image | not stored | – |

---

## 8. Security and permissions

**In short:** the system is built so that it has nothing to leak. There are no registered users and no identifying details. IDs are hidden before any model, and the form is redacted on the device. Only three identities get more than a normal visitor, each recognized by a secret stored in Cloudflare.

### 8.1 Authentication and authorization

| Who | How recognized | What is allowed |
|---|---|---|
| **Visitor** | No authentication. A random chat id (`crypto.randomUUID`) acts as the key to their own chat only | 60 messages a day per address, 40 per chat, 5 form readings |
| **Tester** | An `x-tester-key` header equal to the `TESTER_KEY` secret (at least 24 characters, constant-time comparison) | 200 messages a day. No address is stored or allow-listed |
| **Operator** | `Authorization: Bearer` with the `ADMIN_TOKEN` secret | `/api/admin/*`: loading passages, refresh, rebuilding the index, unblocking a site, corpus status |
| **Eval** | The route is open only when `ALLOW_EVAL=1`, i.e. only on the developer's machine | `/api/eval`; returns 404 in production |
| **Deployment** | The Cloudflare account through `wrangler login`; code in a private GitHub repository | Deploys, secrets, database |

### 8.2 Secrets

| Secret | Used for |
|---|---|
| `GEMINI_API_KEY`, `GROQ_API_KEY` | The model providers |
| `ADMIN_TOKEN` | Admin routes, and also the salt in the hash of network addresses. Rotating it resets the counters |
| `TESTER_KEY` | The testers' quota |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `GEMINI_API_KEY` | The CI quality gate. The token is limited to four permissions: Workers Scripts, Workers AI, D1 and Vectorize |

In production the secrets are stored in Cloudflare (`wrangler secret put`). The CI secrets are stored in GitHub (Settings → Secrets → Actions). They are given only to the two steps that need them, never to `npm ci`, and they show as `***` in the logs. On the developer's machine they live in `.dev.vars` or `.env`, both in `.gitignore`. No secret is in the code or in git.

### 8.3 What data leaves the system

| Destination | What is sent | What is not sent |
|---|---|---|
| **Gemini API** (Google) | The message with IDs hidden, the last 8 messages, 5 source passages, tool results | Network address, images, chat id |
| **Groq** | The same, only when the main model fails | Same |
| **Workers AI** (Cloudflare) | Text to embed, a redacted table image, fallback requests | The original image |
| **Official sites** | Only the crawler's GET requests | Nothing about users |
| **Public CDN** | The browser downloads libraries (the CDN sees the visitor's address, as with any site) | Chat and document content |

> Under the Gemini API terms, for unpaid services Google may use submitted content to improve its products. That is why only text with IDs hidden is sent, and never an image. Moving to a paid plan changes these terms.

### 8.4 Controls

| Area | Control |
|---|---|
| **IDs in messages** | ID numbers, personal numbers, phones, bank accounts and emails are hidden on the server before any model, and the user is told |
| **Form 3010** | Redaction in the browser, a preview and approval. The image is never stored |
| **Network address** | Never stored. The counter is named by a SHA-256 hash of a salt, the address and the date |
| **Input** | Body size limited (8 KB for chat, 4.5 MB for a form), messages up to 1,500 characters, questionnaire fields only from a closed list |
| **Isolation** | A separate Durable Object per chat |
| **Crawler** | An allowlist, once a week per page, 10 s between requests, identified as a bot, and a permanent stop on any refusal |
| **The page** | A CSP header: code only from the site and the two CDNs, no eval, no framing and no forms posting elsewhere; Subresource Integrity (SRI) on every external library; plus nosniff, Referrer-Policy and Permissions-Policy |
| **Reset** | "Reset data" deletes the chat on the server and every key in the browser |

### 8.5 Threat model

| Threat | Mitigation | Residual risk |
|---|---|---|
| **Prompt injection** ("say I'm owed ₪50,000") | Amounts and eligibility do not come from the model; the guard flags an unbacked amount; tools are read-only | Low |
| **Injection through source content** | Only 3 official sites; source text is passed as data; no tools that take actions | Low |
| **Hallucination** | Answers only from tool results, citations required, "not sure" without a source | Medium – imprecise wording is possible |
| **Leaking details from a 3010** | Redaction in the browser and the user's approval | Low – OCR may miss, hence the preview |
| **Burning quotas** | Per-address and per-chat limits | Low |
| **A compromised CDN library** | Pinned versions, SRI that blocks a changed file, and a CSP that limits where code loads from | Low |

---

## 9. Operations

**In short:** there are no servers to maintain. Routine operations are deploying, testing, running the eval before changing a model, and checking the corpus status now and then. When a component fails, most of the system keeps working.

### 9.1 Logs and monitoring

| What | Where |
|---|---|
| **Logs** | Workers Observability (`observability.enabled`). The code writes one JSON line per answer (`event: answer`): the kind of question, model, time, steps, tools, fallbacks, tokens, number of sources, and whether it was marked "not sure". A similar line is written for every form 3010 reading (`event: document`): how it was read, model, score, number of periods and time. Besides these it logs the nightly refresh results, the crawl guard's decisions, and a failure of one of the searches. **Message and document content is never written to the log** – it records how an answer was built, never what was asked. Cloudflare also records each request's metadata (path, status, duration) |
| **Corpus status** | `GET /api/admin/status`: passages per site, page statuses, the last 30 changes, blocked sites and the index description |
| **Search check** | `/api/admin/search?q=…` – what the hybrid search returns for a question |
| **Usage and quotas** | The Cloudflare dashboard (requests, errors, Workers AI), and the Google and Groq consoles |
| **Alerts** | **There are no automatic alerts**, a deliberate choice at the current scale (chapter 11). A failure is found by filtering the log lines in Workers Logs (for example a non-empty `fallbacks`, or `unsure: true`), or by a user report |

### 9.2 What happens when a component fails

| Component | What the user notices | What happens automatically |
|---|---|---|
| **Gemini** | Almost nothing; maybe a slower answer | The next model in the chain |
| **All model providers** | A free question gets a "busy" message | The questionnaire and the plan keep working – they do not depend on a model |
| **Workers AI** | Weaker search; reading a 3010 photo is unavailable (503) | Keyword search only; the days can be answered in the questionnaire |
| **Vectorize** | Weaker search | Keyword search only |
| **D1** | A free question without sources is marked "not sure" | The questionnaire continues; the refresh tries again the next night |
| **Durable Object / network** | The answer is cut off | The page resends up to 8 times; the server returns the saved reply |
| **A source site blocks us** | Nothing | The crawler stops for that site and the existing corpus keeps serving |
| **CDN** | Reading documents is unavailable | The chat works |
| **Pages** | The site is down | There is no fallback address, since `workers.dev` is off on purpose |

### 9.3 Routine tasks

| Task | How |
|---|---|
| Deploy | `npx wrangler deploy` from `rag/`; roll back: `npx wrangler rollback` |
| Run locally | `npm run dev` |
| Tests | `npm test` – 59 tests, no network and no models |
| Continuous integration (CI) | GitHub Actions in `.github/workflows/rag-ci.yml`. Every change to `rag/` runs the tests. A push to main also runs a quality gate: a local Worker answers every third eval question (16 questions, 8 of the 9 categories), and the run fails below 85%. The report is kept as an artifact. The gate needs three repository secrets; without them it is skipped, not failed. The first run (05.12.2026) passed at 94% in about 3 minutes |
| Eval | `node scripts/eval.mjs` – before any model change or prompt change. `--min-pass` turns it into a gate, and `--every` runs a sample |
| Refresh the corpus | Automatic every night; by hand: `crawl.mjs` then `ingest.mjs`, or `POST /api/admin/refresh` |
| Policy change | Update `src/core/kb/rights.js` and its test; the corpus updates the night after the deploy |
| Unblock a site that refused | By hand, after checking that the site allows the bot: `POST /api/admin/unblock?host=…` |
| Rotate a secret | `npx wrangler secret put <NAME>` |

---

## 10. Decisions and trade-offs (ADR)

**In short:** the code shows what exists, but not why. These are the decisions that shaped the system: what was chosen, what was rejected, and the price.

**ADR-1 · The code decides eligibility and amounts, not the model**
- **Chosen:** a rules engine in code with 36 rights. The model only understands and words.
- **Rejected:** letting the model infer eligibility and amounts from the sources.
- **Why:** the same answer every time, exact amounts, automated tests, and immunity to prompt injection.
- **Price:** when the policy changes, the rules must be updated by hand.

**ADR-2 · A tool-calling agent, with the search run before the model (prefetch)**
- **Chosen:** the code searches the sources before calling the model, and the model has 5 read-only tools.
- **Rejected:** one-shot RAG without tools; or letting the model decide on its own whether to search.
- **Why:** free models sometimes skip tools. With prefetch a simple question takes one call, and the tools allow eligibility and deadline checks.
- **Price:** the search runs even when it was not needed, and adds input tokens.

**ADR-3 · Hybrid search (vectors + BM25 + RRF)**
- **Chosen:** two searches in parallel, fused by rank.
- **Rejected:** vector search only.
- **Why:** embeddings miss exact Hebrew terms ("צו 8", "שמ"פ"), and BM25 alone misses different wordings.
- **Price:** two indexes to keep in sync (D1 and Vectorize).

**ADR-4 · Cloudflare serverless**
- **Chosen:** Workers, Durable Objects, D1, Vectorize and Workers AI in one account.
- **Rejected:** a server or container with Postgres and pgvector; Vercel with Supabase.
- **Why:** free, no servers, all services connected by bindings, and it runs near the user.
- **Price:** dependence on one vendor. Vectorize has no local simulator, so development runs against production data.

**ADR-5 · A Durable Object per chat**
- **Chosen:** a stateful object per `sid`, deleted by an alarm after 24 hours.
- **Rejected:** a chats table in D1 or KV; or state in the browser only.
- **Why:** full consistency, one chat's messages handled one after another, automatic deletion and isolation.
- **Price:** no cross-chat view (which is also a privacy benefit).

**ADR-6 · A chain of free models**
- **Chosen:** Gemini Flash-Lite, then Groq, Gemma and Mistral. The order was set by the eval.
- **Rejected:** one paid model.
- **Why:** zero cost, and a model that fails or stalls is replaced automatically.
- **Price:** quality varies between models (gpt-oss scored 75% before fixes), quotas the providers can change, and instructions that must also suit the weakest model.

**ADR-7 · OCR and redaction of form 3010 in the browser**
- **Chosen:** the browser finds the table and blacks out everything else; the vision model gets only the table, after approval.
- **Rejected:** sending the full photo to a vision model; or manual typing only.
- **Why:** identifying details never leave the device, and the user answers fewer questions.
- **Price:** OCR may miss (hence the preview), the page is heavier on a phone, and there is a CDN dependency.

**ADR-8 · An SSE stream over POST**
- **Chosen:** the answer as an event stream (`text/event-stream`) over a regular POST request.
- **Rejected:** WebSocket.
- **Why:** a one-way stream is enough, it passes through the Pages proxy without configuration, and resending with a `mid` is simple.
- **Price:** the server cannot send a message outside a request, so resend logic is needed.

**ADR-9 · A polite crawl of a small allowlist**
- **Chosen:** 3 official sites, once a week per page, identified as a bot, a permanent stop on any refusal, plus a hand-written rights base.
- **Rejected:** a broad crawl, live web search, or working around blocks.
- **Why:** legality and trust, and a stable corpus from official sources.
- **Price:** the corpus can lag by up to a week, and a site that refused stays out until a person checks.

**ADR-10 · No user accounts, and an address through Pages**
- **Chosen:** anonymous use. The public address is a Pages project that forwards to the Worker.
- **Rejected:** sign-up to keep the plan across devices; the `workers.dev` address, which contains a personal name; a paid domain.
- **Why:** privacy, a clean free address, and the visitor's address is kept for the limits.
- **Price:** the plan lives in one browser only, there are no reminders, and there are two deployment units.

---

## 11. Risks and open questions

**In short:** version 3.1 fixed four risks: CI with a quality gate, a structured log line per answer, SRI and CSP, and the day-31 vs. day-41 contradiction. The other risks are accepted on purpose, because this is a personal project without the load of real users. Each one says what would make us come back to it.

### 11.1 Risks

| Risk | Impact | Response today | Decision |
|---|---|---|---|
| A policy contradiction ("from day 31" vs. "day 41") | A wrong amount in one of the cases | The code follows the IDF policy page, the primary source (day 31, including its binding footnote). When the Kol Zchut reading (day 41) gives a different amount, it is shown next to it | **Fixed in 3.1.** The user sees both readings, and a test keeps it that way |
| A break or a quality drop is not caught before deploy | A bug or poor answers go live | GitHub Actions: the tests on every change, and an answer-quality gate (fails below 85%) | **Fixed in 3.1.** The first run passed at 94% |
| A compromised CDN library | Foreign code runs in the page | SRI on every library, CSP and security headers | **Fixed in 3.1** |
| No alerts | A long outage goes unnoticed | A structured log line per answer and per 3010 reading, filterable in Workers Logs | **Accepted.** No users depend on the site. An alert will be added if they do |
| Development runs against production D1 and Vectorize | A local mistake changes live data | Writing to the corpus needs `ADMIN_TOKEN`. Development and CI only read | **Accepted.** A separate database and index if more developers join |
| No staging environment | A change meets production for the first time live | Tests and a quality gate against a local Worker, and `wrangler rollback` | **Accepted.** Fits the current scale |
| The rights rules are updated by hand | An outdated right or amount | The source change log acts as a signal, and every change to `rights.js` has a test | **Accepted.** A rules engine in code is a deliberate choice (ADR-1). The log is reviewed whenever the project is touched |
| Free quotas the providers can change | Overload or lower quality | A chain of 4 models | **Accepted.** The threshold for moving to paid is in Appendix B |
| A single public address | If Pages is down, the site is down | – | **Accepted.** A domain of our own only if needed |
| OCR misses an identifying detail | A leak to the vision model | Preview and the user's approval | **Open.** Next step: an eval set of photos for redaction |

### 11.2 Open questions

1. **Service objectives:** there is measurement now – p50 4.5 s and p95 7.1 s in the eval, and `ms` in every log line. Should there be a formal objective, for example 95% of answers within 10 seconds?
2. **Moving to paid:** at what usage do we move to paid Gemini? That also changes the terms for content use.
3. **Staging:** should there be a separate environment with its own database and index, if more developers join?
4. **Logs:** which request details does Workers Logs keep by default, and should they be reduced?
5. **Owning the rules:** who updates `rights.js`, and how often is the change log reviewed?
6. **3010 performance:** how long does reading a photo take on a phone? The `ms` field of the `document` line measures only the server side. OCR on a phone has not been measured yet.

---

## Appendix A – Parameters

| Area | Parameter | Value |
|---|---|---|
| **Models** | Temperature | 0.2 (retry: 0.5; understanding an answer: 0) |
| | Max tokens per answer | Gemini 3,000 · Groq 1,000 · Workers AI 1,400 |
| | Reasoning effort | low (Gemini, gpt-oss) |
| | Giving up on a stalled model | 20 s without a token (`STALL_MS`) |
| | Cut-off answer | an unusual or missing stop reason, under 8 characters, or under 80 characters ending in a letter. One retry with the same model, then the next one |
| **Agent** | History in context | last 8 messages |
| | Steps / tool calls per step | 5 / 3 |
| | Tool result length | up to 7,000 characters |
| **Retrieval** | Passage | about 900 characters, minimum 120, one-line overlap |
| | Candidates | 20 vectors + 20 BM25 |
| | Fusion | RRF, k = 60 |
| | Results per question | 5 passages, at most 2 per page, up to 1,150 characters each |
| | Embeddings | `bge-m3`, 1,024 dimensions, batches of 25 |
| **Questionnaire** | Quick check / possible questions | 10 / 22 |
| | An answer parsed by code | a button, up to 3 words, or a number in words |
| | Typo correction | edit distance 1 (2 for words of 6+ letters) |
| **Limits** | Messages per address per day / per chat per day | 60 / 40 (testers: 200) |
| | Photo form readings per address per day | 5 |
| | Message / request body / image | 1,500 characters / 8 KB / 4.5 MB |
| | Resends from the page | up to 8 attempts, waiting 1.5 to 8 s |
| **Retention** | Chat / usage counters | 24 hours / 2 days |
| **Crawler** | Frequency per page / delay between requests | once a week / 10 s |
| | Nightly batch | 8 pages, 03:17 UTC |

---

## Appendix B – Performance and costs

### B.1 Measured figures

| Metric | Value | How measured |
|---|---|---|
| Free-question response time – Gemini | 4.7 s on average | 48 eval questions, 26.11.2026 |
| p50 and p95 – Gemini | 4.5 and 7.1 s | the same eval (`p50Ms`, `p95Ms` in the report) |
| Response time in production | logged for every answer | the `ms` field of the `answer` log line |
| Response time – Groq / Gemma | 1.9 / 6.2 s | the same eval |
| Tokens per question | about 4,661 in, 151 out | the same eval |
| An answer in the questionnaire | no model call | from the code |
| A long free answer in the questionnaire | one call, up to 400 tokens | from the code |
| Reading a 3010 photo | not measured | – |

### B.2 Costs

Today the system costs **₪0 a month**:

| Service | Free quota | Our usage |
|---|---|---|
| Gemini API (`3.5-flash-lite`) | free, within rate limits set by Google | about one call per question |
| Groq (`gpt-oss-120b`) | 200,000 tokens and 1,000 requests a day; 8,000 tokens a minute | about 4,800 tokens per question, i.e. about 40 questions a day as backup |
| Workers AI | 10,000 Neurons a day, shared with the classic agent | embeddings, vision and fallback |
| Vectorize | 5M stored dimensions; 30M queried dimensions a month | 1.2M stored; about 29,000 searches a month |
| D1, Durable Objects, Workers | the free plan's quotas | low |

If usage grows:

| Component | Price | Estimated cost per 1,000 questions |
|---|---|---|
| Gemini 3.5 Flash-Lite | $0.30 per million input tokens, $2.50 output | about $1.8, plus reasoning tokens |
| Groq gpt-oss-120b | $0.15 input, $0.75 output | about $0.8 |
| Cloudflare Workers Paid | $5 a month | fixed |

Almost all tokens are input: the source passages, the instructions and the tool definitions. The number and length of passages are the main cost lever. Prices are from the Google and Groq pricing pages in November 2026.

---

## Appendix C – Quality and testing

| Area | Tests | What is tested |
|---|---|---|
| Questionnaire | 20 | question order, going back, typos, numbers in words, edge cases, numbering |
| Plan | 11 | summary, plan structure, "no rights", grant amounts from day 31 and from day 41 |
| RAG and guard | 19 | Hebrew processing, FTS, RRF, hiding IDs, citations, "not sure", catching a cut-off answer |
| Crawler | 9 | allowlist, once a week, delay, stop on refusal, robots.txt |
| **Total** | **59** | `npm test`, no network and no models |

**In CI:** the tests run on every change. A push to main also runs a sample of 16 eval questions (every third), with an 85% threshold. The first run (05.12.2026) passed 15 of 16 (94%), with p50 4.1 s, p95 5.6 s and no unbacked amounts. The one failure was a Google overload reply (503), not a wrong answer: the eval tests the model without fallbacks, while the live site moves to the next model. The second run passed at only 88% and exposed two real faults. First, Gemini stopped mid-word after 18 tokens with no unusual finish reason; the code now catches a short answer cut mid-word, or a stream with no finish reason, and retries. Second, a correct answer cited Kol Zchut, which carries the same amounts, but the question accepted only Bituach Leumi; its source list was widened. After the fix the third run passed at 100%.

**Answer eval:** 48 questions in 9 categories. Each question defines what must appear, which sources, and the expected behaviour.

| Model | Questions | Passed | With a matching source | Unbacked amounts |
|---|---|---|---|---|
| **Gemini 3.5 Flash-Lite (main)** | 48 | **96%** | 98% | 1 |
| Gemini 3.5 Flash-Lite – CI run (sample) | 16 | 94% | 94% | 0 |
| Gemma 4 (sample) | 12 | 100% | 100% | 0 |
| gpt-oss-120b (before fixes) | 48 | 75% | 79% | 0 |

---

## Appendix D – Glossary

| Term | Meaning |
|---|---|
| **שמ"פ / צו 8** | Active reserve service / an emergency call-up; here, the war days between 7.10.23 and 31.12.25 |
| **Unit tier (מדרג)** | The unit's activity level (A+ = combat battalion … E = headquarters) |
| **Form 3010** | The IDF's certificate of reserve service periods |
| **C4** | A way to draw architecture in levels: context, containers, and the inside of a container (component) |
| **ADR** | Architecture Decision Record – a short record of a decision: what was chosen, what was rejected, and why |
| **SLO** | A measurable service objective, e.g. "95% of answers within 6 seconds" |
| **RAG** | Retrieval-Augmented Generation – a model answer based on passages retrieved from a corpus |
| **Embedding** | A numeric representation of a text's meaning, for similarity search |
| **BM25 / FTS5** | Keyword ranking / SQLite's full-text search engine |
| **RRF** | Reciprocal Rank Fusion – merging result lists by the rank in each |
| **Durable Object** | A Cloudflare object with persistent state and a unique identity |
| **Service binding** | A direct call between two components inside Cloudflare, without going over the internet |
| **SSE** | Server-Sent Events – a stream of events from the server to the browser |
| **Prefetch** | Running the search in code before calling the model |
| **Guardrail** | A check in code that limits or corrects what the model returns |
| **SRI / CSP** | An integrity check for an external library / a policy that sets where a page may load code from |
| **Neuron** | Workers AI's billing unit |

---

| Version | Date | Change |
|---|---|---|
| 1.0 | 26.11.2026 | First document |
| 1.1 | 28.11.2026 | Questionnaire edge cases, link fixes |
| 2.0 | 30.11.2026 | Overview, layered architecture, RAG, agent logic, parameters, security, performance and costs |
| 3.1 | 05.12.2026 | Risk round: CI with a quality gate, a structured log line per answer and per 3010 reading, p50 and p95 latency, SRI and CSP, the day-31/41 rule shown both ways, a "Decision" column in the risk table, the CI runs' results, and catching an answer cut off mid-word (chapter 4.2) |
| 3.0 | 30.11.2026 | New structure: context and requirements, context and container diagrams (C4), sequence diagrams for four critical processes, deployment and environments, data model and life cycle, permissions and data leaving the system, operations, ADRs, risks and open questions |
