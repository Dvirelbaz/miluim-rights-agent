// Chat page for the RAG agent: streams the answer (SSE), shows tool progress, renders [n]
// citations as links with source chips, and reads form 3010 (redacted in the browser first).
import { extractText, pdfPageImage } from './docs.js';
import { periodsFromText } from './service.js';
import { savePlan, openPlan, hasPlan } from './plan-view.js';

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

// Our own testing (Dvir, 26.11.2026): opening the site once with ?tester=<key> keeps the key in this
// browser (its own storage key) and removes it from the address bar; the server then allows more
// messages a day for this browser only.
const testerParam = new URLSearchParams(location.search).get('tester');
if (testerParam && /^[A-Za-z0-9_-]{24,128}$/.test(testerParam)) {
  store.set('rag-tester', testerParam);
  history.replaceState(null, '', location.pathname + location.hash);
}
const testerKey = store.get('rag-tester');

// ───────── rendering ─────────
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function inline(s, sources) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(https?:\/\/[^\s)<]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u.length > 40 ? `${decodeURI(u).slice(0, 38)}…` : decodeURI(u)}</a>`)
    // Citations look like ordinary footnotes: "[1][2]" → small raised "1,2" linking to the sources
    // listed under the answer ("מקורות").
    .replace(/\s*((?:\[\d{1,2}\])+)/g, (m, group) => {
      const links = [...group.matchAll(/\d{1,2}/g)].map(([n]) => {
        const src = sources?.find((x) => x.n === Number(n));
        return src ? `<a href="${esc(src.url)}" target="_blank" rel="noopener" title="מקור ${n}: ${esc(src.title)}">${n}</a>` : '';
      }).filter(Boolean);
      return links.length ? `<sup class="cite">${links.join(',')}</sup>` : '';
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

// Scrolls so the newest message sits just above the bottom bar (scroll-padding keeps it clear).
// Before the conversation starts the button bar simply follows the opening message (no overlap on
// small screens); once there is a conversation it stays fixed at the bottom.
function markFresh() { document.body.classList.toggle('fresh', log.children.length <= 1); }

function showLatest() {
  markFresh();
  // the bar may just have grown (new answer buttons): measure it before scrolling
  const dockEl = document.querySelector('.dock');
  if (dockEl) document.documentElement.style.setProperty('--dock-h', `${dockEl.offsetHeight}px`);
  const last = log.lastElementChild;
  if (last) last.scrollIntoView({ block: 'end', behavior: 'smooth' });
}

function addMsg(who, html) {
  const el = document.createElement('div');
  el.className = `msg ${who}`;
  el.innerHTML = `<div class="bubble">${html}</div>${who === 'bot' ? '<span class="avatar" aria-hidden="true"></span>' : ''}`;
  log.append(el);
  el.scrollIntoView({ block: 'end', behavior: 'smooth' });
  return el.querySelector('.bubble');
}

function addNotice(text, before) {
  const el = document.createElement('div');
  el.className = 'notice';
  el.textContent = text;
  if (before) before.before(el); else log.append(el);
}

function sourceChips(sources) {
  if (!sources?.length) return '';
  return `<div class="sources"><span class="sources-label">מקורות:</span>${sources.map((s) => `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener" title="${esc(s.title)}"><b>${s.n}.</b><span>${esc(s.title)}</span>${s.date ? `<small>${esc(fmtDate(s.date))}</small>` : ''}</a>`).join('')}</div>`;
}
const fmtDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? `${Number(m[3])}.${Number(m[2])}.${m[1]}` : iso; };

const ERRORS = {
  busy: 'המכסה היומית של מודלי ה-AI החינמיים נגמרה או שהם עמוסים כרגע. אפשר לנסות שוב בעוד כמה דקות או מחר. בינתיים: מוקד המילואים 1111 שלוחה 4.',
  daily_limit: 'הגעת למגבלת השימוש היומית (כדי שהשירות החינמי יספיק לכולם). אפשר להמשיך מחר. בינתיים: מוקד המילואים 1111 שלוחה 4.',
  not_configured: 'השירות עוד לא הוגדר (אין מודל זמין).',
  network: 'בעיית תקשורת. כדאי לבדוק את החיבור ולנסות שוב.',
  cut: 'התשובה נקטעה באמצע. אפשר לשלוח שוב את ההודעה.',
};

function setBusy(on, text = 'דיסקית מקלידה…') {
  statusEl.hidden = !on;
  statusText.textContent = text;
  sendBtn.hidden = on;
  stopBtn.hidden = !on;
  input.disabled = on;
}

// ───────── answer buttons under the latest message ─────────
const suggest = $('#suggest');
function setChips(options = []) {
  // A question with several possible answers: chips toggle, "סיימתי לבחור" sends them together.
  const picked = new Map();
  suggest.replaceChildren(...options.map((o) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `chip ${o.kind || ''}`;
    b.textContent = o.label;
    if (o.kind === 'toggle') b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => {
      if (controller) return;
      if (o.kind === 'upload') { $('#file').click(); return; }
      if (o.kind === 'plan') { openPlan(); return; }
      if (o.kind === 'restart') { $('#reset').click(); return; }
      if (o.kind === 'toggle') {
        if (picked.has(o.toggle)) picked.delete(o.toggle); else picked.set(o.toggle, o.label);
        b.setAttribute('aria-pressed', String(picked.has(o.toggle)));
        // "סיימתי לבחור" shows the count and lights up once something is picked
        const confirm = suggest.querySelector('.chip.confirm');
        if (confirm) {
          confirm.textContent = picked.size ? `✓ סיימתי לבחור (${picked.size})` : '✓ סיימתי לבחור';
          confirm.classList.toggle('ready', picked.size > 0);
        }
        return;
      }
      if (o.kind === 'confirm') {
        if (!picked.size) return;
        ask([...picked.values()].join(', '), { field: o.field, value: [...picked.keys()] });
        return;
      }
      ask(o.message || o.label, o.answer);
    });
    return b;
  }));
  suggest.hidden = !options.length;
  // the buttons live in the bottom bar – always in view; keep the latest message visible above them
  requestAnimationFrame(showLatest);
}

// An interview question: "שאלה 2 מתוך 7", what was understood from the last answer, the question.
function questionHtml(ev) {
  // "שאלה 3 מתוך 10" → a segmented progress bar under the title: the answered questions full, the
  // current one half – so the bar is full only when everything is answered, never on a question.
  const m = /שאלה (\d+) מתוך (\d+)/.exec(ev.kicker || '');
  const bar = m ? `<div class="qprog" aria-hidden="true">${Array.from({ length: Number(m[2]) }, (_, i) => `<i class="${i < Number(m[1]) - 1 ? 'on' : i === Number(m[1]) - 1 ? 'now' : ''}"></i>`).join('')}</div>` : '';
  return `<p class="kicker">${esc(ev.kicker)}</p>${bar}${ev.ack ? `<p class="ack">✓ ${esc(ev.ack)}</p>` : ''}<p class="q">${esc(ev.text)}</p>${ev.hint ? `<p class="muted">${esc(ev.hint)}</p>` : ''}`;
}

// ───────── sending ─────────
async function ask(message, answer) {
  message = message.trim();
  if (!message) return;
  setChips([]);
  addMsg('me', render(message));
  input.value = '';
  autosize();
  setBusy(true);
  let bubble = addMsg('bot', '');
  bubble.parentElement.hidden = true;
  let streamed = '';
  let finalized = false;
  let openAfter = false; // the work plan opens by itself at the end of the questions
  let answered = false; // a turn can hold two answers (an explanation, then the summary): each gets its own bubble
  const freshBubble = () => { if (finalized) { bubble = addMsg('bot', ''); streamed = ''; finalized = false; } };
  controller = new AbortController();
  // One id per message: when the connection drops, the same message is sent again by itself (and the
  // server, seeing the same id, does not handle it twice – it sends the reply it already made).
  const mid = newSid();
  for (let attempt = 0; ; attempt++) {
  try {
    const r = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(testerKey ? { 'x-tester-key': testerKey } : {}) },
      body: JSON.stringify({ sid, mid, message, ...(answer ? { answer } : {}) }),
      signal: controller.signal,
    });
    if (!r.ok || !r.body) {
      const e = await r.json().catch(() => ({}));
      throw Object.assign(new Error(e.error || 'network'), { code: e.error || (r.status >= 500 ? 'network' : 'error') });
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
        else if (ev.type === 'notice') addNotice(ev.text, bubble.innerHTML ? null : bubble.parentElement); // above the answer it belongs to
        else if (ev.type === 'delta') {
          freshBubble();
          streamed += ev.text;
          bubble.parentElement.hidden = false;
          bubble.innerHTML = render(streamed);
        } else if (ev.type === 'reset') {
          streamed = '';
          bubble.innerHTML = '';
        } else if (ev.type === 'final') {
          answered = true;
          freshBubble();
          finalized = true;
          bubble.parentElement.hidden = false;
          bubble.innerHTML = render(ev.text, ev.sources) + sourceChips(ev.sources);
          bubble.parentElement.scrollIntoView({ block: 'end', behavior: 'smooth' });
        } else if (ev.type === 'question') {
          answered = true;
          // Its own bubble when an answer was already shown in this turn (a question mid-interview).
          const target = bubble.innerHTML ? addMsg('bot', '') : bubble;
          target.parentElement.hidden = false;
          target.parentElement.classList.add('question');
          target.innerHTML = questionHtml(ev);
          setChips(ev.options);
          input.placeholder = ev.multi ? 'אפשר לסמן כמה…' : 'לבחור תשובה או לכתוב…';
        } else if (ev.type === 'plan') {
          savePlan(ev.plan);
          if (ev.open) openAfter = true;
        } else if (ev.type === 'options') {
          setChips(ev.options);
          input.placeholder = 'כתבו לי…';
        } else if (ev.type === 'error') {
          throw Object.assign(new Error(ev.code), { code: ev.code });
        }
      }
    }
    // The stream ended without an answer (the connection dropped or the model stopped).
    if (!answered) throw Object.assign(new Error('cut'), { code: 'cut' });
    if (openAfter) planCountdown(bubble);
    break;
  } catch (e) {
    // No connection (or it dropped mid-reply): wait for it and send the same message again.
    const offline = e.name !== 'AbortError' && !answered && (e instanceof TypeError || e.code === 'network' || e.code === 'cut');
    if (offline && attempt < 8) {
      streamed = '';
      bubble.innerHTML = '';
      bubble.parentElement.hidden = true;
      statusText.textContent = 'אין חיבור – אשלח שוב אוטומטית כשהחיבור יחזור…';
      const aborted = await waitForConnection(attempt, controller.signal);
      if (!aborted) { statusText.textContent = 'שולחת שוב…'; continue; }
      e = Object.assign(new Error('aborted'), { name: 'AbortError' });
    }
    bubble.parentElement.hidden = false;
    if (e.name === 'AbortError') bubble.innerHTML = `${render(streamed)}<p class="muted">(נעצר)</p>`;
    else bubble.innerHTML = `${e.code === 'cut' && streamed ? render(streamed) : ''}<p class="warn">${esc(ERRORS[e.code] || ERRORS.network)}</p>`;
    break;
  }
  }
  controller = null;
  setBusy(false);
  if (!matchMedia('(pointer: coarse)').matches) input.focus(); // on a phone: no keyboard popping up over the answer buttons
}

// Waits until the browser is online again (and a little longer each time); true if "עצירה" was pressed.
function waitForConnection(attempt, signal) {
  return new Promise((resolve) => {
    let timer;
    const done = (aborted) => { clearTimeout(timer); window.removeEventListener('online', onOnline); signal.removeEventListener('abort', onAbort); resolve(aborted); };
    const onOnline = () => { timer = setTimeout(() => done(false), 800); };
    const onAbort = () => done(true);
    signal.addEventListener('abort', onAbort);
    if (navigator.onLine === false) window.addEventListener('online', onOnline);
    else timer = setTimeout(() => done(false), Math.min(1500 * (attempt + 1), 8000));
  });
}

// After the full questionnaire: the plan opens by itself after 10 seconds – time to read the
// closing message – with a shrinking bar, a button to open it now, and one to stay in the chat.
const COUNTDOWN_S = 10;
function planCountdown(bubble) {
  const box = document.createElement('div');
  box.className = 'countdown';
  box.innerHTML = `<div class="cd-bar"><span style="animation-duration:${COUNTDOWN_S}s"></span></div>
    <div class="row-actions"><button type="button" class="btn sm primary now">📋 לפתוח את התכנית עכשיו</button><button type="button" class="btn sm ghost stay">להישאר בצ'אט</button></div>`;
  bubble.append(box);
  box.scrollIntoView({ block: 'end', behavior: 'smooth' });
  const timer = setTimeout(() => finish(true), COUNTDOWN_S * 1000);
  function finish(open) {
    clearTimeout(timer);
    box.remove();
    if (open) openPlan();
  }
  box.querySelector('.now').addEventListener('click', () => finish(true));
  box.querySelector('.stay').addEventListener('click', () => finish(false));
}

// ───────── form 3010 upload ─────────
// The periods read from the form, as an editable table: every row shows its day count (from the
// form, or counted from the dates and marked so), with a total. The person confirms or corrects,
// and only then the check continues with these numbers.
const DAY_MS = 86400000;
const parseD = (s) => { const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(String(s).trim()); if (!m) return null; const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); return Date.UTC(y, Number(m[2]) - 1, Number(m[1])); };
const spanDays = (from, to) => { const a = parseD(from); const b = parseD(to); return a !== null && b !== null && b >= a ? Math.round((b - a) / DAY_MS) + 1 : null; };

function showPeriods(out, fromImage) {
  const bubble = addMsg('bot', '');
  const rowHtml = (p = {}) => {
    const counted = !p.days && spanDays(p.from, p.to);
    return `<tr>
      <td><input class="pd from" value="${esc(p.from || '')}" placeholder="01/01/2026" aria-label="מתאריך"></td>
      <td><input class="pd to" value="${esc(p.to || '')}" placeholder="10/01/2026" aria-label="עד תאריך"></td>
      <td><input class="pd days" type="number" min="0" max="400" value="${p.days || counted || ''}" aria-label="ימים">${counted ? '<small class="muted" title="בשורה הזו לא נמצא מספר ימים בטופס">לפי התאריכים</small>' : ''}</td>
      <td><label class="t8"><input type="checkbox" class="tz" ${p.tzav8 ? 'checked' : ''}> צו 8</label></td>
    </tr>`;
  };
  bubble.innerHTML = `<p><b>קראתי ${out.periods.length} סבבי שירות מהטופס.</b> ${out.trusted ? 'השורות מסתכמות לסה"כ שבטופס ✓' : 'כדאי לעבור על התאריכים והימים ולתקן אם צריך:'}</p>
    <table class="periods"><thead><tr><th>מתאריך</th><th>עד תאריך</th><th>ימים</th><th></th></tr></thead><tbody>${out.periods.map(rowHtml).join('')}</tbody></table>
    <p class="total"></p>
    <div class="row-actions"><button type="button" class="btn sm ghost add">+ שורה</button><button type="button" class="btn sm primary ok">✓ נכון, להמשיך</button></div>
    <p class="muted">🔒 ${fromImage ? "נשלחה לקריאה רק טבלת הסבבים, אחרי שכל הפרטים האישיים הושחרו במחשב שלך. התמונה לא נשמרת." : "הטופס נקרא כולו במחשב שלך. שם, ת\"ז ומספר אישי לא נשלחו – רק התאריכים והימים שבטבלה."}</p>`;
  const tbody = bubble.querySelector('tbody');
  const total = () => {
    const sum = [...tbody.querySelectorAll('.days')].reduce((s, i) => s + (Number(i.value) || 0), 0);
    bubble.querySelector('.total').textContent = `סה"כ ${sum} ימים${out.totalDays ? ` · בטופס כתוב סה"כ ${out.totalDays}${sum === out.totalDays ? ' ✓' : ' – לא תואם, כדאי לבדוק'}` : ''}`;
  };
  // Changing a date recounts that row's days (inclusive), and the total follows.
  tbody.addEventListener('input', (e) => {
    if (e.target.matches('.from, .to')) {
      const tr = e.target.closest('tr');
      const n = spanDays(tr.querySelector('.from').value, tr.querySelector('.to').value);
      if (n) {
        const days = tr.querySelector('.days');
        days.value = n;
        tr.querySelector('small')?.remove();
        days.classList.add('changed');
        setTimeout(() => days.classList.remove('changed'), 900);
      }
    }
    total();
  });
  total();
  bubble.querySelector('.add').addEventListener('click', () => { tbody.insertAdjacentHTML('beforeend', rowHtml()); });
  bubble.querySelector('.ok').addEventListener('click', async (e) => {
    const periods = [...tbody.querySelectorAll('tr')].map((tr) => ({
      from: tr.querySelector('.from').value.trim(),
      to: tr.querySelector('.to').value.trim(),
      days: Number(tr.querySelector('.days').value) || null,
      tzav8: tr.querySelector('.tz').checked ? true : null,
    })).filter((p) => parseD(p.from) !== null && parseD(p.to) !== null);
    if (!periods.length) return;
    e.target.disabled = true;
    bubble.querySelectorAll('input').forEach((i) => { i.disabled = true; });
    const r = await fetch('/api/document', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid, periods, confirmed: true }) });
    if (!r.ok) { addMsg('bot', `<p class="warn">${esc(ERRORS.network)}</p>`); e.target.disabled = false; return; }
    await ask('העליתי טופס 3010 – מה מגיע לי?');
  });
  bubble.parentElement.scrollIntoView({ block: 'end', behavior: 'smooth' });
}

// A photo is sent only after the person saw it: the service table alone, everything else blacked out.
function confirmImage(image, fromPdf = false) {
  return new Promise((resolve) => {
    const head = fromPdf
      ? '<p><b>כך נראה הטופס אחרי ההשחרה:</b> כל הפרטים האישיים – שם, ת"ז, מספר אישי – מושחרים. מה-PDF נשלחים רק התאריכים והימים שבטבלה, לא התמונה.</p>'
      : '<p><b>זה מה שיישלח לקריאה:</b> רק טבלת הסבבים. כל השאר – שם, ת"ז, מספר אישי וכל פרט אחר – הושחר במחשב שלך, ולא יוצא ממנו.</p>';
    const bubble = addMsg('bot', `${head}
      <img class="redacted" src="${image}" alt="הטופס אחרי השחרת הפרטים האישיים">
      <p class="muted">רואה פרט אישי שלא הושחר? לא לשלוח – אפשר לחתוך את הצילום רק לטבלה, להעלות את ה-PDF מאתר המילואים, או לכתוב כמה ימים עשית.</p>
      <div class="row-actions"><button type="button" class="btn sm ghost no">✕ לא לשלוח</button><button type="button" class="btn sm primary yes">${fromPdf ? '✓ להמשיך' : '✓ לשלוח לקריאה'}</button></div>`);
    const done = (ok) => { bubble.querySelectorAll('button').forEach((b) => { b.disabled = true; }); resolve(ok); };
    bubble.querySelector('.yes').addEventListener('click', () => done(true));
    bubble.querySelector('.no').addEventListener('click', () => done(false));
  });
}

async function upload(file) {
  setChips([]);
  addMsg('me', `<p>📎 ${esc(file.name)}</p>`);
  addMsg('bot', '<p>🔒 <b>אין ממה לחשוש:</b> אני קוראת את הטופס רק אחרי שהפרטים האישיים – שם, ת"ז ומספר אישי – מושחרים, וזה קורה כאן, במחשב שלך. הם לא נשלחים לשום מקום; נשלחים רק תאריכי הסבבים והימים.</p>');
  setBusy(true, 'משחירה את הפרטים האישיים וקוראת את הטופס במחשב שלך…');
  try {
    const read = await extractText(file, (s) => { statusText.textContent = s; });
    let body;
    if (read.image) {
      setBusy(false);
      if (!(await confirmImage(read.image))) {
        addMsg('bot', '<p>בסדר, לא נשלח כלום. אפשר להעלות את ה-PDF מאתר המילואים (נקרא כולו במחשב שלך), או פשוט לענות על השאלות.</p>');
        setChips(START);
        return;
      }
      setBusy(true, 'מודל ראייה קורא את טבלת הסבבים…');
      body = { sid, image: read.image };
    } else {
      const periods = periodsFromText(read.text || '');
      if (!periods.length) throw Object.assign(new Error('no_periods'), { code: 'no_periods' });
      // A PDF is read as text (nothing personal leaves the computer), but the person still sees the
      // form with the personal details blacked out – every upload shows what was hidden.
      if (read.pdf) {
        let preview = null;
        try { preview = await pdfPageImage(read.pdf, (s) => { statusText.textContent = s; }); } catch { /* no preview – the text path stays safe */ }
        setBusy(false);
        if (preview && !(await confirmImage(preview, true))) {
          addMsg('bot', '<p>בסדר, לא נשלח כלום. אפשר פשוט לענות על השאלות.</p>');
          setChips(START);
          return;
        }
        setBusy(true);
      }
      body = { sid, periods };
    }
    if (!read.image) statusText.textContent = 'שולחת רק את התאריכים והימים…';
    const r = await fetch('/api/document', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const out = await r.json();
    if (!r.ok) throw Object.assign(new Error(out.error), { code: out.error });
    setBusy(false);
    showPeriods(out, !!read.image);
  } catch (e) {
    const msg = e.code === 'no_table' ? 'לא מצאתי בצילום את טבלת הסבבים, ולכן לא שלחתי אותו – כדי לא לשלוח פרטים אישיים. אפשר להעלות את ה-PDF מאתר המילואים (נקרא כולו במחשב שלך), צילום ישר וברור של הטבלה, או פשוט לכתוב כמה ימים עשית.' : e.code === 'busy' ? ERRORS.busy : e.code === 'daily_limit' ? ERRORS.daily_limit : e.message === 'too_big' ? 'הקובץ גדול מדי (עד 15MB).' : 'לא הצלחתי לקרוא סבבי שירות מהמסמך. אפשר לנסות צילום ברור יותר, או פשוט לכתוב כמה ימים עשית.';
    addMsg('bot', `<p class="warn">${esc(msg)}</p>`);
    setBusy(false);
  }
}

// ───────── wiring ─────────
function autosize() {
  input.style.height = 'auto';
  if (input.value) input.style.height = `${Math.min(160, input.scrollHeight)}px`;
}
input.addEventListener('input', autosize);
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
});
form.addEventListener('submit', (e) => { e.preventDefault(); if (!controller) ask(input.value); });
stopBtn.addEventListener('click', () => controller?.abort());
const START = [
  { label: '✅ בדיקת זכאות מהירה (10 שאלות)', message: 'בדיקת זכאות מהירה', kind: 'main' },
  { label: '🔍 שאלון מלא – כל הזכויות', message: 'שאלון מלא', kind: 'main' },
  { label: '📎 יש לי טופס 3010 (חוסך שאלות)', kind: 'upload' },
  { label: 'מה זה מענק עוסקים ועד מתי מגישים?' },
  { label: 'כמה מחזירים על בייביסיטר בזמן המילואים?' },
  { label: 'מה דחוף להגיש עד סוף השנה?' },
];
setChips(START);
$('#file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(f); });
$('#reset').addEventListener('click', async () => {
  await fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid }) }).catch(() => {});
  sid = newSid();
  store.set('rag-sid', sid);
  log.querySelectorAll('.msg:not(.intro), .notice').forEach((el) => el.remove());
  setChips(START);
});

// "איפוס נתונים": everything the site keeps about the person is deleted – the conversation on the
// server (answers, the reading of form 3010) and, in this browser, the conversation id, the work
// plan and its statuses – after a confirmation. Only the testing key (not personal data) stays.
const WIPE_KEYS = ['rag-sid', 'rag-plan', 'rag-plan-status-v2', 'rag-plan-status'];
function wipeDialog() {
  const d = document.createElement('dialog');
  d.className = 'confirm';
  d.setAttribute('dir', 'rtl');
  d.innerHTML = `<h2>🗑️ איפוס נתונים</h2>
    <p>יימחק כל מה שנשמר עליך באתר:</p>
    <ul><li>השיחה והתשובות לשאלון</li><li>הימים שנקראו מטופס 3010</li><li>תכנית העבודה והסטטוסים שסימנת</li></ul>
    <p class="muted">אי אפשר לשחזר אחרי המחיקה. אחריה מתחילים מאפס.</p>
    <div class="row-actions"><button type="button" class="btn sm ghost" value="cancel">ביטול</button><button type="button" class="btn sm danger" value="wipe">כן, למחוק הכול</button></div>`;
  document.body.append(d);
  d.addEventListener('click', async (e) => {
    const v = e.target.closest('button')?.value;
    if (e.target === d || v === 'cancel') { d.close(); return; }
    if (v !== 'wipe') return;
    e.target.disabled = true;
    e.target.textContent = 'מוחקת…';
    await fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid }) }).catch(() => {});
    for (const k of WIPE_KEYS) { try { localStorage.removeItem(k); } catch { /* private mode */ } }
    try { sessionStorage.setItem('rag-wiped', '1'); } catch { /* private mode */ }
    location.reload();
  });
  return d;
}
let wipe;
$('#wipe').addEventListener('click', () => { if (controller) return; (wipe ||= wipeDialog()).showModal(); });
// After a reload that followed the reset: say it was done.
try {
  if (sessionStorage.getItem('rag-wiped')) {
    sessionStorage.removeItem('rag-wiped');
    addNotice('✓ כל הנתונים נמחקו. מתחילים מאפס.');
  }
} catch { /* private mode */ }

// The work plan from the last eligibility check stays available from the header.
const planBtn = $('#plan-open');
const showPlanBtn = () => { planBtn.hidden = !hasPlan(); };
planBtn.addEventListener('click', openPlan);
document.addEventListener('plan-ready', showPlanBtn);
showPlanBtn();

// The "⋯" menu closes after a choice, and when tapping elsewhere.
document.querySelectorAll('.menu-list button').forEach((b) => b.addEventListener('click', () => { b.closest('details').open = false; }));
document.addEventListener('click', (e) => { const m = document.querySelector('.menu[open]'); if (m && !m.contains(e.target)) m.open = false; });

// The bottom bar (answer buttons + composer) floats over the conversation: its height is kept in
// --dock-h so scrolling to a message stops above it, never behind it.
const dock = document.querySelector('.dock');
const setDockH = () => document.documentElement.style.setProperty('--dock-h', `${dock.offsetHeight}px`);
new ResizeObserver(setDockH).observe(dock);
setDockH();
