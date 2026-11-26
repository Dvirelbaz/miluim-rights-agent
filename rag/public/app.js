// Chat page for the RAG agent: streams the answer (SSE), shows tool progress, renders [n]
// citations as links with source chips, and reads form 3010 (redacted in the browser first).
import { extractText } from './docs.js';
import { periodsFromText } from './service.js';

const $ = (s) => document.querySelector(s);
const log = $('#log');
const input = $('#input');
const form = $('#form');
const statusEl = $('#status');
const statusText = $('#status-text');
const sendBtn = $('#send');
const stopBtn = $('#stop');

// Conversation id: random, kept in this browser so a reload continues the chat.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const newSid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}abcdefgh`);
let sid = store.get('rag-sid') || newSid();
store.set('rag-sid', sid);
let controller = null;

// ───────── rendering ─────────
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function inline(s, sources) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(https?:\/\/[^\s)<]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u.length > 40 ? `${decodeURI(u).slice(0, 38)}…` : decodeURI(u)}</a>`)
    .replace(/\[(\d{1,2})\]/g, (m, n) => {
      const src = sources?.find((x) => x.n === Number(n));
      return src ? `<a class="cite" href="${esc(src.url)}" target="_blank" rel="noopener" title="${esc(src.title)}">${n}</a>` : m;
    });
}

// Tiny Markdown: paragraphs, "- " / "* " / "1. " lists, **bold**, warnings (⚠️ lines).
function render(text, sources) {
  const out = [];
  let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line) { close(); continue; }
    const ul = /^[-*•]\s+(.*)$/.exec(line);
    const ol = /^\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      const tag = ul ? 'ul' : 'ol';
      if (list !== tag) { close(); out.push(`<${tag}>`); list = tag; }
      out.push(`<li>${inline((ul || ol)[1], sources)}</li>`);
      continue;
    }
    close();
    out.push(line.startsWith('⚠️') ? `<p class="warn">${inline(line, sources)}</p>` : `<p>${inline(line.replace(/^#+\s*/, ''), sources)}</p>`);
  }
  close();
  return out.join('');
}

function addMsg(who, html) {
  const el = document.createElement('div');
  el.className = `msg ${who}`;
  el.innerHTML = `<div class="bubble">${html}</div>`;
  log.append(el);
  el.scrollIntoView({ block: 'end', behavior: 'smooth' });
  return el.querySelector('.bubble');
}

function addNotice(text) {
  const el = document.createElement('div');
  el.className = 'notice';
  el.textContent = text;
  log.append(el);
}

function sourceChips(sources) {
  if (!sources?.length) return '';
  return `<div class="sources">${sources.map((s) => `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener" title="${esc(s.title)}"><b>${s.n}</b><span>${esc(s.title)}</span>${s.date ? `<small>${esc(fmtDate(s.date))}</small>` : ''}</a>`).join('')}</div>`;
}
const fmtDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}` : iso; };

const ERRORS = {
  busy: 'המכסה היומית של מודלי ה-AI החינמיים נגמרה או שהם עמוסים כרגע. אפשר לנסות שוב בעוד כמה דקות או מחר. בינתיים: מוקד המילואים 1111 שלוחה 4.',
  daily_limit: 'הגעת למגבלת השימוש היומית (כדי שהשירות החינמי יספיק לכולם). אפשר להמשיך מחר. בינתיים: מוקד המילואים 1111 שלוחה 4.',
  not_configured: 'השירות עוד לא הוגדר (אין מודל זמין).',
  network: 'בעיית תקשורת. כדאי לבדוק את החיבור ולנסות שוב.',
};

function setBusy(on, text = 'חושבת…') {
  statusEl.hidden = !on;
  statusText.textContent = text;
  sendBtn.hidden = on;
  stopBtn.hidden = !on;
  input.disabled = on;
}

// ───────── sending ─────────
async function ask(message) {
  message = message.trim();
  if (!message) return;
  $('#suggest').hidden = true;
  addMsg('me', render(message));
  input.value = '';
  autosize();
  setBusy(true);
  const bubble = addMsg('bot', '');
  bubble.parentElement.hidden = true;
  let streamed = '';
  controller = new AbortController();
  try {
    const r = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sid, message }),
      signal: controller.signal,
    });
    if (!r.ok || !r.body) {
      const e = await r.json().catch(() => ({}));
      throw Object.assign(new Error(e.error || 'network'), { code: e.error });
    }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (!chunk.startsWith('data:')) continue;
        const ev = JSON.parse(chunk.slice(5));
        if (ev.type === 'status') statusText.textContent = ev.text;
        else if (ev.type === 'notice') addNotice(ev.text);
        else if (ev.type === 'delta') {
          streamed += ev.text;
          bubble.parentElement.hidden = false;
          bubble.innerHTML = render(streamed);
        } else if (ev.type === 'reset') {
          streamed = '';
          bubble.innerHTML = '';
        } else if (ev.type === 'final') {
          bubble.parentElement.hidden = false;
          bubble.innerHTML = render(ev.text, ev.sources) + sourceChips(ev.sources);
          bubble.parentElement.scrollIntoView({ block: 'end', behavior: 'smooth' });
        } else if (ev.type === 'error') {
          throw Object.assign(new Error(ev.code), { code: ev.code });
        }
      }
    }
  } catch (e) {
    bubble.parentElement.hidden = false;
    if (e.name === 'AbortError') bubble.innerHTML = `${render(streamed)}<p class="muted">(נעצר)</p>`;
    else bubble.innerHTML = `<p class="warn">${esc(ERRORS[e.code] || ERRORS.network)}</p>`;
  } finally {
    controller = null;
    setBusy(false);
    input.focus();
  }
}

// ───────── form 3010 upload ─────────
async function upload(file) {
  addMsg('me', `<p>📎 ${esc(file.name)}</p>`);
  setBusy(true, 'קוראת את המסמך בדפדפן ומסתירה מספרי זהות…');
  try {
    const read = await extractText(file, (s) => { statusText.textContent = s; });
    let body;
    if (read.image) {
      body = { sid, image: read.image };
    } else {
      const periods = periodsFromText(read.text || '');
      if (!periods.length) throw Object.assign(new Error('no_periods'), { code: 'no_periods' });
      body = { sid, periods };
    }
    statusText.textContent = 'מודל ראייה קורא את טבלת הסבבים…';
    const r = await fetch('/api/document', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const out = await r.json();
    if (!r.ok) throw Object.assign(new Error(out.error), { code: out.error });
    addMsg('bot', `<p>קראתי ${out.periods.length} סבבי שירות${out.trusted ? ' (השורות מסתכמות לסה"כ שבטופס ✓)' : ' – כדאי לבדוק את התאריכים'}:</p><ul class="doc-card">${out.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><p class="muted">התמונה נשלחה לקריאה רק אחרי שמספרי הזהות הושחרו, והיא לא נשמרת.</p>`);
    setBusy(false);
    await ask('העליתי טופס 3010. מה זה אומר לגבי הזכויות שלי?');
  } catch (e) {
    const msg = e.code === 'busy' ? ERRORS.busy : e.code === 'daily_limit' ? ERRORS.daily_limit : e.message === 'too_big' ? 'הקובץ גדול מדי (עד 15MB).' : 'לא הצלחתי לקרוא סבבי שירות מהמסמך. אפשר לנסות צילום ברור יותר, או פשוט לכתוב כמה ימים עשית.';
    addMsg('bot', `<p class="warn">${esc(msg)}</p>`);
    setBusy(false);
  }
}

// ───────── wiring ─────────
function autosize() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(160, input.scrollHeight)}px`;
}
input.addEventListener('input', autosize);
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
});
form.addEventListener('submit', (e) => { e.preventDefault(); if (!controller) ask(input.value); });
stopBtn.addEventListener('click', () => controller?.abort());
document.querySelectorAll('#suggest .chip').forEach((b) => b.addEventListener('click', () => ask(b.textContent)));
$('#file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(f); });
$('#reset').addEventListener('click', async () => {
  await fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid }) }).catch(() => {});
  sid = newSid();
  store.set('rag-sid', sid);
  log.querySelectorAll('.msg:not(.intro), .notice').forEach((el) => el.remove());
  $('#suggest').hidden = false;
});
