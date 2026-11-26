# סרטונים – זכויות במילואים

פרויקט Remotion נפרד עם סרטון תדמית וארבעה סרטוני הסבר על המוצר. כל הסרטונים בעברית, עם קריינות, כתוביות מימין לשמאל, מוזיקת רקע וצילומי מסך אמיתיים מהאתר החי.

| קומפוזיציה | קובץ | אורך | קול |
|---|---|---|---|
| `Promo` | `out/promo-zchuyot-bamiluim.mp4` | כ-2:14 | הילה |
| `A-HowItWorks` | `out/explainer-a-how-it-works.mp4` | כ-1:30 | אבי |
| `B-Architecture` | `out/explainer-b-architecture.mp4` | כ-1:44 | אבי |
| `C-Documents` | `out/explainer-c-documents.mp4` | כ-1:06 | הילה |
| `D-KnowledgeBase` | `out/explainer-d-knowledge-base.mp4` | כ-1:10 | אבי |

## פקודות

```bash
npm install
npm run dev                         # Remotion Studio לתצוגה מקדימה
node scripts/tts.mjs                # קריינות (Edge TTS, חינם) → public/audio + src/generated/narration.json
node scripts/music.mjs              # מוזיקת רקע מסונתזת (בלי זכויות יוצרים) → public/audio/music.mp3
node scripts/capture.mjs quick      # צילום מחדש של האתר: quick / plan / doc
node scripts/stills.mjs Promo 10 46 # תמונות תצוגה מקדימה → out/preview
node scripts/render.mjs             # רינדור כל הסרטונים → out/*.mp4 (או: render.mjs Promo)
```

`public/audio/` ו-`out/` לא נשמרים ב-git. בשיבוט חדש מריצים `tts.mjs` ו-`music.mjs` לפני רינדור.

## איך זה בנוי

- **טקסט הקריינות:** `scripts/narration.mjs`. כל שורה היא קליפ קול נפרד. `say` הוא מה שהקול אומר, ו-`cap` הוא מה שמוצג בכתוביות כשצריך משהו אחר (שמות באנגלית, ספרות). אחרי עריכה מריצים `tts.mjs`, ושורות שלא השתנו נלקחות מהמטמון.
- **תזמון:** `src/timeline.ts` בונה את הסצנות לפי אורך הקריינות. כל סצנה נמשכת כמו השורות שלה, ועוד ריווח.
- **צילומי האתר:** `scripts/capture.mjs` מפעיל Chrome headless (זה של Remotion) עם פרופיל זמני וריק, ממלא פרופיל בדוי (45 ימים, גדוד לוחם, שכיר, נשוי, 2 ילדים) ומעלה את הטופס הבדוי `test/fixtures/fake-3010.jpg`. הוא מקליט screencast ל-`public/footage/*.mp4`, ושומר ב-`events.json` את זמני הלחיצות (משמשים לסמן העכבר בסרטון). הדפדפן של המשתמש לא נפתח ולא נוגעים בו.
- **הקולות:** `he-IL-HilaNeural` ו-`he-IL-AvriNeural` של Microsoft Edge, דרך החבילה `msedge-tts` (חינם, בלי מפתח).
- **מראה:** כמו האתר: אינדיגו לסגול, טורקיז וענבר, Rubik, והלוגו של בועת צ'אט עם וי.
