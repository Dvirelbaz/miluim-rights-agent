# miluim-rights-agent – זכויות במילואים

בפרויקט הזה יש **שני סוכנים נפרדים**. לכל אחד יש קוד, Worker, כתובת, סודות ובדיקות משלו, ואף אחד מהם לא מייבא קוד מהשני. שינוי באחד לא משפיע על השני.

| | 🟢 הסוכן הקלאסי ("דיסקית" – קוד JS) | 🟣 הסוכן החדש (AI + RAG) |
|---|---|---|
| מה הוא | שיחה מובנית, מנוע זכאות וקריאת מסמכים. AI רק למשימות צדדיות | סוכן AI שמחפש במקורות הרשמיים, עם כלים וציטוט לכל טענה |
| תיקייה | השורש: `public/`, `src/`, `test/`, `wrangler.jsonc` | `rag/` בלבד |
| Worker ב-Cloudflare | `miluim-rights` | `miluim-rag` |
| כתובת | https://miluim-rights.dvir-elbaz.workers.dev (באוויר) | עדיין לא באוויר. מקומית: http://127.0.0.1:8788 |
| מאגר הזכויות | `public/kb/` | `rag/src/core/kb/` (עותק עצמאי מ-26.11.2026) |
| סודות מקומיים | `.dev.vars` בשורש | `rag/.env` |
| נתונים | אין (הכול בדפדפן) | D1 `miluim-rag`, Vectorize `miluim-rag`, Durable Objects |

**כלל העבודה:** פיתוח חדש נעשה ב-`rag/`. הסוכן הקלאסי נשאר זמין ועובד, ומקבל רק תיקונים כשצריך. תיקון בו **לא** עובר אוטומטית לסוכן החדש, ולהפך. אם משנים עובדה במאגר הזכויות ושני הסוכנים צריכים אותה, מעדכנים את שני הקבצים.

## הסוכן הקלאסי (מהשורש)
```powershell
npm.cmd test                       # בדיקות מנוע הזכאות
npx.cmd wrangler dev               # שרת מקומי: http://localhost:8787
npx.cmd wrangler deploy            # העלאה ל-Cloudflare (Worker miluim-rights)
```
- מחקר והגשה לקרן הסיוע: [`docs/research.md`](docs/research.md) · ארכיטקטורה: [`docs/architecture.md`](docs/architecture.md)
- **כיבוי זמני בלי למחוק כלום:** ב-`wrangler.jsonc` מוסיפים `"workers_dev": false` ומריצים `npx.cmd wrangler deploy`. הכתובת מפסיקה לעבוד, והקוד וההגדרות נשארים. **הדלקה:** מחזירים ל-`true` (או מוחקים את השורה) ומריצים deploy שוב. אפשר גם ב-dashboard של Cloudflare: Workers → miluim-rights → Settings → Domains & Routes.
- כרגע אין צורך לכבות: שני ה-Workers רצים במקביל בחינם. שימו לב שמכסת Workers AI היומית (10,000 נוירונים) משותפת לכל החשבון.

## הסוכן החדש (מתוך `rag/`)
```powershell
cd rag
npm.cmd test                       # בדיקות
npx.cmd wrangler dev --port 8788   # שרת מקומי: http://127.0.0.1:8788
npx.cmd wrangler deploy            # העלאה (Worker miluim-rag) – רק באישור דביר
```
פרטים מלאים: [`rag/README.md`](rag/README.md).

המידע אינו ייעוץ משפטי. בירור רשמי: מוקד המילואים 1111 שלוחה 4 · וואטסאפ קרן הסיוע 052-3964584.
