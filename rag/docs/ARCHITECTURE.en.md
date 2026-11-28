# Diskit – an AI agent for IDF reservists' rights: architecture

> As of 26.11.2026 · live version: `4afe5672` · address: https://zchuyot-miluim.pages.dev
>
> Hebrew version: [ARCHITECTURE.he.md](ARCHITECTURE.he.md)

This document explains how the agent in `rag/` is built and how each part works. The classic agent (`classic/`) is a fully separate project and shares no files with this one.

---

## 1. In one sentence

A Hebrew chat site for reservists that answers rights questions **only from official sources, with a link for every claim**, and runs an **orderly eligibility questionnaire**. At the end it builds a **personal work plan**: what to submit, which documents, by when, and what arrives automatically. It can also read **form 3010** without any personal detail leaving the user's computer.

**Guiding principle:** the AI understands language and writes answers, but **never decides eligibility or computes amounts**. Every eligibility decision, amount and date comes from a deterministic rules engine in code (`src/core/`).

---

## 2. The big picture

```mermaid
flowchart LR
  U[Browser / phone<br/>public/*] -->|HTTPS| P[Cloudflare Pages<br/>zchuyot-miluim.pages.dev]
  P -->|service binding| W[Worker miluim-rag<br/>src/index.js]
  W --> CS[(Durable Object<br/>ChatSession<br/>one per conversation)]
  W --> IL[(Durable Object<br/>IpLimiter<br/>daily counters)]
  CS --> AG[Conversation + agent<br/>conversation.js / agent.js]
  AG --> LLM{{Model chain<br/>Gemini → Groq → Workers AI}}
  AG --> T[Tools<br/>tools.js]
  T --> S[Hybrid search<br/>search.js]
  S --> V[(Vectorize<br/>bge-m3 vectors)]
  S --> D[(D1<br/>chunks + FTS5)]
  T --> E[Eligibility engine<br/>src/core/]
  W --> VIS[Vision models<br/>Workers AI – 3010 photos]
  CRON[Cron 03:17 UTC daily] --> W
  W -->|polite.js: public pages only,<br/>weekly, slow, bot UA| SRC[btl.gov.il · kolzchut.org.il · miluim.idf.il]
```

| Component | What it is | Why |
|---|---|---|
| **Cloudflare Pages** – project `zchuyot-miluim` | The public address. Forwards every request to the Worker through a service binding (`pages/dist/_worker.js`). | A clean address with no personal name. The workers.dev address is off because it contained the name. |
| **Worker** `miluim-rag` | The server: serves the page files from `public/` and handles `/api/*`. | Runs in the cloud 24/7. No computer needs to be on. |
| **Durable Object `ChatSession`** | One object per conversation: history, profile (questionnaire answers), questionnaire state, 3010 reading. | Consistent, isolated conversation memory. Wiped automatically 24 hours after the last message. |
| **Durable Object `IpLimiter`** | Daily usage counters per network address, keyed by a hash rather than the address itself. | Protects the free model quotas. |
| **D1** `miluim-rag` | SQL database: source chunks, the FTS5 keyword index, page list, change log, crawler state. | Exact search for Hebrew terms ("צו 8", "מענק עוסקים"). |
| **Vectorize** `miluim-rag` | Meaning vectors (bge-m3) for every chunk. | Search by meaning, even when the wording differs. |
| **Workers AI** | Embeddings (bge-m3), fallback models, and vision models for 3010 photos. | Free, runs inside Cloudflare. |
| **Gemini / Groq** | The main language models, via API. | Free, with good Hebrew. |

---

## 3. File layout

```
rag/
├─ public/              the page (runs in the browser)
│  ├─ index.html        page structure and the opening message
│  ├─ app.js            the chat: sending, event stream (SSE), buttons, 3010 upload, data reset
│  ├─ plan-view.js      the "תכנית העבודה שלי" panel + printing to PDF
│  ├─ docs.js           reading documents in the browser: PDF, Word, photo (OCR), blacking out details
│  ├─ service.js        service periods: the official 3010 parser, counting days per year and צו 8
│  ├─ style.css         styling (dark mode, mobile and print included)
│  └─ _headers          security headers
├─ src/                 the server (Worker)
│  ├─ index.js          entry point: API routes, usage limits, Durable Objects, cron
│  ├─ conversation.js   routes each message: questionnaire answer / start questionnaire / small talk / free question
│  ├─ interview.js      the questionnaire: question order, buttons, answer parsing, counter
│  ├─ understand.js     the AI understands a free-text answer ("about a hundred and two days in a combat battalion")
│  ├─ agent.js          the agent: instructions, tool loop, guard on the answer
│  ├─ llm.js            model chain, fallback, streaming, handling cut-off or stalled answers
│  ├─ tools.js          the agent's tools + source numbering
│  ├─ search.js         hybrid search: vectors + keywords, merged with RRF
│  ├─ plan.js           the end-of-questionnaire message + building the work plan
│  ├─ vision.js         reading the 3010 table from a photo (vision models + consistency check)
│  ├─ profile.js        extracting details from a free sentence
│  ├─ text.js           hiding identifiers (ID, phone) in messages
│  ├─ crawl.js          splitting source pages into chunks by headings
│  ├─ polite.js         the crawler's guard: public pages only, weekly, slow, identified as a bot
│  ├─ ingest.js         loading chunks into D1 and Vectorize + the scheduled refresh
│  ├─ kbchunks.js       turning the rights knowledge base into searchable chunks
│  └─ core/             the eligibility engine (deterministic, no AI)
│     ├─ engine.js      eligible / possible (detail missing) / not eligible, and question order
│     ├─ nlu.js         parsing short answers without AI ("מאה ושתיים", "לוחם", "לא יודע")
│     ├─ periods.js     cleaning and scoring periods read from a photo
│     └─ kb/            the knowledge base
│        ├─ rights.js   every right: conditions, amount, steps, documents, deadline, sources
│        ├─ fields.js   the questions: wording, type, options, hint
│        ├─ forms.js    map of the official Aid Fund (קרן הסיוע) forms, field by field
│        └─ sources.js  source URLs, submission links and hotlines
├─ pages/               the Pages project: forwards everything to the Worker
├─ scripts/             local tools: crawl, ingest, evaluation, ask from the terminal
├─ test/                49 automated tests (node --test)
├─ eval/                evaluation questions and reports (eval/private is never committed)
├─ schema.sql           D1 table definitions
└─ wrangler.jsonc       Worker configuration and bindings
```

---

## 4. The path of one message

```mermaid
sequenceDiagram
  participant B as Browser (app.js)
  participant W as Worker (index.js)
  participant L as IpLimiter
  participant C as ChatSession
  participant X as converse()
  B->>W: POST /api/chat {sid, message, answer?}<br/>header x-tester-key (testing only)
  W->>L: daily counter for this address (hash)
  L-->>W: ok / limit reached (429)
  W->>C: /chat {message, answer, tester}
  C->>C: per-conversation counter (40/day)
  C->>X: converse(state, message)
  X-->>B: SSE stream: status · delta · final · question · options · plan · notice
  C->>C: save state, 24h wipe alarm
```

**Usage limits** (protecting the free quotas):

| Limit | Value | Where |
|---|---|---|
| Messages per network address per day | 60 | `IpLimiter` |
| Messages per conversation per day | 40 | `ChatSession` |
| Photo form readings per address per day | 5 | `IpLimiter` |
| With the tester key (`x-tester-key` = secret `TESTER_KEY`) | 200 messages | only the browser that holds the key |

The address itself is never stored. The counter key is a SHA-256 hash of a salt, the address and the date, and counters are deleted after two days.

**Events in the stream (SSE)** the page receives:

| Event | Meaning on the page |
|---|---|
| `status` | the "thinking…" / "searching the sources…" line |
| `delta` / `reset` | text as it is written / discarding text from a model that failed |
| `final` | the final answer after the guard, with numbered sources |
| `question` | a questionnaire question: header ("שאלה 3 מתוך 10"), confirmation of the previous answer, buttons |
| `options` | buttons under the message |
| `plan` | the work plan (saved in the browser, sometimes opened automatically) |
| `notice` | a small notice line |

---

## 5. Routing a message (`conversation.js`)

A message goes through these checks **in order**, and the first one that matches handles it:

1. **Is a questionnaire question pending?**
   - "שאלון מלא" in the middle of the quick questionnaire: switch to the full questionnaire at the same point.
   - A button, or a short answer of up to 3 words: code parses it without AI (`core/nlu.js`, including numbers in words and "לוחם").
   - Otherwise `understand.js`: the AI extracts every detail stated in the text, and detects whether it is also a question or small talk. For a question, the agent answers briefly from the sources, then the same question comes back.
2. **"מה את/ה יודע/ת לעשות?"** ("what can you do?"): a fixed answer, since there is no source to cite for it.
3. **Starting the questionnaire:** "מה מגיע לי", "בדיקת זכאות", "שאלון מלא", "כן" after the offer, a sentence about one's own service ("עשיתי השנה הרבה מילואים"), or a 3010 form that was just read.
4. **Small talk** ("מה קורה", "תודה"): a warm, short reply, with no search.
5. **A free question:** the full agent (section 6).

**After every free answer** buttons appear. Before the questionnaire has started they are "בדיקת זכאות מהירה", "שאלון מלא" and "יש לי טופס 3010". After it has ended they are "לתכנית העבודה" and "להמשיך עוד N שאלות".

---

## 6. The agent (`agent.js`)

- **Prefetch mode:** before the model starts, code already runs a source search on the question (and an eligibility check, if it states personal details). So a simple question needs one model call, and a weak model can't skip the search.
- **Tool loop:** up to 5 steps, up to 3 tool calls per step, with the last 8 messages as context.
- **Tools** (`tools.js`):

| Tool | What it does |
|---|---|
| `search_sources` | Hybrid search in the sources. Every result gets a source number `[n]`. |
| `check_eligibility` | Runs the eligibility engine on the profile and returns eligible / possible / not eligible, with the amounts. |
| `read_document` | Applies the periods read from form 3010 to the profile. |
| `prepare_form` | Field by field in the official Aid Fund form, what to fill in each. |
| `deadlines` | What is urgent to submit, by date. |

- **Instructions** (`systemPrompt`):
  - Answer only from tool results.
  - Add `[n]` after every fact.
  - With no source: "לא בטוח" and a referral to the 1111 hotline.
  - Copy dates exactly.
  - Never ask the user for their details; that is the questionnaire's job.
  - Never ask for an ID number or phone number.
  - An off-topic question gets a polite refusal.
- **The guard (`guard`)**, applied after every answer:
  - Fixes letters from another script that slipped into a Hebrew word ("הی" → "הי").
  - Hides identifiers.
  - Unifies citation formats, and keeps only the sources actually cited, renumbered.
  - Marks an answer as "⚠️ לא בטוח" when it has a shekel amount that isn't in the tool results, or no source at all.
  - Recognizes a polite refusal.

---

## 7. The models (`llm.js`)

- **The chain** (variable `MODEL_CHAIN`): `gemini-3.5-flash-lite` → Groq `gpt-oss-120b` → Workers AI `gemma-4-26b` → `mistral-small-3.1-24b`. All of them are free, and all are called in OpenAI format with streaming.
- **Automatic fallback:** if a model is busy or returns an error, the next one takes over, and any text already shown is cleared.
- **Cut-off answer:** an unusual finish (length / safety), or an answer of fewer than 8 characters, gets one more try on the same model, then falls back.
- **Stalled answer:** if no part of the answer arrives for 20 seconds, the stream is cancelled and the next model takes over. If a stream still ends with no answer, the page says "התשובה נקטעה – אפשר לשלוח שוב" ("the answer was cut off – send again").
- **Gemini 3:** every tool call requires a "thought signature". For calls the code runs itself (prefetch), the dummy signature documented by Google is sent.

---

## 8. Searching the sources (`search.js`)

- **Hybrid search:** up to 20 results from Vectorize, by meaning (`bge-m3` embeddings), and up to 20 from FTS5 in D1, by keywords (with Hebrew prefix stems). The two lists are merged with **Reciprocal Rank Fusion**, k=60. Exact terms are caught by the keywords, and other wordings by the vectors.
- **Chunks:** each page is split by headings into pieces of about 900 characters. Table header lines stay together with the rows that follow them.
- **The corpus today:** 1,185 chunks from 133 pages:

| Source | Chunks |
|---|---|
| Kol Zchut (kolzchut.org.il) | 990 |
| Miluim site (miluim.idf.il) | 88 |
| National Insurance (btl.gov.il) | 70 |
| The project's rights knowledge base (`kb`) | 37 |

---

## 9. The eligibility engine and the rights knowledge base (`src/core/`)

- **`rights.js`:** every right is an object with:
  - `check(p)`: a list of conditions on the profile. Each condition is yes, no, or "unknown" (detail missing).
  - `amount(p)`: the estimated amount.
  - `steps`, `documents`, `deadline` and `sources`.
  - `claim`: automatic or by application.
- **`engine.js`:** sorts every right into:
  - **Eligible:** all conditions are met.
  - **Possible:** a detail is missing to tell.
  - **Not eligible:** at least one condition is not met.

  It also sets the question order: core questions first, then the ones that unlock the most rights.
- **Key rules of the 2026 policy** that are implemented:
  - צו 8 (emergency call-up) days in the war period (7.10.23–31.12.25) count toward the 40- and 60-day thresholds.
  - Payments for 2026 service are paid **on 1.5.2027**.
  - Payments for 2025 service should have arrived **by 1.5.2026**.
  - The household grant was paid in September 2026.
  - An employee's pay for reserve days comes from the employer. A self-employed or unemployed person gets it from National Insurance.
- **`forms.js`:** a map of the official Aid Fund forms: the form's URL, the request topic to choose, and every field.

---

## 10. The questionnaire (`interview.js`)

- **One question at a time**, with answer buttons **and** free text, or a question in the middle.
- **The quick questionnaire: 10 questions.**
  1. Reserve days in 2026
  2. צו 8 days in the war
  3. Reserve days in 2025
  4. Unit tier (מדרג)
  5. Employment
  6. Family status
  7. Children under 14
  8. Student
  9. Role in the war (only after 30 or more war days)
  10. Expenses caused by reserve duty (multi-select, then "סיימתי לבחור", "done choosing")
- **Edge cases:** with no reserve days at all (0 in 2026, 0 צו 8, 0 in 2025) the questionnaire stops after the first three questions, with an explanation (which also says regular or career service does not count) and a "start over" button. "לא עשיתי מילואים בכלל" (or "אף פעם לא שירתתי במילואים") at any point sets all three to 0 and ends at once. A 0 for 2026 alone carries on, and says that the war days and 2025 are checked too. A number in words ("ארבע מאות וחמש עשרה") is read by code at any length. A soldier in regular or career service (a button on the first question, or in words) is told that the rights here are for reservists. Only questions that can still change something are asked.
- **Follow-up questions:** a selected expense adds the detail its refund depends on. For example, babysitter adds a question about the longest streak.
- **The full questionnaire:** every remaining question that still unlocks rights, such as children under 18, the partner's work, a birth, a child with special needs and a command role.
- **No duplicates:** the answer about the war role also answers "role in 2025" (`linkRoles`). Details already stated in the conversation, or read from the 3010, are not asked again.
- **The counter** ("שאלה 3 מתוך 10", "question 3 of 10") never jumps up mid-way.
- **Back one question:** "↩️ חזרה לשאלה הקודמת" (a button, or in words) undoes the last answer, including details copied from it, and asks it again.
- **Spelling mistakes:** in short answers, a word one or two letters away from a known answer is understood ("נשואי" → married). When in doubt, the question is asked again.
- **Dropped connection:** every message has an id. If the connection drops, the page resends it by itself when the connection is back, and the server – if the message already arrived – sends the reply it saved instead of handling it twice.

---

## 11. End of the questionnaire and the work plan (`plan.js`, `plan-view.js`)

- **A short closing message** (`buildSummary`): the details given, how many requests to submit (the most urgent one and its deadline), how many automatic payments, and the estimated amount still to come.
  - **After the quick questionnaire:** a choice between "לתכנית העבודה" (to the work plan) and "להמשיך עוד N שאלות" (continue with N more questions).
  - **After the full questionnaire:** a 10-second shrinking bar, then the plan opens by itself. The user can open it now or stay in the chat.
- **The plan** (`buildPlan`) is built in code from the eligibility engine, in three parts:

| Part | Content |
|---|---|
| `actions` | Rights to apply for. For each: amount, deadline ("X days left" on urgent ones), a button to the official form and the request topic, "what to do" and "documents to prepare". |
| `automatic` | What arrives by itself, and when. Payments that should already have arrived are marked 🔎, with "didn't arrive? hotline 1111". |
| `know` | Rights worth knowing about (e.g. protection from dismissal). |

- **A status per right:** טרם / בתהליך / בוצע (not yet / in progress / done). It is kept **only in the browser** (`localStorage`, key `rag-plan-status-v2`). Display order: to do (most urgent first), then in progress, then arrives automatically, then done.
- **Download as PDF:** the button opens a separate, designed print page (`print.html`, `print.js`) that reads the plan and statuses from the browser: a header band in the site colors, a summary card (total, requests, automatic, done), and a card per request with numbered steps and a tickable document checklist. Colors are kept in print and nothing floats, so it prints whole on phones too. "חזרה לצ'אט" closes the tab and returns to the open chat.

---

## 12. Form 3010 (`docs.js`, `service.js`, `vision.js`)

```mermaid
flowchart TD
  F[File uploaded] --> K{Type}
  K -->|PDF with text layer| T[Read in the browser<br/>pdf.js]
  T --> O[Official 3010 parser<br/>periodsFromOfficial3010]
  O --> PS[Only dates + day counts sent]
  K -->|Photo / scanned PDF| R[OCR in the browser<br/>Tesseract heb+eng]
  R --> B[Find the table:<br/>lines with two dates]
  B -->|not found| X[Nothing is sent]
  B --> M[Black out everything above/below the table<br/>+ ID / personal / phone numbers]
  M --> PV[Preview: exactly what will be sent]
  PV -->|Do not send| X
  PV -->|Send| VM[Vision models read the table<br/>Gemma 4 → Llama 4 Scout → Mistral]
  VM --> SC[Consistency check:<br/>rows vs dates, sum vs total]
  PS --> ED[Editable table in the chat:<br/>dates, days, צו 8, total]
  SC --> ED
  ED -->|✓ correct, continue| UP[Profile updated:<br/>days 2026 / 2025 / צו 8 / longest streak]
```

- **Official PDF:** the file is read entirely in the browser. Every row is read exactly as printed, including days with a decimal point and the call-up type: "חירום" counts as צו 8. Only dates and day counts are sent to the server.
- **Photo:** only the table of periods is sent, after blacking out on the computer, and only after the user has seen the blacked-out image and approved it. A table row is a line with two dates **and** a day count (a subject line with a date range doesn't count), and only the largest consecutive block of rows is the table; a line inside the table that mentions a name / ID / personal number / phone is painted over in full. If no table is found, nothing is sent. The image is not stored.
- **A preview on every upload:** a PDF (from which only dates and day counts are sent) shows the blacked-out image too before continuing.
- **The confirmation table:** changing a date immediately recounts that row's days and the total.
- **The vision models:** each reading gets a consistency score. Gemma gets a second try before falling back to the next model. A row missing its day count takes it from another reading of the same row.
- **The counting itself** is done in code, not by the model: days per year, צו 8 days within the war window, and the longest streak in 2026. A day count already known can only go up, never down.

---

## 13. Privacy and security

| Topic | What is done |
|---|---|
| Identifiers in messages | ID and phone numbers are hidden before the message reaches a model (`text.js`). The user is told about it. |
| Form 3010 | Personal details never leave the computer (section 12). |
| What is not collected | No sign-up, no name, no ID number, no email address. |
| Retention | A conversation is wiped 24 hours after its last message. Usage counters are deleted after two days. |
| Data reset | The "🗑️ איפוס נתונים" button deletes, after a confirmation, the conversation on the server, and in the browser the conversation id, the plan and the statuses. |
| Secrets | The Gemini and Groq keys, `ADMIN_TOKEN` and `TESTER_KEY` are Cloudflare secrets, and locally in `rag/.env`. None of them is committed to git. |
| Admin routes | `/api/admin/*` require `ADMIN_TOKEN`. `/api/eval` is open only with `ALLOW_EVAL=1`, i.e. locally only. |
| Address | The public address carries no personal name. The workers.dev address and preview URLs are off. The crawler, too, identifies itself to the sites with the public site address, not a name. |
| Tester key | `?tester=<key>` once saves the key in the browser and removes it from the address bar. There is no allow-list of IP addresses. |

---

## 14. Crawling and refreshing the sources (`crawl.js`, `polite.js`, `ingest.js`)

- **Sources:** National Insurance (reserve-service pages), Kol Zchut (reserve pages), and the Miluim site (the public API call its pages make themselves).
- **The crawler's rules** (`polite.js`) – every request goes through it:
  1. Public pages only, from an allow-list. Personal paths (login, personal zone, forms) are refused before any request is made. GET only, no cookies and no credentials.
  2. Every page at most once a week, and at least 10 seconds between requests to the same site.
  3. Always identified as a bot, and `robots.txt` is respected. The identification (`BOT_UA`): `miluim-rag-bot/1.0`, with the site address `https://zchuyot-miluim.pages.dev` as the contact, and no personal name.
  4. Any sign of refusal (403, 429, a challenge page) stops the site entirely until a person reviews it and unblocks it manually. No retries, no workarounds.
- **Scheduled refresh:** a daily cron at 03:17 UTC runs a batch. Pages read within the last week are skipped. Changes are recorded in the `changes` table.
- **Locally:** `node scripts/crawl.mjs`, then `node scripts/ingest.mjs <url> --site kb`, to update the corpus after a change in `rights.js`.

---

## 15. Where everything is kept

| Data | Where | How long |
|---|---|---|
| Conversation, profile, questionnaire state, 3010 reading | Durable Object `ChatSession` | 24 hours from the last message, or until a reset |
| Daily usage counters | Durable Object `IpLimiter` (hashed) | two days |
| Conversation id, work plan, statuses | browser `localStorage`: `rag-sid`, `rag-plan`, `rag-plan-status-v2` | until a reset or clearing browser data |
| Tester key | `localStorage`: `rag-tester` | until removed manually |
| Source chunks, pages, changes, crawler state | D1 | permanent, refreshed |
| Vectors | Vectorize | permanent, refreshed |
| 3010 image | not stored anywhere | – |

---

## 16. Running and maintenance

All commands run from the `rag/` folder:

| Task | Command |
|---|---|
| Tests | `npm test` (49 tests) |
| Local server | `npx wrangler dev --port 8788 --ip 127.0.0.1` (remote D1 and Vectorize) |
| Deploy | `npx wrangler deploy` (in PowerShell: `npx.cmd`) |
| New secret | `npx wrangler secret put <NAME>` |
| Update the corpus | `node scripts/crawl.mjs --from-cache`, then `node scripts/ingest.mjs https://zchuyot-miluim.pages.dev --site kb` |
| Quality evaluation | `node scripts/eval.mjs` (questions in `eval/questions.json`) |

- **Changes to the server or the page** need only a `wrangler deploy` of the Worker. The Pages project is just a pass-through and doesn't need redeploying.
- **Local only:** `ALLOW_EVAL=1` in `.env` lets tests raise limits (`TEST_CHAT_LIMIT`, `TEST_DOC_LIMIT`). The live site doesn't have this variable.

---

## 17. Known limitations

- **Free quotas:** if they run out, the site says the models are busy and points to the 1111 hotline.
- **Amounts:** some are estimates, such as cumulative counting with war days and role-based additions. The policy page contradicts itself on "from day 31" vs "from day 41", and the code uses day 31.
- **PDF on phones:** the print page was checked at iPhone screen size in a separate Chrome, not yet on real devices.
- **3010 photo:** the "סה"כ ימים" (total days) line stays visible only when it sits right under the table. Otherwise the sum of the rows isn't checked against the form's printed total.
- **Mobile support:** the whole interface is built for mobile, but most testing was done on a computer.
