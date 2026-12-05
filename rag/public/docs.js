// Copied from the classic agent (public/docs.js) on 26.11.2026. The RAG agent owns this copy: edit it here.

// Reading uploaded documents in the browser: text extraction (PDF / Word / image OCR),
// masking of ID, account and phone numbers, and a quick keyword classification.
// Only the masked text is sent on for AI analysis; the file itself never leaves the browser.

// Pinned versions with Subresource Integrity: the browser refuses a file whose hash differs, so a
// changed or compromised CDN copy never runs. To upgrade a library, change the URL and its hash together:
//   curl -sL <url> | openssl dgst -sha384 -binary | openssl base64 -A
// The workers, WASM and language data these libraries load by themselves are limited by the page's CSP (public/_headers).
const PDFJS = { src: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', integrity: 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e' };
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const MAMMOTH = { src: 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js', integrity: 'sha384-nFoSjZIoH3CCp8W639jJyQkuPHinJ2NHe7on1xvlUA7SuGfJAfvMldrsoAVm6ECz' };
const TESSERACT = { src: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js', integrity: 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F' };

export const MAX_FILE_MB = 15;
export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.docx,.txt';

const loaded = {};
function loadScript({ src, integrity }) {
  loaded[src] ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.integrity = integrity;
    s.crossOrigin = 'anonymous';
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('script_failed'));
    document.head.append(s);
  });
  return loaded[src];
}

// Reads a document. Returns { text, image }: `image` is a JPEG data URL of the first page with
// ID/phone numbers blacked out – set for photos and scanned PDFs, where a vision model reads the
// table far better than Hebrew OCR. onStep(text) reports progress to the activity indicator.
export async function extractText(file, onStep) {
  const name = file.name.toLowerCase();
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error('too_big');
  if (name.endsWith('.txt')) return { text: await file.text(), image: null };
  if (name.endsWith('.pdf')) {
    onStep('טוען קורא PDF');
    await loadScript(PDFJS);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    // isEvalSupported: false – no generated code for fonts, so the CSP needs no 'unsafe-eval'.
    const doc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
    let text = '';
    for (let i = 1; i <= Math.min(doc.numPages, 15); i++) {
      onStep(`קורא עמוד ${i} מתוך ${doc.numPages}`);
      const page = await doc.getPage(i);
      const c = await page.getTextContent();
      text += c.items.map((it) => it.str).join(' ') + '\n';
    }
    if (text.replace(/\s/g, '').length >= 30) return { text, image: null, pdf: doc };
    // A scanned PDF has no text layer: treat its first page as a photo.
    onStep('ה-PDF סרוק – קורא אותו כתמונה');
    return photoToTextAndImage(await renderPdfPage(doc, 1), onStep);
  }
  if (name.endsWith('.docx')) {
    onStep('קורא קובץ Word');
    await loadScript(MAMMOTH);
    const r = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return { text: r.value, image: null };
  }
  if (/\.(png|jpe?g|webp)$/.test(name)) return photoToTextAndImage(await fileToCanvas(file), onStep);
  throw new Error('unsupported');
}

// Renders a PDF page as an image – used when its text layer has no recognisable service dates.
export async function pdfPageImage(doc, onStep) {
  return (await photoToTextAndImage(await renderPdfPage(doc, 1), onStep)).image;
}

async function renderPdfPage(doc, n) {
  const page = await doc.getPage(n);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  return fitCanvas(canvas, MAX_SIDE);
}

const MAX_SIDE = 1800; // enough to read a table, small enough to send quickly

async function fileToCanvas(file) {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  return fitCanvas(canvas, MAX_SIDE);
}

function fitCanvas(src, max) {
  const k = Math.min(1, max / Math.max(src.width, src.height));
  if (k === 1) return src;
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * k);
  c.height = Math.round(src.height * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// OCR for the text + word boxes, then black out ID / personal / phone numbers in the image.
async function photoToTextAndImage(canvas, onStep) {
  // Tesseract misses small print; read an enlarged copy and map the word boxes back.
  const k = Math.min(3, Math.max(1, 2400 / canvas.width));
  const big = k > 1 ? scaleCanvas(canvas, k) : canvas;
  const { text, words } = await ocr(big, onStep);
  const mapped = words.map((w) => ({ ...w, bbox: { x0: w.bbox.x0 / k, y0: w.bbox.y0 / k, x1: w.bbox.x1 / k, y1: w.bbox.y1 / k } }));
  onStep('משחירה את הפרטים האישיים בתמונה');
  // Only the service table is sent: everything above and below it (name, ID, personal number,
  // address…) is painted over. Without a table there is nothing to send – and nothing is sent.
  const band = tableBand(mapped, canvas.height);
  if (!band) throw Object.assign(new Error('no_table'), { code: 'no_table' });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, band.top);
  ctx.fillRect(0, band.bottom, canvas.width, canvas.height - band.bottom);
  // Inside the table too: a line that mentions a personal detail is painted over in full.
  const personal = mapped.filter((w) => w.bbox.y1 > band.top && w.bbox.y0 < band.bottom && PERSONAL_LABEL.test(w.text));
  for (const w of personal) ctx.fillRect(0, w.bbox.y0 - 4, canvas.width, w.bbox.y1 - w.bbox.y0 + 8);
  const hidden = redact(canvas, mapped);
  return { text: '', image: toJpeg(canvas), hidden };
}

// Where the table of service periods is in the image. A table row is a line with two dates (start
// and end) AND a day count ("40", "99.0") – a subject line like "בתאריכים 12/08/2025 - 20/04/2025"
// has two dates but no day count, and is not a row. Of the rows, only the largest block of
// consecutive ones is the table. The band runs from the column titles just above it to the total
// line just below it.
const isDateWord = (t) => looksLikeDate(t) || misreadDate(String(t).replace(/\D/g, ''));
const isDayCount = (t) => /^\d{1,3}(?:[.,]\d)?$/.test(String(t).trim());
export function tableBand(words, height) {
  const dates = words.filter((w) => isDateWord(w.text));
  const candidates = dates.filter((w) => {
    const line = [w.bbox];
    return dates.some((o) => o !== w && sameRow(o, line)) && words.some((o) => isDayCount(o.text) && !isDateWord(o.text) && sameRow(o, line));
  });
  if (candidates.length < 2) return null;
  const hs = candidates.map((w) => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
  const rowH = hs[Math.floor(hs.length / 2)] || 12;
  // group into blocks of consecutive rows (a gap of more than ~3 rows starts a new block)
  const sorted = [...candidates].sort((a, b) => a.bbox.y0 - b.bbox.y0);
  const blocks = [[sorted[0]]];
  for (const w of sorted.slice(1)) {
    const cur = blocks[blocks.length - 1];
    if (w.bbox.y0 - cur[cur.length - 1].bbox.y1 > 3 * rowH) blocks.push([w]); else cur.push(w);
  }
  const rows = blocks.sort((a, b) => b.length - a.length)[0];
  let top = Math.min(...rows.map((w) => w.bbox.y0));
  let bottom = Math.max(...rows.map((w) => w.bbox.y1));
  const head = words.filter((w) => /תאריך|ימים|תחילה|סיום|הערות|אופן|מתאריך/.test(w.text) && w.bbox.y1 <= top && top - w.bbox.y1 < 2.5 * rowH);
  if (head.length) top = Math.min(top, ...head.map((w) => w.bbox.y0));
  const total = words.filter((w) => /סה"?כ/.test(w.text) && w.bbox.y0 >= bottom && w.bbox.y0 - bottom < 2.5 * rowH);
  if (total.length) bottom = Math.max(bottom, ...total.map((w) => w.bbox.y1));
  return { top: Math.max(0, Math.floor(top - 0.5 * rowH)), bottom: Math.min(height, Math.ceil(bottom + 0.5 * rowH)) };
}

function scaleCanvas(src, k) {
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * k);
  c.height = Math.round(src.height * k);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

const PHONE = /0\d{1,2}-?\d{3}-?\d{4}/;
const PERSONAL_LABEL = /^(?:שם|זהות|ת\.?ז|אישי|טלפון|נייד|כתובת|דוא"?ל|מייל)/;
const ID_LABEL = /זהות|ת\.?ז|אישי|טלפון|נייד/;

// OCR often drops the slashes of a date ("03/04/2026" → "03042026"); those are the very dates we
// need, so they must never be blacked out.
export function looksLikeDate(text) {
  if (/\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/.test(text)) return true;
  const m = /^(\d{2})(\d{2})(\d{2}|20\d{2})$/.exec(text.replace(/\D/g, ''));
  return !!m && Number(m[1]) >= 1 && Number(m[1]) <= 31 && Number(m[2]) >= 1 && Number(m[2]) <= 12;
}

// OCR also reads a date's slash as a 1 or 7 ("02/05/2024" → "020512024"): 9–10 digits, the
// length of an ID or a phone number. It is a date when dropping one or two of those 1s/7s leaves
// day, month and a 20xx year.
const DMY = /^(0[1-9]|[12]\d|3[01]|[1-9])(0[1-9]|1[0-2]|[1-9])(20[0-3]\d)$/;
export function misreadDate(digits) {
  if (digits.length < 9 || digits.length > 10) return false;
  const cut = (s, i) => s.slice(0, i) + s.slice(i + 1);
  for (let i = 1; i < digits.length - 4; i++) {
    if (!/[17]/.test(digits[i])) continue;
    const once = cut(digits, i);
    if (DMY.test(once)) return true;
    for (let j = i; j < once.length - 4; j++) if (/[17]/.test(once[j]) && DMY.test(cut(once, j))) return true;
  }
  return false;
}

// Only what is surely personal: a number next to a label ("מספר זהות", "מספר אישי", "טלפון"),
// a 9-digit run (ID length) or a phone number. OCR of a photographed table often turns a date
// into a plain run of digits; hiding it makes the model guess the date or pair the rows wrong,
// so date-like runs are left alone unless they sit next to an ID/phone label.
export function isSensitiveWord(text, nearLabel) {
  if (looksLikeDate(text)) return false;
  const digits = text.replace(/\D/g, '');
  if (nearLabel && digits.length >= 5) return true;
  if (misreadDate(digits)) return false;
  return PHONE.test(text) || digits.length === 9 || digits.length >= 10;
}

// True when the word sits at the same height as one of the boxes (same printed line), using
// geometry rather than OCR's line grouping, which can split a line apart.
function sameRow(w, boxes) {
  const h = w.bbox.y1 - w.bbox.y0;
  return boxes.some((b) => Math.min(w.bbox.y1, b.y1) - Math.max(w.bbox.y0, b.y0) > 0.4 * Math.min(h, b.y1 - b.y0));
}

export function redact(canvas, words) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  let n = 0;
  const labelBoxes = words.filter((w) => ID_LABEL.test(w.text)).map((w) => w.bbox);
  const lines = new Map();
  for (const w of words) {
    const key = w.line ?? Math.round(w.bbox.y0 / 12);
    (lines.get(key) || lines.set(key, []).get(key)).push(w);
  }
  for (const ws of lines.values()) {
    const labelled = ws.some((w) => ID_LABEL.test(w.text));
    for (const w of ws) {
      if (isSensitiveWord(w.text, labelled || sameRow(w, labelBoxes))) {
        const { x0, y0, x1, y1 } = w.bbox;
        ctx.fillRect(x0 - 4, y0 - 4, x1 - x0 + 8, y1 - y0 + 8);
        n += 1;
      }
    }
  }
  return n;
}

function toJpeg(canvas) {
  for (const q of [0.85, 0.7, 0.55]) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length < 2_800_000) return url;
  }
  return fitCanvas(canvas, 1200).toDataURL('image/jpeg', 0.6);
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
    const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
    // Word boxes, tagged with their line so a label ("מספר זהות") can mark the numbers next to it.
    const words = [];
    let line = 0;
    for (const b of data.blocks || []) {
      for (const p of b.paragraphs || []) {
        for (const l of p.lines || []) {
          line += 1;
          for (const w of l.words || []) words.push({ text: w.text, bbox: w.bbox, line });
        }
      }
    }
    if (!words.length && data.words) for (const w of data.words) words.push({ text: w.text, bbox: w.bbox });
    return { text: data.text, words };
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
