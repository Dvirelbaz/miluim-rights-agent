# דיסקית – ארכיטקטורה טכנית
## איך הכול בנוי ואיך הכול עובד

| | |
|---|---|
| **גרסת מסמך** | 3.0 (טכני) |
| **תאריך** | 30.11.2026 |
| **גרסה באוויר** | Worker `miluim-rag`, גרסה `97f94680` |
| **קוד** | `rag/` – כל הנתיבים במסמך יחסיים לתיקייה הזו |
| **קהל יעד** | מפתחים שעובדים על הקוד |
| **מסמך סקירה (למנהלים)** | [OVERVIEW.he.md](OVERVIEW.he.md) |
| **English version** | [ARCHITECTURE.en.md](ARCHITECTURE.en.md) |

> **איך המסמך בנוי.** הוא נכתב בסגנון ARCHITECTURE.md המקובל בפרויקטים פתוחים (matklad, rust-analyzer), עם מה שמסמכים טכניים של סוכני AI מוסיפים (OpenHands, Anthropic, Onyx): מבט מלמעלה, נקודות כניסה, מפת קוד, ואז כל זרימה צעד אחרי צעד – מה נכנס למודל, באיזה סדר, באילו תקציבים, ומה קורה בכל כשל. לאורך המסמך מסומנים **חוקי ארכיטקטורה**: כללים שהקוד שומר עליהם ושאסור לשבור בלי החלטה מודעת.

---

## תוכן עניינים

1. מבט מלמעלה
2. נקודות כניסה
3. מפת קוד
4. תור שיחה אחד, צעד אחרי צעד
5. מצב השיחה
6. ניתוב הודעה
7. השאלון – מכונת מצבים
8. מנוע הזכאות והתכנית
9. לולאת הסוכן
10. הכלים
11. שכבת המודלים
12. אחזור (RAG)
13. סריקה, קליטה ורענון
14. טופס 3010 – מהקובץ ועד הפרופיל
15. הדף (צד הלקוח)
16. נושאים רוחביים
17. מדריך שינויים
18. כל חוקי הארכיטקטורה במקום אחד
- נספח – היסטוריית שינויים

---

## 1. מבט מלמעלה

דיסקית היא Worker אחד של Cloudflare (`miluim-rag`) שמגיש דף צ'אט סטטי ו-API. כל שיחה חיה ב-Durable Object משלה (`ChatSession`), שמריץ את כל הלוגיקה של התור ומזרים את התשובה לדף ב-SSE. יש שלושה סוגי עבודה:

1. **שאלה חופשית** → לולאת סוכן עם כלים: חיפוש היברידי במאגר (D1 + Vectorize), מנוע זכאות, מועדים. התשובה עוברת "שומר" בקוד.
2. **שאלון זכאות** → מכונת מצבים בקוד. המודל משמש רק להבנת תשובה ארוכה וחופשית. הסיכום ותכנית העבודה נבנים בקוד.
3. **טופס 3010** → נקרא ומושחר **בדפדפן**. לשרת מגיעים תאריכים וימים, או תמונה של הטבלה בלבד שמודלי ראייה קוראים.

ברקע, cron יומי מרענן את המאגר מ-3 אתרים ציבוריים דרך סורק מנומס.

```mermaid
flowchart LR
  subgraph Browser
    APP[app.js] --- DOCS[docs.js / service.js]
  end
  APP -->|POST /api/chat SSE| W[Worker index.js]
  DOCS -->|POST /api/document| W
  W --> LIM[(IpLimiter DO)]
  W --> CS[(ChatSession DO)]
  CS --> CONV[conversation.js]
  CONV --> INT[interview.js + core/]
  CONV --> AG[agent.js]
  AG --> LLM[llm.js chain]
  AG --> TOOLS[tools.js]
  TOOLS --> SRCH[search.js]
  SRCH --> D1[(D1 + FTS5)]
  SRCH --> VZ[(Vectorize)]
  TOOLS --> CORE[core/engine.js]
  W -->|cron| ING[ingest.js + polite.js]
  ING --> D1
  ING --> VZ
```

**חוק ארכיטקטורה – "ה-AI מבין, הקוד מחליט":** שום זכאות, סכום, תאריך או סדר שאלות לא נקבעים במודל. המודל מחלץ פרטים מטקסט (`understand.js`) ומנסח תשובה מתוצאות כלים (`agent.js`). כל השאר בקוד.

---

## 2. נקודות כניסה

### 2.1 API ציבורי (`src/index.js`)

| נתיב | גוף הבקשה | מגבלת גודל | תשובה |
|---|---|---|---|
| `POST /api/chat` | `{ sid, mid?, message, answer? }` | 8,000 תווים; `message` נחתך ל-1,500 | זרם `text/event-stream` |
| `POST /api/document` | `{ sid, periods?, confirmed? }` או `{ sid, image }` | 4.5MB | JSON: `{ periods, docType, totalDays, trusted, lines }` |
| `POST /api/reset` | `{ sid }` | 500 תווים | `{ ok: true }` |

- `sid` – מזהה שיחה שהדף יוצר: `^[a-zA-Z0-9-]{16,64}$`.
- `mid` – מזהה הודעה (`^[\w-]{8,64}$`), למניעת טיפול כפול (פרק 4.3).
- `answer` – תשובת כפתור: `{ field, value }` או `{ field, skip: true }`. מתקבל רק אם `field` קיים ב-`FIELDS`.
- כותרת `x-tester-key` – מפתח בודקים. נבדק בהשוואה בזמן קבוע מול הסוד `TESTER_KEY` (לפחות 24 תווים).

### 2.2 API ניהול ובדיקות

| נתיב | הרשאה | מה עושה |
|---|---|---|
| `POST /api/admin/ingest` | `Bearer ADMIN_TOKEN` | טעינת קטעים ועמודים (מהסקריפטים המקומיים) |
| `POST /api/admin/refresh?batch=N` | `Bearer ADMIN_TOKEN` | הרצת הרענון המתוזמן עכשיו |
| `POST /api/admin/rebuild-fts` | `Bearer ADMIN_TOKEN` | בניית אינדקס FTS5 מחדש מטבלת `chunks` |
| `POST /api/admin/unblock?host=` | `Bearer ADMIN_TOKEN` | שחרור אתר שחסם את הסורק (אחרי בדיקה ידנית) |
| `GET /api/admin/status` | `Bearer ADMIN_TOKEN` | ספירות, שינויים אחרונים, מצב הסורק, Vectorize |
| `GET /api/admin/search?q=&k=` | `Bearer ADMIN_TOKEN` | תוצאות `hybridSearch` גולמיות |
| `POST /api/eval` | רק כש-`ALLOW_EVAL=1` | תשובה אחת כ-JSON עם trace מלא (להערכה מקומית) |

כל נתיב אחר תחת `/api/` מחזיר 404. כל השאר מוגש מ-`public/` (binding `ASSETS`).

### 2.3 נתיבים פנימיים של `ChatSession`

| נתיב | מי קורא | מה עושה |
|---|---|---|
| `https://do/chat` | `/api/chat` | תור שיחה מלא, מחזיר SSE |
| `https://do/document` | `/api/document` | שומר את הקריאה ב-`state.doc` |
| `https://do/reset` | `/api/reset` | `storage.deleteAll()` |

### 2.4 Cron וסקריפטים

- **Cron** `17 3 * * *` → `scheduledRefresh(env)` (פרק 13).
- **סקריפטים מקומיים** (`scripts/`): `crawl.mjs` (סריקה לקובץ מטמון), `ingest.mjs` (טעינה דרך `/api/admin/ingest`), `eval.mjs` (הערכה דרך `/api/eval`), `docs-pdf.mjs` (ה-PDF של המסמכים).

---

## 3. מפת קוד

הפורמט: מה המודול עושה, הפונקציות המרכזיות, במה הוא תלוי, וחוקי ארכיטקטורה כשיש.

### `src/index.js` – כניסה, מגבלות, Durable Objects
נתיבים, `isTester`, `underIpLimit`, `class IpLimiter`, `class ChatSession` (טעינה, שמירה, `alarm` למחיקה, replay לפי `mid`), ו-`scheduled`. תלוי ב-`conversation.js`, `vision.js`, `ingest.js`.

**חוק ארכיטקטורה:** כתובת IP לא נשמרת. המונה נקרא לפי `SHA-256(ADMIN_TOKEN | ip | date)`.

### `src/conversation.js` – ניתוב תור
`converse({ env, state, message, answer, emit })`: מחליט מי מטפל בהודעה (פרק 6), ובסוף השאלון קורא ל-`buildSummary` / `buildPlan`. תלוי ב-`interview.js`, `understand.js`, `agent.js`, `plan.js`.

### `src/interview.js` – השאלון
`startInterview`, `nextQuestion`, `applyAnswer`, `countQuestions`, `recordStep`, `goBack`, `linkRoles`, `ack`, והביטויים `ELIGIBILITY_INTENT`, `EXTENDED_INTENT`, `AFFIRM`, `SELF_SERVICE`, `BACK_RE`, `NEVER_SERVED_RE`. תלוי ב-`core/engine.js`, `core/nlu.js`.

**חוק ארכיטקטורה:** כל תשובה נרשמת כ"צעד" (`recordStep`), כולל שדות שהועתקו ממנה. בלי זה "חזרה לשאלה הקודמת" לא יכולה לבטל אותה.

### `src/understand.js` – הבנת תשובה חופשית
`understand(env, { question, field, text })` → `{ answers, intent, askBack }`. קריאה אחת למודל, JSON בלבד, `temperature: 0`, עד 400 טוקנים. `SMALLTALK_RE` לשיחת חולין.

**חוק ארכיטקטורה:** מה שהמודל מחזיר עובר `sanitizeProfile`. ערך שלא מוכר לשדה נזרק.

### `src/agent.js` – לולאת הסוכן
`systemPrompt`, `runAgent`, `guard`, `fixScript`, `DECLINE_RE`. תלוי ב-`llm.js`, `tools.js`, `profile.js`.

### `src/llm.js` – ספקי מודלים
`availableChain`, `chat(env, chain, opts, log)`, `chatOpenAI`, `chatWorkers`, `PROVIDERS`, `DEFAULT_CHAIN`.

**חוק ארכיטקטורה:** כל ספק מחזיר את אותו מבנה: `{ text, toolCalls, usage, model, finishReason }`. מי שקורא ל-`chat` לא יודע איזה ספק ענה.

### `src/tools.js` – הכלים
`TOOL_DEFS`, `runTool`, `Citations`, `sanitizeProfile`. תלוי ב-`search.js`, `core/`, `public/service.js`.

**חוק ארכיטקטורה:** הכלים לא שולחים, לא מגישים ולא כותבים החוצה. הדבר היחיד שהם משנים הוא `state.profile` של השיחה.

### `src/search.js` – אחזור
`hybridSearch`, `vectorSearch`, `keywordSearch`, `rrf`, `embed`, `embedInput`.

### `src/text.js` – טקסט עברי ופרטיות
`cleanHebrew`, `tokens`, `queryTokens`, `indexText`, `stemText`, `ftsQuery`, `redactPII`, `sha1`. פונקציות טהורות – רצות גם ב-Worker וגם ב-Node.

### `src/plan.js` – סיכום ותכנית
`classify`, `buildSummary`, `buildPlan`, `profileLine`. תלוי ב-`core/engine.js`, `core/kb/forms.js`.

**חוק ארכיטקטורה:** הסיכום והתכנית לא עוברים דרך מודל. כל מספר ותאריך בהם מגיע מהמנוע.

### `src/vision.js` – קריאת תמונת 3010
`readServiceImage`, `fillDays`, `VISION_MODELS`, `DATA_URL`. תלוי ב-`core/periods.js`.

### `src/profile.js` – חילוץ פרטים בלי AI
`extractProfile(text)` (ביטויים רגולריים: "עשיתי 45 ימים", "לוחם", "שכיר"…), `isPersonal(text)`.

### `src/crawl.js`, `src/polite.js`, `src/ingest.js`, `src/kbchunks.js` – המאגר
פירוק HTML לקטעים, הסורק המנומס, טעינה ל-D1 ו-Vectorize, רענון, והפיכת `rights.js` לקטעים.

**חוק ארכיטקטורה:** כל בקשת רשת של הסורק עוברת דרך `createPoliteFetch` ב-`polite.js`. `crawl.js` אף פעם לא קורא ל-`fetch` בעצמו.

### `src/core/` – מנוע הזכאות
`engine.js` (`evaluate`, `evaluateRight`, `remainingFields`, `withDerived`, `noService`, `QUICK`), `nlu.js` (`parseAnswer`, `hebrewNumber`, `fuzzyChoice`, `looksLikeQuestion`), `periods.js` (`cleanPeriods`, `periodsScore`, `parseJSON`), ו-`kb/`: `rights.js` (36 זכויות), `fields.js` (22 שדות), `forms.js`, `sources.js`.

**חוק ארכיטקטורה:** `src/core/` לא מייבא כלום מחוץ ל-`src/core/` ולא קורא למודל או לרשת. הוא דטרמיניסטי לגמרי, ולכן אפשר לבדוק אותו בבדיקות יחידה.

### `public/` – הדף
`app.js` (צ'אט, SSE, כפתורים, שליחה חוזרת, איפוס), `docs.js` (PDF / Word / OCR / השחרה), `service.js` (תקופות וספירת ימים – משותף לדפדפן ולשרת), `plan-view.js`, `print.html` + `print.js`, `style.css`.

**חוק ארכיטקטורה:** תמונה לא מושחרת לא יוצאת מהדפדפן. `docs.js` שולח תמונה רק אחרי `tableBand` + השחרה + אישור המשתמש בתצוגה המקדימה.

---

## 4. תור שיחה אחד, צעד אחרי צעד

### 4.1 הרצף

```mermaid
sequenceDiagram
  participant B as app.js
  participant W as index.js
  participant L as IpLimiter
  participant C as ChatSession
  participant V as converse()
  B->>W: POST /api/chat {sid, mid, message, answer?}
  W->>W: readJSON (8KB), SID check, isTester
  W->>L: {kind:"chat", max:60|200}
  L-->>W: {ok}
  W->>C: /chat {message≤1500, answer, tester, mid}
  alt same mid as state.last.mid
    C-->>B: replay state.last.events (+ error "cut" if not done)
  else new message
    C->>C: daily count (40/conversation, 200 tester)
    C->>V: converse(state, message, answer, emit)
    V-->>B: SSE events
    C->>C: state.last.done = true, save(state), alarm +24h
  end
```

1. **הדף** יוצר `mid` חדש לכל הודעה ושולח `POST /api/chat`.
2. **ה-Worker** בודק גודל, `sid`, מפתח בודקים, ומגבלה יומית לפי IP (60, או 200 לבודק). בחריגה: `429 {error:"daily_limit"}`.
3. **`ChatSession`** טוען את `state`. אם `mid` זהה ל-`state.last.mid` – משדר שוב את האירועים השמורים (4.3). אחרת: מונה יומי לשיחה (40), `state.last = { mid, events: [], done: false }`.
4. **`converse`** רץ בתוך `ctx.waitUntil`, ופולט אירועים דרך `emit`. התשובה ל-HTTP חוזרת מיד, כזרם.
5. בסוף (גם בשגיאה): `state.last.done = true`, `save(state)` (שומר וקובע alarm ל-24 שעות), וסגירת הזרם.

### 4.2 אירועי SSE

כל אירוע הוא שורת `data: <JSON>` ואחריה שורה ריקה.

| `type` | שדות | נשמר ל-replay |
|---|---|---|
| `status` | `text` | לא |
| `delta` | `text` (חתיכת טקסט) | לא |
| `reset` | – | לא |
| `notice` | `text` | כן |
| `final` | `text`, `sources[]`, `unsure`, `declined`, `ungrounded[]`, `model`, `tools[]`, `usage`, `trace` | כן |
| `question` | `field`, `kicker`, `ack`, `text`, `hint`, `options[]`, `multi` | כן |
| `options` | `options[]` | כן |
| `plan` | `plan`, `open` | כן |
| `error` | `code` (`busy`, `cut`, `error`, `not_configured`…) | כן |

דוגמה לשאלה בשאלון:

```json
{"type":"question","field":"tzav8Days",
 "kicker":"בדיקת זכאות · שאלה 2 מתוך 10",
 "ack":"45 ימים",
 "text":"כמה ימי צו 8 עשית במלחמה?",
 "hint":"בין 7.10.23 ל-31.12.25 · ההגשה עליהם נסגרת ב-31.12.26",
 "options":[{"label":"0","answer":{"field":"tzav8Days","value":0}},
            {"label":"לא יודע/ת","answer":{"field":"tzav8Days","skip":true},"kind":"skip"},
            {"label":"מה זה צו 8?","kind":"q"},
            {"label":"↩️ חזרה לשאלה הקודמת","message":"חזרה לשאלה הקודמת","kind":"back"}],
 "multi":false}
```

דוגמה לתשובה סופית:

```json
{"type":"final","text":"תגמול נוסף על 2026 משולם אוטומטית ב-1.5.2027 [1].",
 "sources":[{"n":1,"url":"https://www.kolzchut.org.il/he/…","title":"…","source":"כל זכות","date":"30.8.2026","headings":[]}],
 "unsure":false,"declined":false,"ungrounded":[],
 "model":"gemini:gemini-3.5-flash-lite","tools":["search_sources"],
 "usage":{"prompt":4661,"completion":151}}
```

### 4.3 שליחה חוזרת בלי כפילות

- `emit` שומר כל אירוע חוץ מ-`delta` / `status` / `reset` ב-`state.last.events` (עד 40).
- אם החיבור נפל, הדף שולח **את אותה הודעה עם אותו `mid`** (פרק 15).
- אם ההודעה הראשונה הגיעה, השרת **לא מריץ אותה שוב**: הוא משדר את האירועים השמורים, ואם התור עוד לא הסתיים – גם `error: "cut"`.

**חוק ארכיטקטורה:** הודעה עם אותו `mid` מטופלת לכל היותר פעם אחת לכל שיחה.

---

## 5. מצב השיחה

`ChatSession` שומר אובייקט אחד במפתח `state`:

```json
{
  "history": [{"role":"user","content":"…"},{"role":"assistant","content":"…"}],
  "profile": {"days2026":45,"tzav8Days":120,"tier":"A+","_skipped":["days2025"]},
  "interview": {"phase":"quick","pending":"partner","asked":["days2026","tzav8Days"],
                "steps":[["days2026"],["tzav8Days"]],"done":false,"docApplied":true},
  "doc": {"periods":[{"from":"01/03/2026","to":"30/03/2026","days":30,"tzav8":false}],
          "docType":"טופס 3010 (אושר)","totalDays":null,"trusted":true},
  "offered": true,
  "day": "2026-11-30", "count": 7,
  "last": {"mid":"…","events":[],"done":true}
}
```

| שדה | מה | נקבע ב- |
|---|---|---|
| `history` | 8 ההודעות האחרונות; תשובות נשמרות בלי הפניות ועד 1,200 תווים | `agent.js`, `conversation.js` |
| `profile` | התשובות, לפי מפתחות `FIELDS`; `_skipped` = שדות שדולגו | `interview.js`, `tools.js` |
| `interview.phase` | `quick` / `all` | `startInterview` |
| `interview.pending` | השדה שנשאל עכשיו, או `null` | `nextQuestion` |
| `interview.asked` | שדות שכבר נענו או דולגו | `applyAnswer` ועוד |
| `interview.steps` | רשימת צעדים, כל צעד = מערך שדות (עד 30) | `recordStep` |
| `interview.docApplied` | האם 3010 כבר הוחל על הפרופיל | `conversation.js` |
| `doc` | הקריאה האחרונה של 3010 | `/document` |
| `day`, `count` | מונה יומי לשיחה | `ChatSession` |
| `last` | האירועים של התור האחרון, ל-replay | `ChatSession` |

**מחיקה:** כל `save` קובע alarm ל-24 שעות; `alarm()` מוחק הכול. `/reset` מוחק מיד. `IpLimiter` מוחק את המונים אחרי יומיים.

**בדפדפן** (`localStorage`): `rag-sid` (מזהה השיחה), `rag-plan` (התכנית האחרונה), `rag-plan-status-v2` (סטטוס לכל זכות), `rag-tester` (מפתח בודקים). כל גישה עטופה ב-`try/catch`, כדי שהדף יעבוד גם בגלישה פרטית.

---

## 6. ניתוב הודעה (`conversation.js`)

השאלה מנוקה קודם (`redactPII`, עד 1,500 תווים). אחר כך הבדיקות רצות לפי הסדר, והראשונה שמתאימה מסיימת את התור:

| # | תנאי | פעולה |
|---|---|---|
| 1 | `REGULAR_RE` ובלי המילה "מילואים" | `REGULAR_TEXT` + כפתור "אני עושה גם מילואים"; `pending = null` |
| 2 | יש שאלון ו-`BACK_RE` | `goBack` ואז `nextQuestion` עם "חוזרים לשאלה הקודמת" |
| 3 | `neverServed(q)` ולא שאלה | `days2026 = tzav8Days = days2025 = 0`, צעד אחד, `proceed` → סיום |
| 4 | יש `pending` | 6.1 |
| 5 | `ELIGIBILITY_INTENT` / `EXTENDED_INTENT` / "כן" אחרי הצעה / `SELF_SERVICE` / 3010 שנקרא | `startInterview`; פרטים ידועים, `extractProfile`, החלת 3010; `proceed` |
| 6 | `CAPABILITY_RE` | `CAPABILITIES` (טקסט קבוע) + כפתורים |
| 7 | `SMALLTALK_RE` | `runAgent({ smalltalk: true })` |
| 8 | כל השאר | `runAgent` מלא |

### 6.1 תשובה לשאלה פתוחה

```mermaid
flowchart TD
  A[pending field] --> B{EXTENDED_INTENT in quick?}
  B -->|yes| B1[phase = all, proceed]
  B -->|no| C{button answer, or ≤3 words, or spelled number?}
  C -->|yes| D[applyAnswer: parseAnswer in code]
  D -->|value / skip| P[proceed with ack]
  D -->|question / unclear| E
  C -->|no| E[understand.js: one LLM call, JSON]
  E -->|answers found| F[set fields, recordStep, linkRoles]
  F -->|askBack| G[runAgent side=true, then same question]
  F -->|no askBack| P
  E -->|smalltalk| H[runAgent smalltalk, then same question]
  E -->|question| G
  E -->|nothing| I[ask again with a hint]
```

`proceed(ackText)`: אם `nextQuestion` מחזיר שאלה – שולח אותה. אחרת – `done = true`, `buildSummary` → `final`, `buildPlan` → `plan` (או, כשאין שום זכות, כפתור "לתקן תשובות ולהתחיל מחדש").

---

## 7. השאלון – מכונת מצבים

### 7.1 שדות

`core/kb/fields.js` מגדיר 22 שדות. לכל שדה: `priority`, `type` (`number` / `choice` / `bool` / `multi`), `options`, `label`, `question`, `short` (הנוסח שמוצג), `hint`. למספרים יש תקרה: `NUMBER_MAX` (למשל `tzav8Days: 820`, `days2026: 366`, `kidsUnder14: 20`; ברירת מחדל 400).

### 7.2 בחירת השאלה הבאה – `remainingFields(p, phase)`

1. `p = withDerived(p)`: 0 ימים ב-2026 ⇒ `maxStreak2026 = 0`; 0 ימי צו 8 ⇒ `tzav8MaxStreak = 0`.
2. `evaluate(p)` → זכויות `possible` (חסר פרט), כל אחת עם `missing`.
3. **עצירה:** אין אף `possible` ושלושת השערים (`days2026`, `tzav8Days`, `days2025`) ידועים ⇒ `[]`.
4. **ניקוד:** כל שדה חסר מקבל +1 על כל זכות שהוא יכול לפתוח (+0.3 לזכות מסוג הוצאה).
5. **שדה פתוח:** לא דולג, אין לו ערך, ו-`relevant(f, p)` (למשל `combatLegacy` רק מ-30 ימי צו 8; `spouseWork` רק עם בן/בת זוג; `maxStreak2026` רק מ-10 ימים).
6. **`quick`:** `QUICK` לפי הסדר, רק שדות פתוחים שהם שער או שהניקוד שלהם גדול מ-0; אחריהם **שאלות המשך** – שדות חסרים של זכויות הוצאה שנבחרו.
7. **`all`:** כל שדה פתוח עם `priority ≤ 6` או ניקוד; מיון: יסוד (לפי `priority`) → לפי ניקוד → `expenses` אחרון.

```
QUICK = days2026, tzav8Days, days2025, tier, employment, partner,
        kidsUnder14, isStudent, combatLegacy, expenses
```

### 7.3 פענוח תשובה בלי AI – `parseAnswer(field, text)`

לפי הסדר:
1. `SKIP` ("לא יודע", "דלג") → `{ skip }`.
2. נראה כמו שאלה (`?` בסוף, או מתחיל ב"מה / איך / האם…") → `{ question }`.
3. **מספר:** ספרות (עד 3) → `hebrewNumber` ("ארבע מאות וחמש עשרה" = 415) → מילים בודדות ("חודש" = 30, "שבועיים" = 14). חיתוך ל-`numberMax`.
4. **כן/לא:** `YES` / `NO`.
5. **בחירה:** ביטויים לכל ערך (`CHOICES`), ואז `fuzzyChoice` – מרחק עריכה (כולל החלפת אותיות סמוכות) עד 1, או עד 2 למילים של 6 אותיות ומעלה; תיקו ⇒ אין ניחוש.
6. **בחירה מרובה:** "לא / אין / כלום" → `[]`; אחרת מילים לכל הוצאה (`EXPENSE_WORDS`).

**מתי הקוד מפענח ומתי המודל:** כפתור, תשובה של עד 3 מילים, או מספר במילים בכל אורך → `parseAnswer`. כל השאר → `understand.js`.

### 7.4 צעדים, חזרה, מונה

- `recordStep(state, fields)` – מוסיף צעד (עד 30). `applyAnswer` רושם `[field, ...linkRoles(state)]`. `linkRoles` מעתיק `combatLegacy ↔ combat2025` כשאחד ידוע.
- `goBack(state)` – מוציא את הצעד האחרון, מוחק את שדותיו מ-`profile`, מ-`asked` ומ-`_skipped`, ו-`done = false`.
- `countQuestions` – ב-`quick`: שדות `QUICK` שנענו + שאלות ההמשך שנענו אחרי צעד ה-`expenses`; סה"כ = נענו + נותרו + 1 אם `combatLegacy` עוד אפשרי. ב-`all`: כל מה שנענה.
- הכותרת: `בדיקת זכאות · שאלה N מתוך M`, או `שאלת המשך על ההוצאות · שאלה N מתוך M`. בדף: נענו = מלא, הנוכחית = חצי.

**חוק ארכיטקטורה:** המונה לא קופץ למעלה באמצע שאלות `QUICK`. הוא גדל רק אחרי שאלת ההוצאות, כשנוספות שאלות המשך.

---

## 8. מנוע הזכאות והתכנית

### 8.1 מבנה של זכות (`core/kb/rights.js`)

```js
{
  id: 'tagmul_nosaf', title: '…', category: 'automatic', provider: 'ביטוח לאומי',
  claim: 'auto' | 'apply' | 'auto_or_apply', kind?: 'expense', urgent?: true,
  summary: '…',
  check: (p) => [ [ok, label, field], … ],   // ok: true | false | null (לא ידוע)
  amount: (p) => 'כ-1,610 ₪ …',
  steps: (p) => ['…'], documents: (p) => ['…'],
  deadline: '…', sources: [S.kzExtra, …], form?: { url, … }
}
```

עוזרים לתנאים: `atLeast`, `tierIn`, `isTrue`, `oneOf`, `spent`, `combatCond`, `thresholdWithWar`. דוגמה – `thresholdWithWar(p, 40, …)`: אם `days2026 ≥ 40` → כן; אחרת אם `tzav8Days` לא ידוע → חסר `tzav8Days`; אחרת `days2026 > 0 && days2026 + tzav8Days ≥ 40` (מדיניות 2026: ימי המלחמה נספרים לסף).

### 8.2 סיווג

`evaluateRight(r, p)`: תנאי אחד `false` ⇒ `not_eligible`; יש `null` ⇒ `possible` עם `missing` (שדות) ו-`needs` (תיאורים); אחרת `eligible`. `evaluate(p)` מריץ את כל 36 הזכויות; אם `noService(p)` – כולן `not_eligible`.

### 8.3 מהסיווג לתכנית – `plan.js`

`classify(p)` מוסיף לכל זכות זכאית `kind`:
- `TIMING` (מתי תשלום אוטומטי מגיע, למשל `tagmul_nosaf` → 1.5.2027) → `auto` או `paid` (היה אמור להיכנס כבר).
- `INFO` (`job_protection`) → `info`.
- `claim: 'auto'` → `auto`; אחרת `apply`, עם התאריך הראשון מתוך `deadline`.
- `urgent` = `apply` וגם (`r.urgent` או עד 60 יום).

`buildPlan(state)` מחזיר:

```json
{ "profile": "45 ימים ב-2026 · 120 ימי צו 8 · מדרג א'+ · שכיר/ה", "createdAt": "2026-11-30",
  "total": 12450, "bankLink": "https://www.miluim.idf.il/",
  "actions":   [{ "id", "urgent", "title", "amount", "due", "dueLabel", "daysLeft", "provider",
                  "link", "formTitle", "topic", "steps", "documents", "sources" }],
  "automatic": [{ "id", "title", "amount", "label", "paid", "check", "sources" }],
  "know":      [{ "id", "title", "summary", "amount", "sources" }] }
```

`total` = סכום הערכים הסופיים (`firmValue`, רק סכום יחיד ולא טווח או תקרה) של `apply` ו-`auto`. `actions` ממוינות: דחוף קודם, ואז לפי מועד. ב-`automatic` – מה שהיה אמור להיכנס כבר (`paid`) קודם.

הקישור לכל בקשה: `formFields(r.id)` מ-`forms.js`; ל-`self_employed_tax_track` – `LINKS.kerenSelfEmployed`; ל-`tax_points` – `LINKS.taxPersonal`. מסמכים שמכילים ת"ז או פרטי בנק מסוננים מרשימת "מסמכים להכין".

---

## 9. לולאת הסוכן (`agent.js` – `runAgent`)

### 9.1 הרכבת ההקשר

```
[system]    systemPrompt(today) – 10 כללים
[...]       history.slice(-8)
[user]      השאלה (אחרי redactPII, עד 1,500 תווים)
[assistant] tool_calls של prefetch      ┐ לפי המצב
[tool]      תוצאות prefetch             ┘ (טבלה 9.2)
[user]      הנחיה למצב (side / smalltalk) – אם יש
```

**תקציב טיפוסי:** כ-4,600 טוקנים נכנסים ו-150 יוצאים לשאלה (ממוצע בהערכה). כל תוצאת כלי נחתכת ל-7,000 תווים; כל קטע מקור – עד 1,150 תווים; 5 קטעים בחיפוש.

### 9.2 prefetch – מה הקוד מריץ לפני המודל

| מצב | מתי | prefetch |
|---|---|---|
| מסמך | `state.doc` והשאלה מזכירה "העליתי / טופס 3010" | `read_document` (בכל מצב) |
| `smalltalk` | שיחת חולין | אין; הנחיה "עני בחום ובקצרה"; בלי כלים |
| `side` | שאלה באמצע השאלון | `search_sources`; הנחיה "2–4 שורות"; רק כלי החיפוש זמין |
| `prefetch` (ברירת מחדל) | שאלה חופשית | `search_sources`; `check_eligibility` אם `isPersonal(q)` וחולצו פרטים; `deadlines` אם יש מילות דחיפות |

לכל prefetch נוספות הודעת `assistant` עם `tool_calls` והודעת `tool` – בדיוק כאילו המודל ביקש אותן.

### 9.3 הלולאה

```
for step in 0..4:
  out = chat(chain, messages, tools = last step ? none : TOOL_DEFS)
  if out.toolCalls is empty: final = out.text; break
  take the first 3 calls → assistant message + one tool message per call
guard(final) → emit final; history += [q, stripCites(answer)[:1200]]
```

- טקסט שזרם לפני קריאת כלי נמחק בדף (`reset`).
- בצעד האחרון אין כלים, כך שהמודל חייב לענות.
- אם לא הגיעה תשובה – טקסט ברירת מחדל: "לא בטוח – לא הצלחתי להשלים תשובה…".

### 9.4 השומר – `guard(text, cites, toolText)`

1. `fixScript`: אותיות ערביות/פרסיות → האות העברית המקבילה; אותיות קיריליות/יווניות/סיניות שצמודות למילה עברית – נמחקות.
2. רצף של 9 ספרות → "[מספר מזהה הוסתר]". אלפים עם רווח ("5 808 ₪") → "5,808 ₪".
3. פורמטים חלופיים של הפניות (`【3†…】`) → `[3]`.
4. זיהוי סירוב (`DECLINE_RE`, פחות מ-400 תווים) – בסירוב מוחקים הפניות.
5. **מספור מחדש:** רק הפניות שקיימות ב-`Citations` נשארות, לפי סדר ההופעה: 1, 2, 3…
6. **סכומים:** כל סכום ב-₪ בתשובה חייב להופיע (בלי פסיקים) בטקסט של תוצאות הכלים; אחרת – אזהרה עם הסכומים.
7. **בלי מקור** (ולא שאלה חוזרת, לא סירוב, לא שיחת חולין, לא קריאת מסמך) → "⚠️ לא בטוח…".

**חוק ארכיטקטורה:** המשתמש רואה רק הפניות שמצביעות על תוצאה אמיתית של כלי בתור הזה.

---

## 10. הכלים (`tools.js`)

ההגדרות בפורמט OpenAI function calling. הסכמה של `check_eligibility` נבנית אוטומטית מ-`FIELDS` (מספר → `integer`, בחירה → `enum`, בחירה מרובה → `array`).

```json
{"type":"function","function":{
  "name":"search_sources",
  "description":"חיפוש במקורות הרשמיים… מחזיר קטעים עם מספר מקור ref לציטוט.",
  "parameters":{"type":"object","properties":{"query":{"type":"string"}},"required":["query"]}}}
```

| כלי | קלט | פלט |
|---|---|---|
| `search_sources` | `query` (עד 200 תווים) | `{ passages: [{ ref, source, title, heading, updated, text }] }` – 5 קטעים |
| `check_eligibility` | שדות פרופיל | `{ profile, eligible[], possible[≤8], questions_to_ask[≤3], note }`; ממזג לפרופיל |
| `read_document` | – | `{ found, docType, trusted, periods, days_by_year, longest_2026, tzav8_days, profile_updated, note }`; ממזג לפרופיל |
| `prepare_form` | `right_id` (enum) | `{ right, ref, link, form, topic_to_choose, amount, fields[], free_text_draft }` |
| `deadlines` | – | `{ today, urgent_until_2026_12_31[], your_rights[≤12], general[] }` |

**`Citations`:** רשם לכל תור. `add({url,…})` מחזיר מספר קבוע לכל URL (אותו URL = אותו מספר). הכלים מכניסים את המספר לתוצאה כ-`ref`, המודל מצטט `[ref]`, והשומר ממפה ומסנן.

---

## 11. שכבת המודלים (`llm.js`)

### 11.1 הגדרת השרשרת

`MODEL_CHAIN` = רשימת `provider:model` מופרדת בפסיקים:

```
gemini:gemini-3.5-flash-lite,
groq:openai/gpt-oss-120b,
workers:@cf/google/gemma-4-26b-a4b-it,
workers:@cf/mistralai/mistral-small-3.1-24b-instruct
```

`availableChain` משאיר רק ספקים זמינים: `workers` אם יש binding `AI`; אחרים אם הסוד שלהם קיים (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`).

### 11.2 קריאה לספק בפורמט OpenAI (Gemini, Groq)

| פרמטר | ערך |
|---|---|
| `max_tokens` | Gemini 3,000 (חלק הולך ל"חשיבה"); Groq 1,000 (מגבלת 8K טוקנים לדקה); אחרים 1,400 |
| `temperature` | 0.2 (בניסיון חוזר 0.5) |
| `reasoning_effort` | `low` ל-Gemini ול-gpt-oss |
| `stream` | `true`, עם `stream_options.include_usage` |
| `tool_choice` | `auto` כשיש כלים |

- **פענוח הזרם:** שורות `data:`; `delta.content` → `onDelta`; `delta.tool_calls` מצטברים לפי `index` (שם וארגומנטים מגיעים בחלקים); `usage` מ-`usage` או מ-`x_groq.usage`.
- **Gemini 3:** כל `tool_call` חייב "thought signature". חתימה שהמודל החזיר נשמרת ב-`extra_content`; לקריאות prefetch (שהקוד הריץ) נשלחת החתימה `skip_thought_signature_validator`. לספקים אחרים השדה נמחק.
- **שגיאות:** 429/503 → `RateLimited`; שגיאת HTTP אחרת → `Error`.

### 11.3 Workers AI

`env.AI.run(model, { messages, max_tokens, temperature, tools })`. למודלי "חשיבה" (`gemma-4`, `qwen3`…) – `enable_thinking: false` ועוד 1,500 טוקנים. שני מבני תשובה נתמכים (`response` / `choices`). `<think>…</think>` נמחק. שגיאות מכסה (`4006`, `neuron`, `quota`) → `quota`; עומס (`3040`, `capacity`) → `RateLimited`. אין זרימה – הטקסט נשלח בחתיכה אחת.

### 11.4 גיבוי – `chat(env, chain, opts, log)`

```
for model in chain:
  try:
    for attempt in 0..1:
      out = call(model)
      cut = no tool calls and (text < 8 chars or finishReason not in stop/tool_calls/eos/end_turn)
      if cut: onReset(); continue        # same model once more, temperature 0.5
      break
    if still cut or empty: raise
    return out
  except: log(fallback); onReset(); next model
raise last error
```

**זיהוי תקיעה:** כל קריאה מהזרם רצה מול טיימר של 20 שניות (`STALL_MS`). אין חתיכה חדשה ⇒ ביטול הזרם ומעבר למודל הבא.

---

## 12. אחזור (RAG)

### 12.1 טבלאות (`schema.sql`)

| טבלה | עמודות עיקריות | שימוש |
|---|---|---|
| `chunks` | `id`, `url`, `site`, `source`, `title`, `heading`, `topic`, `date`, `text` | הקטעים; `id` = `sha1(url#section.piece)[:20]`, וגם המזהה ב-Vectorize |
| `chunks_fts` | FTS5: `id`, `head`, `body`, `stems`; `unicode61 remove_diacritics 2` | חיפוש מילים |
| `pages` | `url`, `site`, `hash`, `status`, `checked_at`, `changed_at` | עמודים ורענון |
| `changes` | `at`, `url`, `kind`, `detail` | יומן שינויים |
| `crawl_hosts`, `fetch_log` | חסימה לפי אתר, זמן קריאה לפי URL | מצב הסורק |

### 12.2 עברית לחיפוש מילים (`text.js`)

- `cleanHebrew`: בלי ניקוד, מרכאות וגרשיים אחידים, רווחים מכווצים.
- `tokens`: ראשי תיבות בלי מרכאות (`שמ"פ` → `שמפ`), וכל מילה עברית גם **בלי תחילית** (`PREFIX`: ו ה ב ל מ ש כ וצירופים כמו "וה", "שב"). דוגמה: "למענק" → `למענק`, `מענק`.
- `STOPWORDS`: מילים בלי משמעות לחיפוש, כולל "מילואים" עצמה (מופיעה כמעט בכל קטע).
- `ftsQuery("מענק עוסקים צו 8")` →
  ```
  stems : "מענק עוסקים" OR stems : "עוסקים צו" OR stems : "צו 8" OR "מענק" OR "עוסקים" OR "צו" OR "8"
  ```
  צירופים סמוכים כביטויים בעמודת `stems` (כך "למענק העוסקים" מתאים), ואז כל מילה.
- דירוג: `bm25(chunks_fts, 0, 2.0, 1.0, 1.5)` – כותרת ×2, גוף ×1, `stems` ×1.5.

### 12.3 חיפוש היברידי – `hybridSearch(query, { k: 5, perUrl: 2 })`

1. `vectorSearch`: הטמעה של השאלה (`bge-m3`) → `VECTORIZE.query(topK: 20)`.
2. `keywordSearch`: FTS5 → 20 תוצאות. שני החיפושים במקביל; כשל באחד מחזיר רשימה ריקה.
3. **RRF:** `score(id) = Σ 1 / (60 + rank + 1)` על שתי הרשימות.
4. 30 המזהים המובילים נטענים מ-`chunks`; לכל היותר **2 קטעים מאותו עמוד**; עוצרים ב-5.
5. לכל תוצאה: `via` = `vector` / `keyword` / שניהם (לניפוי באגים).

ההטמעה של קטע בזמן קליטה: `title › heading` + שורה חדשה + הטקסט, עד 2,000 תווים (`embedInput`).

---

## 13. סריקה, קליטה ורענון

### 13.1 מ-HTML לקטעים (`crawl.js`)

- `SITES`: `btl` (עמודי שירות מילואים, עומק 2, עד 25 עמודים), `kolzchut` (14 עמודי זרע, עומק 1, עד 110, רק כתובות עם מילואים / צו 8 / 3010…), `miluim` (2 עמודים, דרך ה-API הציבורי של האתר).
- פירוק לפי כותרות; שורות "ראו גם" וחלקים קבועים (תפריטים, נגישות) מושמטים; מקטע קצר מ-40 תווים נזרק.
- `chunkSection`: קטעים של כ-900 תווים לפי שורות, מינימום 120, עם **שורת חפיפה אחת** – כך כותרת טבלה נשארת צמודה לשורות שאחריה.
- תאריך עדכון: ב"כל זכות" – "עודכן ב…" מהעמוד; אחרת – תאריך הסריקה.

### 13.2 הסורק המנומס (`polite.js`)

| כלל | מימוש |
|---|---|
| רק עמודים ציבוריים | `ALLOW` – ביטוי לכל אתר; `DENY` (`login`, `personal`, `account`, `token`…) נבדק לפני כל בקשה; רק `https` |
| מזוהה כבוט | `BOT_UA = miluim-rag-bot/1.0 (+https://zchuyot-miluim.pages.dev; …)`; `robots.txt` נקרא ומכובד |
| לאט | לפחות 10 שניות בין בקשות לאותו אתר (`MIN_DELAY_MS`) |
| פעם בשבוע | `fetch_log` – עמוד שנקרא ב-7 הימים האחרונים לא נקרא שוב (`TooSoon`) |
| עצירה בסירוב | סטטוס `401/402/403/407/429/451/503` או דף אתגר (`CHALLENGE`: Cloudflare, Incapsula, captcha) ⇒ `crawl_hosts.blocked_at`; שום בקשה נוספת לאותו אתר עד `/api/admin/unblock` |
| בלי זהות | GET בלבד, בלי עוגיות ובלי פרטי התחברות; הפניות (redirect) נבדקות מחדש מול הכללים |

### 13.3 קליטה ורענון (`ingest.js`)

- `upsertChunks`: באצוות של 25 – הטמעה, `VECTORIZE.upsert`, ושורות ב-`chunks` וב-`chunks_fts`.
- `refreshPage`: קריאה מנומסת → `sha1` של הטקסט → אם זהה ל-`pages.hash` רק מעדכנים `checked_at`; אחרת מוחקים את הקטעים הישנים, מכניסים חדשים, ורושמים `changes` (`new` / `changed`).
- `refreshKb`: אם ה-hash של `rights.js` (כקטעים) השתנה – מחליפים את קטעי `kb`. כך פריסה עם שינוי בזכויות מתעדכנת במאגר בלילה הבא.
- `scheduledRefresh({ batch: 8 })`: `refreshKb`, ואז עד 8 עמודים שלא נבדקו שבוע (הישנים קודם). אתר שחסם נעצר לשאר הריצה.

---

## 14. טופס 3010 – מהקובץ ועד הפרופיל

### 14.1 בדפדפן (`docs.js`, `service.js`)

| קובץ | מסלול |
|---|---|
| PDF עם שכבת טקסט | pdf.js → `periodsFromOfficial3010` (ביטוי `OFFICIAL_ROW`: שני תאריכים, ימים עם נקודה עשרונית, סוג קריאה; "חירום" = צו 8) → נשלחים **רק** `periods` |
| צילום / PDF סרוק | ציור על canvas (צלע ארוכה עד 1,800px) → הגדלה פי עד 3 (לרוחב 2,400px) ל-Tesseract `heb+eng` → מיפוי התיבות חזרה → `tableBand` → השחרה → תצוגה מקדימה → JPEG (עד 2.8MB) |
| Word | mammoth → טקסט → אותו מפענח |

**`tableBand(words, height)`:**
1. מילים שהן תאריך (`looksLikeDate`, או תאריך שנקרא בלי מפרידים – `misreadDate`).
2. **שורה בטבלה** = תאריך שיש **באותה שורה** עוד תאריך **וגם** מספר ימים (`^\d{1,3}([.,]\d)?$`). שורת "הנדון" עם טווח תאריכים לא נחשבת.
3. גובה שורה = חציון; פיצול לגושים (רווח של יותר מ-3 שורות = גוש חדש); **הגוש הגדול ביותר** הוא הטבלה.
4. הרחבה: כותרות עמודות עד 2.5 שורות מעל ("תאריך", "ימים"…), שורת "סה"כ" עד 2.5 שורות מתחת; חצי שורה שוליים.
5. אין לפחות 2 שורות ⇒ `no_table`, ושום דבר לא נשלח.

**השחרה:** כל מה שמעל ומתחת לרצועה; בתוך הרצועה – כל שורה שמתחילה במילה מ-`PERSONAL_LABEL` (שם, זהות, אישי, טלפון…); ובכל התמונה – `redact()` מכסה מילים רגישות (ת"ז, טלפון) שליד תווית מזהה.

### 14.2 בשרת

- `/api/document` עם `periods` → `cleanPeriods` (עד 40 שורות, החלפת התחלה/סיום אם הפוכים, ימים 1–400) – בלי מודל ובלי מגבלה יומית.
- עם `image` → בדיקת `DATA_URL` (jpeg/png/webp בלבד) → מגבלה של 5 ביום ל-IP → `readServiceImage`:

```
for model in [gemma-4, gemma-4, llama-4-scout, mistral-small-3.1]:
  reading = vision(model, VISION_PROMPT, image) → JSON → cleanPeriods
  score = 2·consistent_rows + (printed total matches ±2 ? 10 : 0) − 3·inconsistent_rows
  trusted = all rows consistent and total matches
  keep the best; stop at the first trusted
fillDays(best): a row without days takes them from another reading of the same dates
```

שורה עקבית = מספר הימים מתאים לטווח התאריכים (עד יום מעל, ועד 15% או 2 ימים מתחת).

### 14.3 מתקופות לפרופיל

`summarizePeriods`: ימים לפי שנה (מספר הימים המודפס כשהתקופה בתוך שנה אחת; אחרת חפיפה לפי תאריכים), הרצף הארוך ב-2026, וימי צו 8 בחלון 7.10.23–31.12.25. שורה שהיא "טווח מסכם" (ארוכה בהרבה מהימים שלה) לא נספרת.

`updatesFromPeriods(periods, profile)` → `raise(field, v)` רק אם `v > 0` ו-`v` גדול מהערך הקיים.

**חוק ארכיטקטורה:** ימים מ-3010 רק מעלים ערך קיים, אף פעם לא מורידים. טופס אחד מכסה לפעמים רק קריאה אחת.

---

## 15. הדף (צד הלקוח)

- **בלי framework ובלי build:** מודולי ES ב-`public/`, שהשרת מגיש כקבצים סטטיים. ספריות כבדות (pdf.js, Tesseract, mammoth) נטענות מ-CDN רק כשמעלים קובץ.
- **`ask(message, answer)`:**
  1. `mid` חדש; `fetch('/api/chat')` עם `x-tester-key` אם קיים.
  2. קריאת הזרם: פיצול לפי `\n\n`, `JSON.parse` לכל `data:`, ועדכון הממשק לפי `type` (בועה, כפתורים, הודעה, תכנית).
  3. נגמר בלי `final` או `question` ⇒ `cut`.
  4. **שליחה חוזרת:** `TypeError`, `network` או `cut` לפני תשובה ⇒ עד 8 ניסיונות. `waitForConnection` מחכה לאירוע `online`, או 1.5 שניות × מספר הניסיון (עד 8 שניות). "עצירה" מבטלת.
- **כפתורים:** `answer` (נשלח כ-`answer`), `message` (נשלח כטקסט), `toggle` / `confirm` (בחירה מרובה), `q` (שאלה), `plan`, `upload`, `restart`, `back`.
- **התכנית:** נשמרת ב-`rag-plan`; סטטוסים ב-`rag-plan-status-v2`. "הורדה כ-PDF" פותח את `print.html` בטאב חדש, שקורא את שניהם מ-`localStorage`. קישורים בו נפתחים בטאב חדש.
- **איפוס:** `/api/reset` ומחיקת המפתחות של הדף בלבד (`WIPE_KEYS`).

---

## 16. נושאים רוחביים

### 16.1 שגיאות

| קוד | מקור | מה המשתמש רואה |
|---|---|---|
| `daily_limit` (429) | `IpLimiter` / `ChatSession` | הגעת למכסה היומית |
| `busy` | כל המודלים עמוסים / מכסת ראייה | המודלים עמוסים, אפשר לנסות שוב או 1111 |
| `cut` | הזרם נגמר בלי תשובה | "התשובה נקטעה – אפשר לשלוח שוב" (אחרי שליחות חוזרות) |
| `not_configured` | אין אף מודל זמין | שגיאה כללית |
| `no_table` | `tableBand` לא מצא טבלה (בדפדפן) | לא נמצאה טבלה; שום דבר לא נשלח |
| `no_periods` (422) | אף מודל ראייה לא החזיר תקופות | לא הצלחתי לקרוא את הטבלה |
| `server_error` (500) | חריגה לא מטופלת | שגיאה כללית; פירוט רק כש-`ALLOW_EVAL=1` |

**חוק ארכיטקטורה:** בשגיאה של `converse` עדיין נשמר המצב ו-`last.done = true`, כך ששליחה חוזרת מקבלת את השגיאה ולא מריצה הכול שוב.

### 16.2 פרטיות

- `redactPII` (שרת, לפני כל מודל): ת"ז / מספר אישי / טלפון / חשבון ליד תווית → נקודות; טלפון ישראלי; 9 ספרות; 10 ספרות ומעלה; מייל. תאריכים מוגנים לפני ההחלפה ומוחזרים אחריה.
- `guard` מסתיר רצף של 9 ספרות גם בפלט.
- 3010 – פרק 14. לוגים לא כוללים תוכן הודעות.

### 16.3 הגדרות וסודות

| שם | סוג | שימוש |
|---|---|---|
| `MODEL_CHAIN` | var | שרשרת המודלים |
| `AGENT_MODE` | var | `prefetch` |
| `GEMINI_API_KEY`, `GROQ_API_KEY` | secret | ספקים חיצוניים |
| `ADMIN_TOKEN` | secret | נתיבי ניהול + המלח של מוני ה-IP |
| `TESTER_KEY` | secret | מכסת בודקים (200) |
| `ALLOW_EVAL`, `TEST_CHAT_LIMIT`, `TEST_DOC_LIMIT` | `.env` מקומי בלבד | הערכה ובדיקות |

### 16.4 ניטור וביצועים

- Workers Observability פעיל; לוגים: `refresh` (תוצאות ה-cron), `crawl guard` (כל החלטה של הסורק), כשלי חיפוש.
- `final` כולל `model`, `tools`, `usage` ו-`trace` (כל מעבר מודל וכל צעד).
- מדדים מההערכה (Gemini 3.5 Flash-Lite): 4.7 שניות בממוצע, כ-4,661 טוקנים נכנסים ו-151 יוצאים.

### 16.5 בדיקות והערכה

| קובץ | בדיקות | מה |
|---|---|---|
| `test/rag.test.js` | 18 | טקסט עברי, FTS, RRF, `redactPII`, השומר, פירוק HTML, `sanitizeProfile`, כלים |
| `test/interview.test.js` | 12 | סדר, חזרה, שגיאות כתיב, 3010 (טופס רשמי, טבלה בצילום), סדיר |
| `test/plan.test.js` | 10 | סיכום, מבנה התכנית, "אין זכויות" |
| `test/polite.test.js` | 9 | רשימה מותרת, שבועי, השהיה, עצירה, robots, הפניות |
| `test/edge.test.js` | 8 | "לא עשיתי בכלל", 0 ימים, מספרים במילים, חזרה אחרי 3010, מספור שאלות המשך, קישורים |

`npm test` = `node --test test/` – בלי רשת ובלי מודלים. **הערכה:** `scripts/eval.mjs` שולח 48 שאלות (`eval/questions.json`) ל-`/api/eval` מקומי, ו-`src/evalscore.js` מנקד: תוכן נדרש, מקור מתאים, התנהגות, וסכומים לא מעוגנים. דוח: `eval/report.md`.

---

## 17. מדריך שינויים

| רוצים | איפה | מה עוד |
|---|---|---|
| **זכות חדשה** | אובייקט ב-`core/kb/rights.js` (`check`, `amount`, `steps`, `documents`, `deadline`, `sources`) | `TIMING` ב-`plan.js` אם אוטומטית; טופס ב-`forms.js` אם יש; בדיקה ב-`test/plan.test.js`. המאגר מתעדכן לבד בלילה (`refreshKb`) |
| **שאלה חדשה** | שדה ב-`core/kb/fields.js` | `relevant()` ב-`engine.js` אם תלויה בתשובה אחרת; `NUMBER_MAX` למספר; `CHOICES` / `VOCAB` ב-`nlu.js` לבחירה; `NUMBER_CHIPS` / `HELP` ב-`interview.js` |
| **כלי חדש** | הגדרה ב-`TOOL_DEFS` ומימוש ב-`runTool` | `statusText` ב-`agent.js`; לשמור על "לקריאה בלבד"; להוסיף `ref` דרך `Citations` |
| **החלפת מודל** | `MODEL_CHAIN` ב-`wrangler.jsonc` | להריץ `scripts/eval.mjs` עם השרשרת החדשה לפני פריסה |
| **מקור חדש** | `SITES` ב-`crawl.js` + `ALLOW` ב-`polite.js` | רק עמודים ציבוריים; לבדוק `robots.txt`; `crawl.mjs` ואז `ingest.mjs` |
| **אירוע SSE חדש** | `emit` ב-`conversation.js` / `agent.js` | טיפול ב-`ask()` ב-`app.js`; להחליט אם נשמר ל-replay |
| **קישור הגשה** | `LINKS` ב-`core/kb/sources.js` | לבדוק בדפדפן אמיתי; `test/edge.test.js` |

---

## 18. כל חוקי הארכיטקטורה במקום אחד

1. ה-AI מבין ומנסח; זכאות, סכומים, תאריכים וסדר שאלות – רק בקוד.
2. `src/core/` דטרמיניסטי: בלי מודל, בלי רשת, בלי ייבוא מחוץ לתיקייה.
3. הסיכום ותכנית העבודה נבנים בקוד, לא במודל.
4. הכלים לקריאה בלבד; הם משנים רק את `state.profile` של השיחה.
5. כל מה שמגיע ממודל לפרופיל עובר `sanitizeProfile`.
6. המשתמש רואה רק הפניות לתוצאות כלים אמיתיות מהתור הזה.
7. כל ספק מודל מחזיר את אותו מבנה; הקוד שמעל לא תלוי בספק.
8. הודעה עם אותו `mid` מטופלת לכל היותר פעם אחת.
9. תמונה לא מושחרת לא יוצאת מהדפדפן; בלי טבלה – לא נשלח כלום.
10. ימים מ-3010 רק מעלים ערך, אף פעם לא מורידים.
11. כל תשובה בשאלון נרשמת כצעד, כולל מה שהועתק ממנה.
12. כתובת IP ותוכן הודעות לא נשמרים; מזהים מוסתרים לפני כל מודל.
13. כל בקשת רשת של הסורק עוברת דרך `polite.js`, וסירוב עוצר את האתר עד שחרור ידני.

---

## נספח – היסטוריית שינויים

| גרסה | תאריך | שינוי |
|---|---|---|
| 1.0–1.1 | 26–28.11.2026 | מסמך ראשון ועדכונים |
| 2.0 | 30.11.2026 | מבנה arc42 למנהלים – עבר ל-[OVERVIEW.he.md](OVERVIEW.he.md) |
| 3.0 | 30.11.2026 | מסמך טכני למפתחים: נקודות כניסה, מפת קוד, זרימות צעד אחרי צעד, חוזים, אלגוריתמים, חוקי ארכיטקטורה |
