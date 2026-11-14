# miluim-rights-agent – זכויות במילואים

אתר בעברית שבודק בכמה דקות אילו זכויות, מענקים והחזרים מגיעים למשרת/ת מילואים, ומלווה בהגשה: שלבים, רשימת מסמכים לסימון, טקסט מוכן לטופס של קרן הסיוע וקישור ישיר, ומעקב "הגשתי / התקבל". עוזר AI חינמי (Cloudflare Workers AI) עונה על שאלות לפי המאגר.

**באוויר:** https://miluim-rights.dvir-elbaz.workers.dev (Cloudflare Workers, Free plan)

- מאגר הזכויות (כ-35 זכויות, עם מקורות ותאריך בדיקה): [`public/kb/rights.js`](public/kb/rights.js)
- מחקר והגשה לקרן הסיוע: [`docs/research.md`](docs/research.md)
- ארכיטקטורה: [`docs/architecture.md`](docs/architecture.md)

## פקודות
```bash
npm test          # בדיקות מנוע הזכאות
npm run dev       # שרת מקומי ב-http://localhost:8787 (ה-AI רץ דרך חשבון Cloudflare)
npm run deploy    # העלאה ל-Cloudflare
```

המידע אינו ייעוץ משפטי. בירור רשמי: מוקד המילואים 1111 שלוחה 4 · וואטסאפ קרן הסיוע 052-3964584.
