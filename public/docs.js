// Reading uploaded documents in the browser: text extraction (PDF / Word / image OCR),
// masking of ID, account and phone numbers, and a quick keyword classification.
// Only the masked text is sent on for AI analysis; the file itself never leaves the browser.

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const MAMMOTH = 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js';
const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

export const MAX_FILE_MB = 15;
export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.docx,.txt';

const loaded = {};
function loadScript(src) {
  loaded[src] ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('script_failed'));
    document.head.append(s);
  });
  return loaded[src];
}

// onStep(text) reports progress to the activity indicator.
export async function extractText(file, onStep) {
  const name = file.name.toLowerCase();
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error('too_big');
  if (name.endsWith('.txt')) return file.text();
  if (name.endsWith('.pdf')) {
    onStep('טוען קורא PDF');
    await loadScript(PDFJS);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    const doc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    let text = '';
    for (let i = 1; i <= Math.min(doc.numPages, 15); i++) {
      onStep(`קורא עמוד ${i} מתוך ${doc.numPages}`);
      const page = await doc.getPage(i);
      const c = await page.getTextContent();
      text += c.items.map((it) => it.str).join(' ') + '\n';
    }
    // A scanned PDF has no text layer: render the first page and OCR it.
    if (text.replace(/\s/g, '').length < 30) {
      onStep('ה-PDF סרוק – מזהה טקסט מתמונה');
      const page = await doc.getPage(1);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      text = await ocr(canvas, onStep);
    }
    return text;
  }
  if (name.endsWith('.docx')) {
    onStep('קורא קובץ Word');
    await loadScript(MAMMOTH);
    const r = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return r.value;
  }
  if (/\.(png|jpe?g|webp)$/.test(name)) return ocr(file, onStep);
  throw new Error('unsupported');
}

async function ocr(image, onStep) {
  onStep('טוען זיהוי טקסט בעברית (פעם ראשונה לוקח קצת זמן)');
  await loadScript(TESSERACT);
  const worker = await window.Tesseract.createWorker('heb+eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onStep(`מזהה טקסט בתמונה… ${Math.round(m.progress * 100)}%`);
    },
  });
  try {
    const { data } = await worker.recognize(image);
    return data.text;
  } finally {
    await worker.terminate();
  }
}

// Hide ID numbers, bank accounts and phone numbers before anything is sent.
export function maskSensitive(text) {
  let count = 0;
  const masked = String(text)
    .replace(/0\d{1,2}[- ]?\d{3}[- ]?\d{4}/g, () => { count++; return '[טלפון מוסתר]'; })
    .replace(/(?<![\d.,])\d{7,}(?![\d.,])/g, () => { count++; return '[מספר מוסתר]'; })
    .replace(/(?<![\d.,])\d{2,3}-\d{4,}-\d{1,2}(?![\d])/g, () => { count++; return '[חשבון מוסתר]'; });
  return { text: masked, count };
}

// Quick keyword classification; the AI refines it.
const TYPES = [
  { id: 'payslip', label: 'תלוש שכר', icon: '💵', re: /תלוש|ברוטו|נטו לתשלום|שכר יסוד|ניכויי חובה/ },
  { id: 'service', label: 'אישור ימי שמ"פ / שירות מילואים', icon: '🎖️', re: /שמ"?פ|שירות מילואים פעיל|ימי מילואים|צו 8|אישור שירות/ },
  { id: 'btl', label: 'מסמך ביטוח לאומי', icon: '🏛️', re: /ביטוח לאומי|המוסד לביטוח|תקופות עיסוק|דמי אבטלה|דמי לידה|תגמול/ },
  { id: 'receipt', label: 'קבלה / חשבונית', icon: '🧾', re: /קבלה|חשבונית|עוסק מורשה|עוסק פטור|סה"?כ לתשלום/ },
  { id: 'study', label: 'אישור לימודים / שכר לימוד', icon: '🎓', re: /אישור לימודים|שכר לימוד|סטודנט|אוניברסיט|מכללה|סמסטר/ },
  { id: 'accountant', label: 'אישור רו"ח / דוח עסקי', icon: '📊', re: /רואה חשבון|רו"ח|מחזור|מע"מ|ESNA|דוח רווח/ },
  { id: 'lease', label: 'חוזה שכירות / רכישה', icon: '🏠', re: /חוזה שכירות|השוכר|המשכיר|דמי שכירות|חוזה מכר/ },
  { id: 'debrief', label: 'תחקיר / אישור מפקד', icon: '📝', re: /תחקיר|סא"?ל|אל"?מ|מפקד/ },
  { id: 'therapy', label: 'קבלה על טיפול', icon: '🧠', re: /פסיכולוג|טיפול|מטפל|פסיכיאטר|עו"ס/ },
];

export function classify(text) {
  const t = String(text);
  const scored = TYPES.map((x) => ({ ...x, score: (t.match(new RegExp(x.re.source, 'g')) || []).length }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return scored[0] || { id: 'other', label: 'מסמך אחר', icon: '📄' };
}

// Dates, money amounts and day counts found in the text.
export function quickFacts(text) {
  const t = String(text);
  const uniq = (a) => [...new Set(a)].slice(0, 6);
  return {
    dates: uniq(t.match(/\b\d{1,2}[./]\d{1,2}[./](?:20)?\d{2}\b/g) || []),
    amounts: uniq((t.match(/(?:₪\s?|ש"ח\s?)?\d{1,3}(?:,\d{3})+(?:\.\d{2})?(?:\s?(?:₪|ש"ח))?|\d+\.\d{2}\s?(?:₪|ש"ח)/g) || []).map((s) => s.trim())),
    days: uniq((t.match(/\d{1,3}\s?ימי?ם?/g) || []).map((s) => s.trim())),
  };
}
