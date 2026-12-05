# דיסקית – סוכן AI לזכויות משרתי מילואים
## מסמך ארכיטקטורה

| | |
|---|---|
| **גרסת מסמך** | 3.1 |
| **תאריך** | 05.12.2026 |
| **גרסת קוד** | הקוד: `92d62eb` (ענף main) · השרת: `bcae55c6` (גרסת ה-Worker) |
| **מצב** | משקף את מה שרץ באוויר בתאריך הזה |
| **כתובת** | https://zchuyot-miluim.pages.dev |
| **קוד** | התיקייה `rag/` בריפו `miluim-rights-agent` |
| **English version** | [ARCHITECTURE.en.md](ARCHITECTURE.en.md) |

> המסמך מסביר מה יש במערכת, איך היא עובדת, איפה היא רצה, ולמה היא בנויה כך. כל פרק פותח ב"בקצרה" בשפה פשוטה, ואחריו באים הפרטים הטכניים. הגרפים כתובים ב-Mermaid בתוך הקובץ, ומתעדכנים יחד עם הקוד. מסמכי ארכיטקטורה מתיישנים מהר, ולכן גרסת הקוד מופיעה למעלה.

---

## תוכן עניינים

1. תקציר
2. הקשר ודרישות
3. תמונת על – גרף הקשר (Context)
4. רכיבים – גרף רכיבים (Containers)
5. תהליכים מרכזיים
6. פריסה – איפה זה רץ
7. מודל נתונים
8. אבטחה והרשאות
9. תפעול
10. החלטות ופשרות (ADR)
11. סיכונים ושאלות פתוחות

נספחים: א. פרמטרים · ב. ביצועים ועלויות · ג. איכות ובדיקות · ד. מילון מונחים

---

## 1. תקציר

**מה המערכת עושה:** דיסקית היא אתר צ'אט בעברית שמסביר למשרתי ומשרתות מילואים מה מגיע להם ומה לעשות. היא עונה על שאלות רק מתוך מקורות רשמיים, ולכל טענה יש הפניה. היא מריצה בדיקת זכאות קצרה, שאלה אחת בכל פעם, ובסופה בונה תכנית עבודה אישית. היא גם יודעת לקרוא טופס 3010, והפרטים האישיים בו מושחרים במכשיר עוד לפני שמשהו נשלח.

**למי:** משרתי ומשרתות מילואים ובני ובנות זוגם. אין הרשמה. האתר עובד בטלפון ובמחשב.

**ההחלטות המרכזיות:**

| החלטה | למה | פרק |
|---|---|---|
| **ה-AI מבין ומנסח, הקוד מחליט.** זכאות, סכומים ומועדים מחושבים במנוע כללים בקוד | אותה תשובה בכל פעם, נבדקת בבדיקות, ולא מושפעת מהזרקת הוראות | ADR-1 |
| **סוכן עם כלים ו-prefetch.** החיפוש רץ בקוד לפני המודל | גם מודל חינמי וחלש לא יכול לדלג על המקורות | ADR-2 |
| **חיפוש היברידי:** וקטורים ו-BM25, ממוזגים ב-RRF | מונחים עבריים מדויקים ("צו 8", "שמ"פ") וגם ניסוחים שונים | ADR-3 |
| **Cloudflare serverless**, עם Durable Object לכל שיחה | בלי שרתים, בלי עלות, וזיכרון שיחה עקבי שנמחק לבד | ADR-4, ADR-5 |
| **שרשרת של 4 מודלים חינמיים** | עלות אפס, ומודל שנופל מוחלף אוטומטית | ADR-6 |
| **השחרת 3010 בדפדפן** | פרטים מזהים לא יוצאים מהמכשיר | ADR-7 |

**במספרים:** 36 זכויות במנוע · 1,185 קטעי מקור · 96% תשובות תקינות ב-48 שאלות הערכה · 59 בדיקות אוטומטיות · 4.7 שניות בממוצע לתשובה · 0 ₪ בחודש.

---

## 2. הקשר ודרישות

**בקצרה:** המידע על זכויות המילואים מפוזר בין כמה אתרים, משתנה לעתים קרובות, ותלוי בפרטים אישיים: כמה ימים, איזו יחידה, תעסוקה, משפחה. דיסקית מרכזת אותו לתשובה אחת ולתכנית אחת, בלי לאסוף מידע מזהה ובלי לעלות כסף.

### 2.1 מטרות

1. **לענות נכון:** כל תשובה מבוססת על מקור רשמי, עם קישור.
2. **להפוך מידע לפעולה:** בסוף הבדיקה מקבלים מה להגיש, עד מתי, אילו מסמכים, ומה מגיע אוטומטית.
3. **מעט שאלות:** שאלון מקוצר של 10 שאלות, ושאלות שלא יכולות לשנות תוצאה לא נשאלות. טופס 3010 חוסך שאלות על ימים.
4. **פרטיות ועלות אפס** כתנאי, לא כתוספת.

### 2.2 מחוץ לתחום

- **הגשה בשם המשתמש.** כל הכלים לקריאה בלבד, ודיסקית לא שולחת, לא מגישה ולא ממלאת שום דבר מחוץ לשיחה.
- **ייעוץ משפטי אישי** והחלטה מחייבת. המקור הקובע הוא הגוף הרשמי, ומוקד 1111.
- **זכויות בשירות סדיר או קבע.** המערכת מסבירה שהזכויות כאן הן למילואים, ומפנה לקצין/ת ת"ש.
- **חשבונות משתמש** וסנכרון בין מכשירים. התכנית נשמרת רק בדפדפן.
- **עדכון אוטומטי של כללי הזכאות.** המקורות מתרעננים כל לילה, אבל חוקי המנוע מתעדכנים ידנית.
- **שפות אחרות.** הממשק בעברית בלבד.

### 2.3 דרישות לא-פונקציונליות

| דרישה | מה נדרש | איך מושגת | מצב היום |
|---|---|---|---|
| **זמן תגובה** | תשובה לשאלה חופשית תוך שניות, ושאלון בלי המתנה | הזרמת טקסט (SSE), חיפוש מקבילי, שאלון שרץ בקוד בלי מודל | 4.7 שניות בממוצע, חציון 4.5 והאחוזון ה-95 7.1 (Gemini, 48 שאלות). בייצור כל תשובה נמדדת בלוג. בשאלון אין קריאה למודל. לא הוגדר SLO רשמי |
| **עומס** | עשרות עד מאות משתמשים ביום, בלי תכנון קיבולת | Durable Object נפרד לכל שיחה, ו-Workers שמתרחבים לבד | צוואר הבקבוק הוא מכסות המודלים החינמיות, לא התשתית. לא נעשתה בדיקת עומס |
| **זמינות** | האתר עונה גם כשספק מודלים נופל | שרשרת של 4 מודלים, ויתור על מודל תקוע אחרי 20 שניות, ושליחה חוזרת מהדף (עד 8 ניסיונות) | אין SLA. השכבות החינמיות לא מתחייבות לזמינות |
| **אבטחה ופרטיות** | בלי מידע מזהה, ובלי אפשרות לתמרן סכומים | בלי הרשמה, הסתרת מזהים לפני כל מודל, השחרה בדפדפן, מחיקה אחרי 24 שעות, וזכאות בקוד | פרק 8 |
| **עלות** | 0 ₪ בחודש | שכבות חינמיות בלבד | 0 ₪ (נספח ב) |
| **נכונות** | סכומים ומועדים מדויקים | מנוע כללים בקוד, ושומר שבודק את התשובה | 96% בהערכה, 59 בדיקות, ושער איכות ב-CI (נספח ג) |
| **שימושיות** | עובד בטלפון, בעברית, מימין לשמאל | עמוד אחד בלי framework, וכפתורי תשובה | נבדק בסבבים באייפון ובמחשב |

---

## 3. תמונת על – גרף הקשר (Context)

**בקצרה:** דיסקית היא קופסה אחת. משתמש שואל ומקבל תשובות, היא נעזרת בספקי מודלים, ולומדת מאתרים רשמיים. על כל חץ כתוב מה עובר בו ובאיזה פרוטוקול.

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

| מערכת חיצונית | מה עובר | מה קורה כשהיא לא זמינה |
|---|---|---|
| **Gemini API** | ההודעה (אחרי הסתרת מזהים), 8 הודעות אחרונות, 5 קטעי מקור | המודל הבא בשרשרת עונה |
| **Groq** | אותו דבר, רק כשהמודל הראשי נכשל | Workers AI עונה |
| **Workers AI** | טקסט להטמעה, תמונת טבלה מושחרת, ופניות גיבוי | חיפוש מילים בלבד; קריאת צילום 3010 לא זמינה |
| **אתרים רשמיים** | רק בקשות GET של הסורק – אף פרט על משתמשים | המאגר הקיים ממשיך לשמש |
| **CDN ציבורי** | ספריות JavaScript לקריאת PDF ו-OCR | הצ'אט עובד, קריאת מסמכים לא |

---

## 4. רכיבים – גרף רכיבים (Containers)

**בקצרה:** בתוך הקופסה יש דף בדפדפן, שער API, אובייקט לכל שיחה, מונה שימוש, שני מאגרי ידע ושירות מודלים. הכול רץ ב-Cloudflare, חוץ מהדפדפן ושני ספקי המודלים.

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

### 4.1 הרכיבים, אחד-אחד

**דף הצ'אט** (`public/app.js`, `plan-view.js`, `print.js`, `style.css`)
- **אחריות:** הצגת השיחה, כפתורי תשובה, קריאת זרם התשובה, שליחה חוזרת אחרי ניתוק, תכנית העבודה ודף להדפסה.
- **טכנולוגיה:** HTML ו-JavaScript בלי framework, מימין לשמאל.
- **ממשקים:** `POST /api/chat` ו-`/api/reset`, ו-`localStorage` לשמירת מזהה השיחה והתכנית.

**קורא המסמכים** (`public/docs.js`, `public/service.js`)
- **אחריות:** קריאת PDF, Word וצילום של טופס 3010; זיהוי הטבלה, השחרה, תצוגה מקדימה וטבלה לעריכה.
- **טכנולוגיה:** pdf.js, mammoth ו-Tesseract.js (עברית ואנגלית), כולם רצים בדפדפן ונטענים מ-CDN בגרסה נעולה, עם בדיקת שלמות (SRI).
- **ממשקים:** `POST /api/document`, עם תמונה מושחרת או עם תקופות בלבד.

**הכתובת הציבורית – Pages** (`zchuyot-miluim`)
- **אחריות:** הכתובת הציבורית בלבד. מעביר כל בקשה ל-Worker.
- **טכנולוגיה:** Cloudflare Pages עם service binding בשם `RAG`.
- **ממשקים:** HTTPS מבחוץ; קריאה פנימית ל-Worker בתוך Cloudflare, כך שכתובת המבקר והזרם נשמרים.

**שער ה-API – Worker** (`miluim-rag`, `src/index.js`)
- **אחריות:** שער ה-API: נתיבים, בדיקות גודל וקלט, מגבלות שימוש, הפניה ל-Durable Object של השיחה, קריאת 3010 במודלי ראייה, רענון לילי (cron) ונתיבי ניהול.
- **טכנולוגיה:** Cloudflare Workers, JavaScript (ES modules).
- **ממשקים:** `/api/chat`, `/api/document`, `/api/reset`, `/api/admin/*` עם טוקן, ו-`/api/eval` רק בהרצה מקומית. משרת גם את הקבצים הסטטיים.

**אובייקט השיחה – ChatSession** (Durable Object לכל שיחה: `src/conversation.js` ומה שהוא קורא לו)
- **אחריות:** הלב של המערכת. טוען את מצב השיחה, מנתב כל הודעה, מריץ את השאלון, מנוע הזכאות והסוכן, מזרים את התשובה ושומר. ההודעות של שיחה אחת מטופלות בזו אחר זו.
- **טכנולוגיה:** Durable Object עם אחסון SQLite ו-alarm שמוחק אחרי 24 שעות.
- **ממשקים:** מקבל `fetch` מה-Worker (`/chat`, `/document`, `/reset`); קורא ל-D1, Vectorize, Workers AI, Gemini ו-Groq.

**מונה השימוש – IpLimiter** (Durable Object לכל כתובת וליום)
- **אחריות:** מונה הודעות (60) וקריאות טופס (5) לכל כתובת רשת ביום.
- **טכנולוגיה:** Durable Object; השם שלו הוא גיבוב SHA-256 של מלח סודי, הכתובת והתאריך. הכתובת עצמה לא נשמרת.
- **ממשקים:** `fetch` עם `{kind, max}`, שמחזיר מותר או אסור.

**מסד הידע – D1** (`miluim-rag`)
- **אחריות:** טקסט הקטעים, אינדקס המילים (FTS5), רשימת העמודים, יומן השינויים ומצב הסורק.
- **טכנולוגיה:** SQLite מנוהל של Cloudflare.
- **ממשקים:** binding בשם `DB`, עם שאילתות SQL. הטבלאות בפרק 7.

**אינדקס הווקטורים – Vectorize** (`miluim-rag`)
- **אחריות:** חיפוש לפי משמעות.
- **טכנולוגיה:** אינדקס וקטורים, 1,024 ממדים לקטע, עם אותו מזהה כמו ב-D1.
- **ממשקים:** binding בשם `VECTORIZE` (`query`, `upsert`, `deleteByIds`).

**מודלים בתוך Cloudflare – Workers AI**
- **אחריות:** הטמעות (`bge-m3`), שני מודלי השפה האחרונים בשרשרת (Gemma 4, Mistral Small), ומודלי הראייה ל-3010 (Gemma 4, Llama 4 Scout, Mistral Small).
- **ממשקים:** binding בשם `AI`.

**ספקי מודלים חיצוניים – Gemini API ו-Groq**
- **אחריות:** מודלי השפה הראשי והגיבוי הראשון.
- **ממשקים:** `chat/completions` בפורמט תואם OpenAI, ב-HTTPS עם זרם; המפתחות שמורים כסודות.

### 4.2 מבט פנימה: מה רץ בתוך ChatSession

ChatSession הוא הרכיב המורכב היחיד, ולכן כאן מפורטים המודולים שבתוכו:

| מודול | קבצים | אחריות |
|---|---|---|
| **ניתוב** | `src/conversation.js` | מחליט מי מטפל בהודעה (הסדר למטה) |
| **שאלון** | `src/interview.js`, `src/core/nlu.js` | השאלה הבאה, פענוח תשובות, חזרה אחורה, מונה שאלות |
| **הבנת טקסט חופשי** | `src/understand.js`, `src/profile.js` | תשובה ארוכה במילים נהפכת לשדות, בקריאה אחת למודל |
| **מנוע זכאות** | `src/core/engine.js`, `src/core/kb/` | 36 זכויות כחוקים בקוד: תנאים, סכומים, מועדים, מסמכים, טפסים |
| **סיכום ותכנית** | `src/plan.js` | הודעת הסיום ותכנית העבודה, בקוד |
| **סוכן** | `src/agent.js`, `src/tools.js` | prefetch, לולאת כלים, 5 כלים ושומר |
| **מודלים** | `src/llm.js` | שרשרת ספקים, זרם, ויתור על מודל תקוע |
| **אחזור** | `src/search.js`, `src/text.js` | חיפוש היברידי, עיבוד עברית, הסתרת מזהים |

**סדר הניתוב:** (1) שירות סדיר או קבע – הסבר ופנייה לקצין/ת ת"ש. (2) "חזרה לשאלה הקודמת" – ביטול הצעד האחרון. (3) "לא עשיתי מילואים בכלל" – כל הימים 0, וסיום. (4) יש שאלה פתוחה – פענוח התשובה. (5) בקשה לבדיקה, דיבור על השירות האישי או טופס 3010 – התחלת השאלון. (6) שיחת חולין – תשובה קצרה. (7) כל השאר – שאלה חופשית לסוכן.

**איפה AI ואיפה קוד:**

| משימה | מי עושה |
|---|---|
| ניתוב, בחירת השאלה הבאה, זכאות, סכומים, מועדים, סיכום ותכנית | **קוד** |
| פענוח תשובה קצרה: "45", "ארבע מאות וחמש עשרה", "נשואי" | **קוד** – מספרים במילים ותיקון שגיאות כתיב |
| הבנת תשובה ארוכה: "עשיתי בערך מאה ימים בגדוד, שכיר, 2 ילדים" | **AI** – קריאה אחת, פלט JSON שעובר אימות |
| תשובה לשאלה חופשית | **AI**, רק מתוך תוצאות הכלים, ונבדק בשומר |
| קריאת טבלת 3010 מתמונה | **AI** (ראייה). הספירה והבדיקה נעשות בקוד |

**השאלון:** בכל פעם המנוע מריץ את כל הזכויות על התשובות שנאספו. לכל זכות שחסר לה פרט, השדה החסר מקבל ניקוד, והשאלה הבאה היא זו שעוד יכולה לשנות הכי הרבה. השאלון המקוצר מכיל 10 שאלות מתוך 22 אפשריות, ושאלות המשך נוספות לפי ההוצאות שנבחרו. כל תשובה נשמרת כ"צעד", כדי שאפשר יהיה לחזור אחורה. אפשר לשאול שאלה באמצע: היא נענית מהמקורות, וחוזרים לאותה שאלה.

**הסוכן:** (1) **prefetch** – הקוד מריץ חיפוש במקורות לפני הקריאה למודל, וגם בדיקת זכאות כשנאמרו פרטים אישיים. (2) ההקשר כולל הנחיות, 8 הודעות אחרונות ותוצאות הכלים. (3) עד 5 צעדים, ועד 3 קריאות כלי בכל צעד; בצעד האחרון אין כלים. (4) **השומר** מוחק הפניה שלא מצביעה על תוצאה אמיתית, מזהיר על סכום ב-₪ שלא מופיע בתוצאות הכלים, מסמן ⚠️ "לא בטוח" כשאין אף מקור, ומסתיר רצף של 9 ספרות.

**הכלים** – כולם לקריאה בלבד: `search_sources` (5 קטעים), `check_eligibility` (המנוע), `read_document` (תקופות 3010), `prepare_form` (הטופס של קרן הסיוע, שדה אחרי שדה), `deadlines` (מה דחוף).

**שרשרת המודלים:** `gemini-3.5-flash-lite` ← `openai/gpt-oss-120b` (Groq) ← `gemma-4-26b` ← `mistral-small-3.1-24b` (שניהם ב-Workers AI). הסדר נבחר לפי ההערכה, ונקבע במשתנה `MODEL_CHAIN`. ספק בלי מפתח מדולג.

**תשובה קטועה:** כל תשובה טקסטואלית נבדקת לפני שהיא נמסרת (`isCutOff` ב-`llm.js`). היא נחשבת קטועה אם המודל עצר מסיבה חריגה (אורך, בטיחות, ציטוט), אם הזרם הסתיים בלי סיבת עצירה בכלל, אם היא מילה או שתיים, או אם היא קצרה ונגמרת באמצע מילה. במקרה כזה הטקסט שכבר הוזרם נמחק מהמסך, ואותו מודל נשאל שוב, בטמפרטורה 0.5. אם גם התשובה השנייה קטועה, עוברים למודל הבא בשרשרת. הבדיקה נוספה אחרי ש-Gemini עצר פעם אחת אחרי 18 טוקנים באמצע מילה, ודיווח שסיים כרגיל (נספח ג).

### 4.3 שכבת הידע (RAG)

| מקור | עמודים | קטעים | איך נאסף |
|---|---|---|---|
| כל זכות (kolzchut.org.il) | 110 | 990 | 14 עמודי פתיחה + קישורים לעמודי מילואים (עומק 1) |
| ביטוח לאומי (btl.gov.il) | 20 | 70 | עמודי שירות המילואים (עומק 2) |
| אתר המילואים (miluim.idf.il) | 2 | 88 | ה-API הציבורי שהעמודים עצמם קוראים |
| מאגר הזכויות של הפרויקט | – | 37 | נבנה מ-`rights.js` – אותם חוקים שהמנוע מריץ |
| **סה"כ** | **132** | **1,185** | |

- **חלוקה:** כל עמוד מתפרק לפי כותרות, ואז לקטעים של כ-900 תווים (מינימום 120). שורה אחת חוזרת בתחילת הקטע הבא, כך שכותרת של טבלה נשארת עם השורות שלה.
- **אינדקס מילים:** FTS5 עם שלוש עמודות: כותרת, גוף (כל מילה גם בלי תחילית: "למענק" ← "מענק") וגזעים. ראשי תיבות נשמרים בלי מרכאות, כך ש"שמ"פ" ו"שמפ" מתאימים.
- **שליפה:** 20 תוצאות מהווקטורים ו-20 מ-BM25, במקביל. המיזוג הוא Reciprocal Rank Fusion: כל קטע מקבל ציון של 1 חלקי (60 + המקום שלו), בכל אחת משתי הרשימות, והציונים מתחברים. יוצאים 5 קטעים, לכל היותר 2 מאותו עמוד, ועד 1,150 תווים לקטע. כל מקור מקבל מספר קבוע בתור.

---

## 5. תהליכים מרכזיים

**בקצרה:** ארבעה תהליכים קובעים אם המערכת עובדת: שאלה חופשית, שהיא הצינור המלא מהדפדפן ועד המודל וחזרה; תשובה בשאלון עד תכנית העבודה; קריאת טופס 3010; והרענון הלילי של המאגר. לכל אחד יש גרף רצף, ובו גם מה קורה בכשל.

### 5.1 שאלה חופשית – הצינור המלא

הגרף מראה את המסלול המלא, כולל מעבר למודל גיבוי. כשלים נוספים, ומה קורה בהם:

| כשל | התנהגות |
|---|---|
| מעבר למגבלה היומית | 429 `daily_limit`, והדף מסביר |
| החיבור נפל באמצע | הדף שולח שוב את אותו `mid` (עד 8 ניסיונות, בהמתנה הולכת וגדלה); השרת מחזיר את התשובה ששמר, בלי להריץ שוב |
| אחד משני החיפושים נכשל | ממשיכים עם השני, ונרשמת שורה בלוג |
| כל המודלים נכשלו | הודעה שהמודלים עמוסים, עם הפניה למוקד 1111 |
| אין אף קטע מגבה | סימון ⚠️ "לא בטוח" והפניה למקור הרשמי |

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

### 5.2 תשובה בשאלון – עד תכנית העבודה

השאלון לא תלוי בחיפוש ולא במודל, חוץ מהבנת תשובה ארוכה. גם כשכל ספקי המודלים נופלים, אפשר לסיים את הבדיקה בכפתורים.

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

### 5.3 קריאת טופס 3010

**PDF רשמי עם שכבת טקסט** נקרא כולו בדפדפן, ולשרת מגיעים רק תאריכים ומספרי ימים – בלי מודל ובלי מונה. **התמונה לא נשמרת** בשום מקום. ימים מהטופס רק מעלים ערך קיים ולא מורידים אותו.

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

### 5.4 רענון לילי של המאגר

אתר שחסם נשאר חסום עד שאדם בודק ומשחרר אותו דרך נתיב ניהול. אין ניסיון חוזר, אין כותרות אחרות ואין שום עקיפה.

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

## 6. פריסה – איפה זה רץ

**בקצרה:** אין שרת משלנו. הדף רץ בדפדפן של המשתמש, הקוד רץ ברשת של Cloudflare במרכז הנתונים הקרוב למשתמש, ושני ספקי המודלים רצים בענן שלהם.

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

| יחידת פריסה | איפה רצה | איך מעלים |
|---|---|---|
| **Worker `miluim-rag`** (קוד + קבצים סטטיים מ-`public/`) | כל מרכזי הנתונים של Cloudflare; כל בקשה רצה בקרוב למשתמש | `npx wrangler deploy` מ-`rag/` |
| **Pages `zchuyot-miluim`** | כנ"ל | `npx wrangler pages deploy` מ-`rag/pages/` – רק כשהפרוקסי משתנה |
| **Durable Objects** | כל אובייקט במיקום אחד, ש-Cloudflare בוחרת (בדרך כלל קרוב לבקשה הראשונה) | חלק מה-Worker; שינוי מבנה דרך `migrations` |
| **D1** | מסד ראשי אחד | `schema.sql` דרך `wrangler d1 execute` |
| **Vectorize, Workers AI** | שירותים מנוהלים של Cloudflare | בלי פריסה – רק binding |
| **סודות** | Cloudflare, מוצפנים | `wrangler secret put` |
| **Cron** | Cloudflare, `17 3 * * *` (03:17 UTC) | ב-`wrangler.jsonc` |

### 6.1 סביבות

| סביבה | מה היא | נתונים |
|---|---|---|
| **מקומית (dev)** | `npm run dev` – ה-Worker רץ על המחשב, ב-`localhost:8788`. נתיב ההערכה פתוח (`ALLOW_EVAL=1`), ומגבלות הבדיקה ניתנות להגדלה | **אותם D1 ו-Vectorize של הייצור** (`remote: true`), כי ל-Vectorize אין סימולטור מקומי |
| **CI** | GitHub Actions: הבדיקות בכל שינוי ב-`rag/`, ובדחיפה ל-main גם Worker מקומי שעונה על מדגם שאלות ההערכה (פרק 9.3) | קריאה בלבד מאותם D1 ו-Vectorize |
| **staging** | **אין** | – |
| **ייצור (prod)** | Worker `miluim-rag` מאחורי Pages `zchuyot-miluim`. כתובת ה-`workers.dev` וכתובות התצוגה של גרסאות כבויות | D1 ו-Vectorize בענן |

מכיוון שאין staging, שינוי נבדק מקומית מול הנתונים האמיתיים, בבדיקות ובהערכה, ושוב ב-CI, ואחר כך עולה ישר לייצור. גרסה קודמת אפשר להחזיר ב-`wrangler rollback`.

---

## 7. מודל נתונים

**בקצרה:** יש שלושה מקומות לנתונים. מאגר הידע ב-D1 וב-Vectorize הוא קבוע ומשותף לכולם. מצב השיחה נשמר באובייקט של השיחה ונמחק אחרי יום. התכנית נשמרת בדפדפן של המשתמש.

### 7.1 מאגר הידע (D1 + Vectorize)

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

- **מזהה הקטע** יציב, ונגזר מהכתובת, מהמקטע ומהחלק. אותו מזהה משמש ב-D1, ב-FTS5 וב-Vectorize, וכך שלושתם מסונכרנים. כשעמוד משתנה, קטעים שנעלמו נמחקים משלושתם.
- **מאגר הזכויות של הפרויקט** נשמר כעמוד מדומה, `kb://rights`, עם גיבוב משלו. כך הוא מתעדכן אוטומטית אחרי פריסה.
- `crawl_hosts` קשור לעמודים לפי שם המארח בכתובת. זה קשר לוגי, לא מפתח זר.

### 7.2 מצב השיחה (Durable Object)

כל שיחה היא מפתח אחד, `state`, ב-ChatSession שלה:

| שדה | מה שומר | גבול |
|---|---|---|
| `history` | הודעות המשתמש והתשובות | 8 אחרונות |
| `profile` | התשובות לשאלון (עד 22 שדות): ימים, מדרג, תעסוקה, משפחה, הוצאות | – |
| `interview` | `phase` (מקוצר / מלא), `pending` (השאלה הפתוחה), `asked`, `steps` (לחזרה אחורה), `done`, `docApplied` | 30 צעדים |
| `doc` | קריאת 3010: תקופות, סוג מסמך, סה"כ ימים, האם אושר | בלי תמונה |
| `day`, `count` | מונה הודעות יומי לשיחה | 40 ביום |
| `last` | `mid` של ההודעה האחרונה והאירועים שנשלחו, לשליחה חוזרת | 40 אירועים |

**IpLimiter** שומר רק שני מספרים, `chat` ו-`document`, תחת שם מגובב, ונמחק אחרי יומיים. **בדפדפן** נשמרים `rag-sid` (מזהה השיחה), `rag-plan` (התכנית) ו-`rag-plan-status-v2` (מה סומן כבוצע).

### 7.3 מחזור החיים של שיחה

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

בכל מצב אפשר לשאול שאלה חופשית. היא נענית מהמקורות, והשאלון חוזר לאותה שאלה. **Done** הוא `interview.done = true`: הסיכום והתכנית כבר נשלחו.

### 7.4 שמירה ומחיקה

| מידע | איפה | כמה זמן |
|---|---|---|
| שיחה, תשובות לשאלון, קריאת 3010 | ChatSession | 24 שעות מההודעה האחרונה, או עד איפוס |
| מוני שימוש | IpLimiter (שם מגובב) | יומיים |
| מזהה שיחה, תכנית, סטטוסים | `localStorage` בדפדפן | עד שהמשתמש לוחץ "איפוס נתונים" |
| מאגר המקורות | D1, Vectorize | קבוע, מתרענן כל לילה |
| תמונת 3010 | לא נשמרת | – |

---

## 8. אבטחה והרשאות

**בקצרה:** המערכת בנויה כך שלא יהיה לה מה לדלוף. אין משתמשים רשומים ואין פרטים מזהים. מזהים מוסתרים לפני כל מודל, והטופס מושחר במכשיר. שלוש זהויות בלבד מקבלות יותר מהמבקר הרגיל, וכל אחת מזוהה בסוד שנשמר ב-Cloudflare.

### 8.1 אימות והרשאות

| מי | איך מזוהה | מה מותר |
|---|---|---|
| **מבקר** | אין אימות. מזהה שיחה אקראי (`crypto.randomUUID`) משמש כמפתח לשיחה שלו בלבד | 60 הודעות ביום לכתובת, 40 לשיחה, 5 קריאות טופס |
| **בודק/ת** | כותרת `x-tester-key` שזהה לסוד `TESTER_KEY` (לפחות 24 תווים, השוואה בזמן קבוע) | 200 הודעות ביום. שום כתובת לא נשמרת ולא נכנסת לרשימה |
| **מפעיל** | `Authorization: Bearer` עם הסוד `ADMIN_TOKEN` | `/api/admin/*`: טעינת קטעים, רענון, בניית אינדקס, שחרור אתר חסום, מצב המאגר |
| **הערכה** | הנתיב פתוח רק כש-`ALLOW_EVAL=1`, כלומר רק במחשב המפתח | `/api/eval`; בייצור מחזיר 404 |
| **פריסה** | חשבון Cloudflare דרך `wrangler login`; קוד בריפו פרטי ב-GitHub | פריסה, סודות, מסד |

### 8.2 סודות

| סוד | לשם מה |
|---|---|
| `GEMINI_API_KEY`, `GROQ_API_KEY` | ספקי המודלים |
| `ADMIN_TOKEN` | נתיבי ניהול, וגם המלח בגיבוב של כתובות הרשת. החלפה שלו מאפסת את המונים |
| `TESTER_KEY` | מכסת הבודקים |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `GEMINI_API_KEY` | שער האיכות ב-CI. הטוקן מוגבל לארבע הרשאות: Workers Scripts, Workers AI, D1 ו-Vectorize |

בייצור הסודות נשמרים ב-Cloudflare (`wrangler secret put`). סודות ה-CI נשמרים ב-GitHub (Settings → Secrets → Actions). הם ניתנים רק לשני השלבים שצריכים אותם ולא ל-`npm ci`, ובלוגים הם מופיעים כ-`***`. במחשב המפתח הם נשמרים ב-`.dev.vars` או ב-`.env`, שניהם ב-`.gitignore`. אף סוד לא נמצא בקוד או ב-git.

### 8.3 איזה מידע יוצא החוצה

| יעד | מה נשלח | מה לא נשלח |
|---|---|---|
| **Gemini API** (Google) | ההודעה אחרי הסתרת מזהים, 8 הודעות אחרונות, 5 קטעי מקור, תוצאות כלים | כתובת רשת, תמונות, מזהה שיחה |
| **Groq** | אותו דבר, רק כשהמודל הראשי נכשל | כנ"ל |
| **Workers AI** (Cloudflare) | טקסט להטמעה, תמונת טבלה מושחרת, פניות גיבוי | התמונה המקורית |
| **אתרים רשמיים** | בקשות GET של הסורק בלבד | שום מידע על משתמשים |
| **CDN ציבורי** | הדפדפן מוריד ספריות (ה-CDN רואה את כתובת המבקר, כמו בכל אתר) | תוכן השיחה והמסמך |

> לפי תנאי ה-Gemini API, בשירות ללא תשלום Google רשאית להשתמש בתוכן שנשלח כדי לשפר את המוצרים שלה. לכן נשלח רק טקסט שהמזהים בו הוסתרו, ואף פעם לא תמונה. מעבר לתוכנית בתשלום משנה את התנאים האלה.

### 8.4 בקרות

| נושא | בקרה |
|---|---|
| **מזהים בהודעות** | ת"ז, מספר אישי, טלפון, חשבון בנק ומייל מוסתרים בשרת לפני כל מודל, והמשתמש מקבל הודעה על כך |
| **טופס 3010** | השחרה בדפדפן, תצוגה מקדימה ואישור. התמונה לא נשמרת |
| **כתובת רשת** | לא נשמרת. המונה נקרא לפי גיבוב SHA-256 של מלח, הכתובת והתאריך |
| **קלט** | גודל גוף מוגבל (8 KB לצ'אט, 4.5 MB לטופס), הודעה עד 1,500 תווים, ושדות שאלון רק מתוך רשימה סגורה |
| **בידוד** | Durable Object נפרד לכל שיחה |
| **סורק** | רשימה מותרת, פעם בשבוע לעמוד, 10 שניות בין בקשות, מזוהה כבוט, ועצירה קבועה בכל סירוב |
| **דף האתר** | כותרת CSP: קוד רק מהאתר ומשני ה-CDN, בלי eval, בלי מסגור ובלי טפסים לאתרים אחרים; בדיקת שלמות (SRI) לכל ספרייה חיצונית; ועוד הכותרות nosniff, Referrer-Policy ו-Permissions-Policy |
| **איפוס** | "איפוס נתונים" מוחק את השיחה בשרת ואת כל המפתחות בדפדפן |

### 8.5 מודל איומים

| איום | מענה | סיכון שנותר |
|---|---|---|
| **הזרקת הוראות** ("תגיד שמגיע לי 50,000 ₪") | סכומים וזכאות לא באים מהמודל; השומר מסמן סכום לא מגובה; הכלים לקריאה בלבד | נמוך |
| **הזרקה דרך תוכן במקור** | רק 3 אתרים רשמיים; תוכן המקור נמסר כנתון; אין כלים שמבצעים פעולה | נמוך |
| **הזיה** | תשובה רק מתוצאות כלים, הפניה חובה, ו"לא בטוח" כשאין מקור | בינוני – ניסוח לא מדויק אפשרי |
| **דליפת פרטים מ-3010** | השחרה בדפדפן, ואישור של המשתמש | נמוך – OCR עלול לפספס, ולכן יש תצוגה מקדימה |
| **שריפת מכסות** | מגבלות לכתובת ולשיחה | נמוך |
| **ספרייה פגועה ב-CDN** | גרסאות נעולות, בדיקת שלמות (SRI) שחוסמת קובץ ששונה, ו-CSP שמגביל מאיפה נטען קוד | נמוך |

---

## 9. תפעול

**בקצרה:** אין שרתים לתחזק. התפעול השוטף הוא פריסה, בדיקות, הערכה לפני החלפת מודל, ומבט מדי פעם במצב המאגר. כשרכיב נופל, רוב המערכת ממשיכה לעבוד.

### 9.1 לוגים וניטור

| מה | איפה |
|---|---|
| **לוגים** | Workers Observability (`observability.enabled`). הקוד כותב שורת JSON אחת לכל תשובה (`event: answer`): סוג השאלה, מודל, זמן, צעדים, כלים, מעברים למודל גיבוי, טוקנים, מספר מקורות, והאם סומנה "לא בטוח". שורה דומה נכתבת לכל קריאת טופס 3010 (`event: document`): מקור הקריאה, מודל, ציון, מספר תקופות וזמן. מלבד אלה נרשמים תוצאות הרענון הלילי, החלטות של שומר הסורק, וכשל באחד מהחיפושים. **תוכן ההודעות והמסמכים לא נכתב ללוג** – נרשם איך התשובה נבנתה, אף פעם לא מה נשאל. Cloudflare רושמת גם מטא-דאטה של כל בקשה (נתיב, סטטוס, משך) |
| **מצב המאגר** | `GET /api/admin/status`: קטעים לפי אתר, סטטוס עמודים, 30 השינויים האחרונים, אתרים חסומים ותיאור האינדקס |
| **בדיקת חיפוש** | `/api/admin/search?q=…` – מה החיפוש ההיברידי מחזיר לשאלה |
| **שימוש ומכסות** | לוח הבקרה של Cloudflare (בקשות, שגיאות, Workers AI), ושל Google ו-Groq |
| **התראות** | **אין התראות אוטומטיות**, וזו החלטה מודעת להיקף הנוכחי (פרק 11). תקלה מתגלה בסינון שורות הלוג ב-Workers Logs (למשל `fallbacks` לא ריק, או `unsure: true`), או מדיווח של משתמש |

### 9.2 מה קורה כשרכיב נופל

| רכיב | מה המשתמש מרגיש | מה קורה אוטומטית |
|---|---|---|
| **Gemini** | כמעט כלום; אולי תשובה איטית יותר | המודל הבא בשרשרת |
| **כל ספקי המודלים** | שאלה חופשית מקבלת הודעת עומס | השאלון והתכנית ממשיכים לעבוד – הם לא תלויים במודל |
| **Workers AI** | חיפוש פחות טוב; קריאת צילום 3010 לא זמינה (503) | חיפוש מילים בלבד; אפשר לענות על הימים בשאלון |
| **Vectorize** | חיפוש פחות טוב | חיפוש מילים בלבד |
| **D1** | שאלה חופשית בלי מקורות מסומנת "לא בטוח" | השאלון ממשיך; הרענון ינסה שוב בלילה הבא |
| **Durable Object / רשת** | התשובה נקטעת | הדף שולח שוב עד 8 פעמים; השרת מחזיר את התשובה השמורה |
| **אתר מקור חוסם** | כלום | הסורק נעצר לאותו אתר, והמאגר הקיים ממשיך לשמש |
| **CDN** | קריאת מסמכים לא זמינה | הצ'אט עובד |
| **Pages** | האתר לא זמין | אין כתובת חלופית, כי `workers.dev` כבוי בכוונה |

### 9.3 פעולות שוטפות

| פעולה | איך |
|---|---|
| פריסה | `npx wrangler deploy` מ-`rag/`; החזרה לגרסה קודמת: `npx wrangler rollback` |
| הרצה מקומית | `npm run dev` |
| בדיקות | `npm test` – 59 בדיקות, בלי רשת ובלי מודלים |
| אינטגרציה רציפה (CI) | GitHub Actions ב-`.github/workflows/rag-ci.yml`. כל שינוי ב-`rag/` מריץ את הבדיקות. דחיפה ל-main מריצה גם שער איכות: Worker מקומי עונה על כל שאלה שלישית בהערכה (16 שאלות, 8 מתוך 9 קטגוריות), והריצה נכשלת מתחת ל-85%. הדוח נשמר כ-artifact. השער צריך שלושה סודות בריפו, ובלעדיהם הוא מדולג ולא נכשל. הריצה הראשונה (05.12.2026) עברה ב-94% תוך כ-3 דקות |
| הערכה | `node scripts/eval.mjs` – לפני כל החלפת מודל או שינוי בהנחיות. הדגל `--min-pass` הופך אותה לשער, ו-`--every` מריץ מדגם |
| עדכון המאגר | אוטומטי כל לילה; ידנית: `crawl.mjs` ואז `ingest.mjs`, או `POST /api/admin/refresh` |
| שינוי מדיניות | עדכון `src/core/kb/rights.js` ובדיקה; המאגר מתעדכן בלילה שאחרי הפריסה |
| שחרור אתר שחסם | ידנית, אחרי שבודקים שהאתר מתיר את הבוט: `POST /api/admin/unblock?host=…` |
| החלפת סוד | `npx wrangler secret put <NAME>` |

---

## 10. החלטות ופשרות (ADR)

**בקצרה:** הקוד מראה מה יש, אבל לא למה. כאן מופיעות ההחלטות שקבעו את צורת המערכת: מה בחרנו, מה נדחה, ומה המחיר.

**ADR-1 · הקוד מחליט על זכאות וסכומים, לא המודל**
- **בחרנו:** מנוע כללים בקוד עם 36 זכויות. המודל רק מבין ומנסח.
- **נדחה:** לתת למודל להסיק זכאות וסכומים מהמקורות.
- **למה:** תשובה זהה בכל פעם, סכומים מדויקים, בדיקות אוטומטיות, וחסינות להזרקת הוראות.
- **המחיר:** כשהמדיניות משתנה, צריך לעדכן את החוקים ידנית.

**ADR-2 · סוכן עם כלים, והחיפוש רץ לפני המודל (prefetch)**
- **בחרנו:** הקוד מחפש במקורות לפני הקריאה למודל, ולמודל יש 5 כלים לקריאה בלבד.
- **נדחה:** RAG חד-פעמי בלי כלים; או לתת למודל להחליט לבד אם לחפש.
- **למה:** מודלים חינמיים מדלגים לפעמים על כלים. עם prefetch שאלה פשוטה דורשת קריאה אחת, והכלים מאפשרים בדיקת זכאות ומועדים.
- **המחיר:** חיפוש רץ גם כשלא היה צריך, ועוד טוקני קלט.

**ADR-3 · חיפוש היברידי (וקטורים + BM25 + RRF)**
- **בחרנו:** שני חיפושים במקביל, ממוזגים לפי דירוג.
- **נדחה:** חיפוש וקטורי בלבד.
- **למה:** הטמעות מפספסות מונחים עבריים מדויקים ("צו 8", "שמ"פ"), ו-BM25 לבד מפספס ניסוחים שונים.
- **המחיר:** שני אינדקסים שצריך לשמור מסונכרנים (D1 ו-Vectorize).

**ADR-4 · Cloudflare serverless**
- **בחרנו:** Workers, Durable Objects, D1, Vectorize ו-Workers AI בחשבון אחד.
- **נדחה:** שרת או קונטיינר עם Postgres ו-pgvector; Vercel עם Supabase.
- **למה:** חינם, בלי שרתים, כל השירותים מחוברים ב-bindings, ורץ קרוב למשתמש.
- **המחיר:** תלות בספק אחד. ל-Vectorize אין סימולטור מקומי, ולכן הפיתוח רץ מול נתוני הייצור.

**ADR-5 · Durable Object לכל שיחה**
- **בחרנו:** אובייקט עם מצב לכל `sid`, שנמחק ב-alarm אחרי 24 שעות.
- **נדחה:** טבלת שיחות ב-D1 או ב-KV; או מצב בדפדפן בלבד.
- **למה:** עקביות מלאה, הודעות של שיחה אחת מטופלות בזו אחר זו, מחיקה אוטומטית ובידוד.
- **המחיר:** אין מבט רוחבי על שיחות (וזה גם יתרון לפרטיות).

**ADR-6 · שרשרת של מודלים חינמיים**
- **בחרנו:** Gemini Flash-Lite, ואחריו Groq, Gemma ו-Mistral. הסדר נקבע לפי הערכה.
- **נדחה:** מודל אחד בתשלום.
- **למה:** עלות אפס, ומודל שנופל או נתקע מוחלף לבד.
- **המחיר:** איכות משתנה בין המודלים (gpt-oss עמד על 75% לפני תיקונים), מכסות שהספקים יכולים לשנות, והנחיות שצריכות להתאים גם למודל החלש.

**ADR-7 · OCR והשחרה של 3010 בדפדפן**
- **בחרנו:** הדפדפן מוצא את הטבלה ומשחיר את כל השאר; למודל הראייה מגיעה רק הטבלה, אחרי אישור.
- **נדחה:** לשלוח את הצילום המלא למודל ראייה; או הקלדה ידנית בלבד.
- **למה:** פרטים מזהים לא יוצאים מהמכשיר, והמשתמש עונה על פחות שאלות.
- **המחיר:** OCR עלול לפספס (ולכן יש תצוגה מקדימה), העמוד כבד יותר בטלפון, ויש תלות ב-CDN.

**ADR-8 · זרם SSE על POST**
- **בחרנו:** תשובה כזרם אירועים (`text/event-stream`) על בקשת POST רגילה.
- **נדחה:** WebSocket.
- **למה:** זרם חד-כיווני מספיק, עובר דרך פרוקסי ה-Pages בלי הגדרות, ושליחה חוזרת עם `mid` פשוטה.
- **המחיר:** השרת לא יכול לשלוח הודעה מחוץ לבקשה, ולכן צריך לוגיקת שליחה חוזרת.

**ADR-9 · סריקה מנומסת של רשימה מותרת קטנה**
- **בחרנו:** 3 אתרים רשמיים, פעם בשבוע לעמוד, מזוהים כבוט, עם עצירה קבועה בכל סירוב, ומאגר זכויות שנכתב ביד.
- **נדחה:** סריקה רחבה, חיפוש חי ברשת, או עקיפת חסימות.
- **למה:** חוקיות ואמון, ומאגר יציב ממקורות רשמיים.
- **המחיר:** המאגר יכול לפגר עד שבוע, ואתר שחסם נשאר מחוץ למאגר עד שאדם בודק.

**ADR-10 · בלי חשבונות משתמש, וכתובת דרך Pages**
- **בחרנו:** שימוש אנונימי. הכתובת הציבורית היא Pages שמעביר ל-Worker.
- **נדחה:** הרשמה לשמירת תכנית בין מכשירים; כתובת `workers.dev`, שכוללת שם פרטי; דומיין בתשלום.
- **למה:** פרטיות, כתובת נקייה וחינמית, וכתובת המבקר נשמרת למגבלות.
- **המחיר:** התכנית חיה בדפדפן אחד בלבד, אין תזכורות, ויש שתי יחידות פריסה.

---

## 11. סיכונים ושאלות פתוחות

**בקצרה:** בגרסה 3.1 תוקנו ארבעה סיכונים: נוסף CI עם שער איכות, נוסף לוג מובנה לכל תשובה, נוספו SRI ו-CSP, ונפתרה הסתירה בין היום ה-31 ליום ה-41. שאר הסיכונים התקבלו במודע, כי זה פרויקט אישי בלי עומס של משתמשים אמיתיים. לכל סיכון כתוב מה יגרום לחזור אליו.

### 11.1 סיכונים

| סיכון | השפעה | מענה היום | החלטה |
|---|---|---|---|
| סתירה במדיניות ("מהיום ה-31" מול "ה-41") | סכום שגוי באחד המקרים | הקוד הולך לפי דף המדיניות של צה"ל, המקור הראשי (היום ה-31, כולל ההערה המחייבת שם). כשהחישוב לפי "כל זכות" (היום ה-41) יוצא שונה, הוא מוצג לידו | **תוקן ב-3.1.** המשתמש רואה את שתי הקריאות, ובדיקה אוטומטית שומרת על זה |
| שבירה או ירידת איכות לא נתפסות לפני פריסה | באג או תשובות גרועות עולים לאוויר | GitHub Actions: הבדיקות בכל שינוי, ושער איכות של הערכת תשובות (מתחת ל-85% – נכשל) | **תוקן ב-3.1.** הריצה הראשונה עברה ב-94% |
| ספרייה פגועה ב-CDN | קוד זר רץ בדף | בדיקת שלמות (SRI) לכל ספרייה, CSP וכותרות אבטחה | **תוקן ב-3.1** |
| אין התראות | תקלה ממושכת לא מתגלה | שורת לוג מובנית לכל תשובה ולכל קריאת 3010, שאפשר לסנן ב-Workers Logs | **מתקבל.** אין משתמשים שתלויים באתר. נוסיף התראה אם יהיו |
| הפיתוח רץ מול D1 ו-Vectorize של הייצור | טעות מקומית משנה נתונים חיים | כתיבה למאגר רק עם `ADMIN_TOKEN`. הפיתוח וה-CI רק קוראים | **מתקבל.** מסד ואינדקס נפרדים יוקמו אם יצטרפו מפתחים |
| אין סביבת staging | שינוי נפגש עם הייצור בפעם הראשונה באוויר | בדיקות ושער איכות מול Worker מקומי, והחזרה ב-`wrangler rollback` | **מתקבל.** מתאים להיקף הנוכחי |
| חוקי הזכויות מתעדכנים ידנית | זכות או סכום מיושנים | יומן השינויים במקורות משמש כאיתות, וכל שינוי ב-`rights.js` עובר בדיקה | **מתקבל.** מנוע בקוד הוא בחירה מכוונת (ADR-1). נסקור את היומן בכל פעם שנוגעים בפרויקט |
| מכסות חינמיות שספקים יכולים לשנות | עומס או ירידה באיכות | שרשרת של 4 מודלים | **מתקבל.** הסף למעבר לתשלום מופיע בנספח ב |
| כתובת ציבורית אחת | Pages נופל, האתר נופל | – | **מתקבל.** דומיין משלנו רק אם יידרש |
| OCR מפספס פרט מזהה | דליפה למודל הראייה | תצוגה מקדימה ואישור של המשתמש | **פתוח.** הצעד הבא: סט הערכה של צילומים להשחרה |

### 11.2 שאלות פתוחות

1. **יעדי שירות:** יש כבר מדידה – חציון 4.5 שניות והאחוזון ה-95 7.1 בהערכה, והשדה `ms` בכל שורת לוג. האם להגדיר יעד רשמי, למשל 95% מהתשובות תוך 10 שניות?
2. **מעבר לתשלום:** באיזה נפח שימוש עוברים ל-Gemini בתשלום? זה משנה גם את תנאי השימוש בתוכן.
3. **staging:** האם להקים סביבה נפרדת עם מסד ואינדקס משלה, אם יצטרפו מפתחים?
4. **לוגים:** אילו פרטי בקשה Workers Logs שומר כברירת מחדל, והאם לצמצם אותם?
5. **בעלות על החוקים:** מי מעדכן את `rights.js`, ובאיזו תדירות עוברים על יומן השינויים?
6. **ביצועי 3010:** כמה זמן לוקחת קריאה של צילום בטלפון? השדה `ms` בשורה `document` מודד רק את צד השרת. את ה-OCR בטלפון עוד לא מדדנו.

---

## נספח א – פרמטרים

| תחום | פרמטר | ערך |
|---|---|---|
| **מודלים** | טמפרטורה | 0.2 (ניסיון חוזר: 0.5; הבנת תשובה: 0) |
| | מקסימום טוקנים לתשובה | Gemini 3,000 · Groq 1,000 · Workers AI 1,400 |
| | מאמץ חשיבה (reasoning) | נמוך (Gemini, gpt-oss) |
| | ויתור על מודל תקוע | 20 שניות בלי טוקן (`STALL_MS`) |
| | תשובה קטועה | סיבת עצירה חריגה או חסרה, פחות מ-8 תווים, או פחות מ-80 תווים שנגמרים באות. ניסיון חוזר אחד באותו מודל, ואז המודל הבא |
| **סוכן** | היסטוריה בהקשר | 8 הודעות אחרונות |
| | צעדים / קריאות כלי לצעד | 5 / 3 |
| | אורך תוצאת כלי | עד 7,000 תווים |
| **אחזור** | קטע | כ-900 תווים, מינימום 120, חפיפה של שורה |
| | מועמדים | 20 וקטורים + 20 BM25 |
| | מיזוג | RRF, k = 60 |
| | תוצאות לשאלה | 5 קטעים, עד 2 מעמוד, עד 1,150 תווים לקטע |
| | הטמעות | `bge-m3`, 1,024 ממדים, אצוות של 25 |
| **שאלון** | שאלון מקוצר / שאלות אפשריות | 10 / 22 |
| | תשובה שהקוד מפענח | כפתור, עד 3 מילים, או מספר במילים |
| | תיקון שגיאות כתיב | מרחק עריכה 1 (2 למילים של 6 אותיות ומעלה) |
| **מגבלות** | הודעות לכתובת ביום / לשיחה ביום | 60 / 40 (בודקים: 200) |
| | קריאות טופס בצילום לכתובת ביום | 5 |
| | הודעה / גוף בקשה / תמונה | 1,500 תווים / 8 KB / 4.5 MB |
| | שליחה חוזרת מהדף | עד 8 ניסיונות, המתנה של 1.5 עד 8 שניות |
| **שמירה** | שיחה / מוני שימוש | 24 שעות / יומיים |
| **סורק** | תדירות לעמוד / השהיה בין בקשות | פעם בשבוע / 10 שניות |
| | אצווה לילית | 8 עמודים, 03:17 UTC |

---

## נספח ב – ביצועים ועלויות

### ב.1 נתונים מדודים

| מדד | ערך | איך נמדד |
|---|---|---|
| זמן תשובה לשאלה חופשית – Gemini | 4.7 שניות בממוצע | 48 שאלות הערכה, 26.11.2026 |
| חציון והאחוזון ה-95 – Gemini | 4.5 ו-7.1 שניות | אותה הערכה (`p50Ms`, `p95Ms` בדוח) |
| זמן תשובה בייצור | נרשם לכל תשובה | השדה `ms` בשורת הלוג `answer` |
| זמן תשובה – Groq / Gemma | 1.9 / 6.2 שניות | אותה הערכה |
| טוקנים לשאלה | כ-4,661 נכנסים, 151 יוצאים | אותה הערכה |
| תשובה בשאלון | בלי קריאה למודל | מהקוד |
| תשובה ארוכה וחופשית בשאלון | קריאה אחת, עד 400 טוקנים | מהקוד |
| קריאת 3010 בצילום | לא נמדד | – |

### ב.2 עלויות

היום המערכת עולה **0 ₪ בחודש**:

| שירות | מכסה חינמית | התצרוכת שלנו |
|---|---|---|
| Gemini API (`3.5-flash-lite`) | חינם, במגבלות קצב ש-Google קובעת | קריאה אחת בערך לכל שאלה |
| Groq (`gpt-oss-120b`) | 200,000 טוקנים ו-1,000 בקשות ביום; 8,000 טוקנים לדקה | כ-4,800 טוקנים לשאלה, כלומר כ-40 שאלות ביום כגיבוי |
| Workers AI | 10,000 Neurons ביום, משותף עם הסוכן הקלאסי | הטמעות, ראייה וגיבוי |
| Vectorize | 5M ממדים שמורים; 30M ממדים בשאילתות לחודש | 1.2M שמורים; כ-29,000 חיפושים בחודש |
| D1, Durable Objects, Workers | מכסות התוכנית החינמית | נמוכה |

אם השימוש יגדל:

| רכיב | מחיר | עלות משוערת ל-1,000 שאלות |
|---|---|---|
| Gemini 3.5 Flash-Lite | $0.30 למיליון טוקני קלט, $2.50 לפלט | כ-$1.8, ועוד טוקני חשיבה |
| Groq gpt-oss-120b | $0.15 קלט, $0.75 פלט | כ-$0.8 |
| Cloudflare Workers Paid | $5 לחודש | קבוע |

כמעט כל הטוקנים הם קלט: קטעי המקור, ההנחיות והגדרות הכלים. מספר הקטעים ואורכם הם המנוף העיקרי לעלות. המחירים לקוחים מדפי המחירים של Google ו-Groq בנובמבר 2026.

---

## נספח ג – איכות ובדיקות

| תחום | בדיקות | מה נבדק |
|---|---|---|
| שאלון | 20 | סדר שאלות, חזרה אחורה, שגיאות כתיב, מספרים במילים, מקרי קצה, מספור |
| תכנית | 11 | סיכום, מבנה התכנית, "אין זכויות", סכומי המענקים מהיום ה-31 ומהיום ה-41 |
| RAG ושומר | 19 | עיבוד עברית, FTS, RRF, הסתרת מזהים, הפניות, "לא בטוח", זיהוי תשובה קטועה |
| סורק | 9 | רשימה מותרת, פעם בשבוע, השהיה, עצירה בסירוב, robots.txt |
| **סה"כ** | **59** | `npm test`, בלי רשת ובלי מודלים |

**ב-CI:** הבדיקות רצות בכל שינוי. בדחיפה ל-main רץ גם מדגם של 16 שאלות הערכה (כל שאלה שלישית), עם סף של 85%. בריצה הראשונה (05.12.2026) עברו 15 מתוך 16 שאלות (94%), עם חציון של 4.1 שניות, האחוזון ה-95 5.6 שניות, ואפס סכומים לא מגובים. השאלה שנכשלה קיבלה מ-Google הודעת עומס (503) – לא תשובה שגויה. בהערכה המודל נבדק בלי גיבוי, ובאתר החי במצב כזה עוברים למודל הבא. הריצה השנייה עברה ב-88% בלבד, וחשפה שתי תקלות אמיתיות. בראשונה, Gemini עצר באמצע מילה אחרי 18 טוקנים, בלי סיבת עצירה חריגה. עכשיו הקוד מזהה תשובה קצרה שנקטעה באמצע מילה, או זרם שהסתיים בלי סיבת עצירה, ומנסה שוב. בשנייה, תשובה נכונה ציטטה את "כל זכות", שמופיעים בו אותם סכומים, אבל רשימת המקורות של השאלה כללה רק את ביטוח לאומי, וזו הורחבה. אחרי התיקון הריצה השלישית עברה ב-100%.

**הערכת תשובות:** 48 שאלות ב-9 קטגוריות. לכל שאלה מוגדר מה חייב להופיע, אילו מקורות, ומה ההתנהגות הצפויה.

| מודל | שאלות | עברו | עם מקור מתאים | סכומים לא מגובים |
|---|---|---|---|---|
| **Gemini 3.5 Flash-Lite (ראשי)** | 48 | **96%** | 98% | 1 |
| Gemini 3.5 Flash-Lite – ריצת CI (מדגם) | 16 | 94% | 94% | 0 |
| Gemma 4 (מדגם) | 12 | 100% | 100% | 0 |
| gpt-oss-120b (לפני תיקונים) | 48 | 75% | 79% | 0 |

---

## נספח ד – מילון מונחים

| מונח | הסבר |
|---|---|
| **שמ"פ / צו 8** | שירות מילואים פעיל / קריאה לשירות בחירום; כאן – ימי המלחמה בין 7.10.23 ל-31.12.25 |
| **מדרג** | דרגת הפעילות של היחידה (א'+ = גדוד לוחם … ה' = מטות) |
| **טופס 3010** | אישור צה"ל על תקופות שירות מילואים |
| **C4** | שיטה לשרטוט ארכיטקטורה ברמות: הקשר (Context), רכיבים (Containers), ופנים של רכיב (Component) |
| **ADR** | Architecture Decision Record – תיעוד קצר של החלטה: מה נבחר, מה נדחה ולמה |
| **SLO** | יעד שירות מדיד, למשל "95% מהתשובות תוך 6 שניות" |
| **RAG** | Retrieval-Augmented Generation – תשובת מודל שמבוססת על קטעים שנשלפו ממאגר |
| **הטמעה (Embedding)** | ייצוג מספרי של משמעות טקסט, לחיפוש לפי דמיון |
| **BM25 / FTS5** | דירוג חיפוש מילים / מנוע החיפוש המלא של SQLite |
| **RRF** | Reciprocal Rank Fusion – מיזוג רשימות תוצאות לפי הדירוג בכל אחת |
| **Durable Object** | אובייקט של Cloudflare עם מצב קבוע וזהות ייחודית |
| **Service binding** | קריאה ישירה בין שני רכיבים בתוך Cloudflare, בלי לצאת לאינטרנט |
| **SSE** | Server-Sent Events – זרם אירועים מהשרת לדפדפן |
| **prefetch** | הרצת חיפוש בקוד לפני הקריאה למודל |
| **שומר (Guardrail)** | בדיקה בקוד שמגבילה או מתקנת את מה שהמודל מחזיר |
| **SRI / CSP** | בדיקת שלמות לספרייה חיצונית / מדיניות שקובעת מאיפה דף רשאי לטעון קוד |
| **Neuron** | יחידת החיוב של Workers AI |

---

| גרסה | תאריך | שינוי |
|---|---|---|
| 1.0 | 26.11.2026 | מסמך ראשון |
| 1.1 | 28.11.2026 | מקרי קצה בשאלון, תיקון קישורים |
| 2.0 | 30.11.2026 | מבט-על, ארכיטקטורה בשכבות, RAG, לוגיקת סוכן, פרמטרים, אבטחה, ביצועים ועלויות |
| 3.1 | 05.12.2026 | סבב סיכונים: CI עם שער איכות, לוג מובנה לכל תשובה ולכל קריאת 3010, חציון והאחוזון ה-95 של זמן התשובה, SRI ו-CSP, כלל היום ה-31/41 מוצג בשתי הדרכים, עמודת "החלטה" בטבלת הסיכונים, תוצאות ריצות ה-CI, וזיהוי תשובה שנקטעה באמצע מילה (פרק 4.2) |
| 3.0 | 30.11.2026 | מבנה חדש: הקשר ודרישות, גרף הקשר וגרף רכיבים (C4), גרפי רצף לארבעה תהליכים קריטיים, פריסה וסביבות, מודל נתונים ומחזור חיים, הרשאות ומידע שיוצא החוצה, תפעול, ADR, סיכונים ושאלות פתוחות |
