# miluim-rights-agent – זכויות במילואים

בפרויקט הזה יש **שני סוכנים נפרדים לגמרי**. לכל אחד יש תיקייה משלו עם קוד, README, בדיקות, סודות, `.gitignore` ו-Worker משלו. אין ביניהם שום קובץ משותף, כך ששינוי באחד לא משפיע על השני.

| סוכן | תיקייה | Worker | כתובת | README |
|---|---|---|---|---|
| 🟢 הסוכן הקלאסי ("דיסקית", קוד JS) | [`classic/`](classic/) | `miluim-rights` | https://miluim-rights.dvir-elbaz.workers.dev | [classic/README.md](classic/README.md) |
| 🟣 הסוכן החדש (AI + RAG) | [`rag/`](rag/) | `miluim-rag` | https://miluim-rag.dvir-elbaz.workers.dev (זמנית, עד חיבור דומיין) | [rag/README.md](rag/README.md) |

כל פקודה (בדיקות, שרת מקומי, העלאה) מריצים **מתוך התיקייה של הסוכן**, ולא מהשורש.
