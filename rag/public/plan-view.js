// "תכנית העבודה שלי": the work plan built by the server at the end of the questions (src/plan.js),
// shown as a full-screen panel. Each right to claim has one status – טרם / בתהליך / בוצע – kept in
// this browser only (localStorage, own keys: nothing else on the site is touched). The order follows
// the status: still to do (most urgent first), in progress, what arrives by itself, and done last.
// Download = the browser's "save as PDF" print dialog.

const PLAN_KEY = 'rag-plan';
const STATUS_KEY = 'rag-plan-status-v2';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const linkify = (s) => esc(s).replace(/(https?:\/\/[^\s)<]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${decodeURI(u).replace(/^https?:\/\/(www\.)?/, '')}</a>`);
const fmt = (iso) => { const [y, m, d] = String(iso).split('-'); return `${Number(d)}.${Number(m)}.${y}`; };

const STATES = [['todo', 'טרם'], ['doing', 'בתהליך'], ['done', 'בוצע']];
const STATE_LABEL = Object.fromEntries(STATES);

let plan = store.get(PLAN_KEY);
let status = store.get(STATUS_KEY) || {};

// A plan saved by an older version of the page has another shape: it is simply not shown.
export const hasPlan = () => Array.isArray(plan?.actions) && Boolean(plan.actions.length || plan.automatic?.length);
export function savePlan(p) {
  plan = p;
  store.set(PLAN_KEY, p);
  document.dispatchEvent(new CustomEvent('plan-ready'));
}

const stateOf = (id) => status[id] || 'todo';

function dueBadge(it) {
  if (!it.urgent || it.daysLeft === null || it.daysLeft === undefined) return '';
  return `<span class="due hot">${it.daysLeft > 0 ? `עוד ${it.daysLeft} ימים` : 'היום'}</span>`;
}

function actionHtml(it) {
  const st = stateOf(it.id);
  return `<article class="pi ${st}${it.urgent && st === 'todo' ? ' urgent' : ''}" data-id="${esc(it.id)}">
    <header class="pi-head">
      <h4>${esc(it.title)}</h4>
      <span class="seg" role="group" aria-label="סטטוס">${STATES.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${st === v}">${l}</button>`).join('')}</span>
    </header>
    <p class="pi-meta">${it.amount ? `<b>${esc(it.amount)}</b> · ` : ''}${esc(it.dueLabel || '')} ${dueBadge(it)}${it.provider ? `<span class="muted"> · ${esc(it.provider)}</span>` : ''}</p>
    ${st === 'done' ? '' : `
    ${it.link ? `<p class="pi-form"><a class="btn sm primary" href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.formTitle || 'לטופס')} ↗</a>${it.topic ? `<span class="muted">נושא הפנייה לבחור: <b>${esc(it.topic)}</b></span>` : ''}</p>` : ''}
    <div class="pi-cols">
      ${it.steps?.length ? `<div><b>מה עושים</b><ol>${it.steps.map((s) => `<li>${linkify(s)}</li>`).join('')}</ol></div>` : ''}
      ${it.documents?.length ? `<div class="pi-docs"><b>מסמכים להכין</b><ul>${it.documents.map((d) => `<li>${linkify(d)}</li>`).join('')}</ul></div>` : ''}
    </div>
    ${it.sources?.length ? `<p class="pi-src muted">מקור: ${it.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(' · ')}</p>` : ''}`}
  </article>`;
}

function automaticHtml() {
  const auto = plan.automatic || [];
  const know = plan.know || [];
  if (!auto.length && !know.length) return '';
  return `<section class="pg auto"><h3>💰 מתקבל אוטומטית – בלי להגיש כלום</h3>
    ${auto.length ? `<p class="muted">כל התשלומים נכנסים לחשבון הבנק הרשום באתר המילואים – <a href="${esc(plan.bankLink)}" target="_blank" rel="noopener">כדאי לוודא שהפרטים מעודכנים</a>.</p>
    <ul class="auto-list">${auto.map((a) => `<li class="${a.paid ? 'paid' : ''}"><b>${esc(a.title)}</b>${a.amount ? ` – ${esc(a.amount)}` : ''}<span class="muted"> · ${esc(a.label)}${a.check ? ` · ${esc(a.check)}` : ''}</span></li>`).join('')}</ul>` : ''}
    ${know.length ? `<h4 class="know-h">🛡️ וחשוב לדעת</h4><ul class="auto-list">${know.map((k) => `<li><b>${esc(k.title)}</b><span class="muted"> – ${esc(k.summary)}</span></li>`).join('')}</ul>` : ''}
  </section>`;
}

function bodyHtml() {
  const by = (st) => plan.actions.filter((a) => stateOf(a.id) === st);
  const todo = by('todo');
  const doing = by('doing');
  const done = by('done');
  const n = plan.actions.length;
  const pct = n ? Math.round((done.length / n) * 100) : 0;
  const group = (title, list, cls = '') => (list.length ? `<section class="pg ${cls}"><h3>${title}</h3>${list.map(actionHtml).join('')}</section>` : '');
  return `<div class="plan-top">
      <p class="muted">לפי מה שסיפרת: ${esc(plan.profile)} · נוצרה ב-${fmt(plan.createdAt)}</p>
      ${plan.total ? `<p class="plan-total">סה"כ משוער שעוד יגיע אליך: <b>כ-${Number(plan.total).toLocaleString('he-IL')} ₪</b></p>` : ''}
      ${n ? `<div class="prog" aria-label="התקדמות"><span style="width:${pct}%"></span></div>
      <p class="prog-text"><b>${done.length} מתוך ${n} בקשות בוצעו</b> · הסטטוס נשמר בדפדפן הזה בלבד</p>` : ''}
    </div>
    ${group('📝 מה לעשות', todo, 'todo')}
    ${group('⏳ בתהליך', doing, 'doing')}
    ${automaticHtml()}
    ${group('✅ בוצע', done, 'done')}
    <p class="muted plan-foot">התכנית מבוססת על הפרטים שמסרת ועל המקורות הרשמיים, ואינה ייעוץ משפטי. בירור רשמי: מוקד המילואים 1111 שלוחה 4.</p>`;
}

let dialog;
function ensureDialog() {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.id = 'plan';
  dialog.className = 'plan';
  dialog.setAttribute('dir', 'rtl');
  dialog.innerHTML = `<div class="plan-bar">
      <h2>📋 תכנית העבודה שלי</h2>
      <div class="plan-actions">
        <button type="button" class="btn sm ghost" data-act="pdf">⬇️ הורדה כ-PDF</button>
        <button type="button" class="btn sm ghost close" data-act="close" aria-label="סגירה">✕</button>
      </div>
    </div>
    <div class="plan-body"></div>`;
  document.body.append(dialog);
  dialog.addEventListener('close', printCopy);
  dialog.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close' || e.target === dialog) dialog.close();
    else if (act === 'pdf') printPlan();
    const btn = e.target.closest('.seg button');
    if (btn) {
      status[btn.closest('[data-id]').dataset.id] = btn.dataset.v;
      store.set(STATUS_KEY, status);
      refresh();
    }
  });
  return dialog;
}

function refresh() {
  const body = dialog.querySelector('.plan-body');
  const y = body.scrollTop;
  body.innerHTML = bodyHtml();
  body.scrollTop = y;
  printCopy();
}

// What gets printed / saved as PDF: a copy of the plan in the normal page flow (#plan-print),
// kept up to date while the plan is open. The panel itself has a fixed height and sits above the
// page, so printing it directly cuts it after one page – and on phones window.print() returns at
// once, so nothing may depend on timing.
function printCopy() {
  let el = document.getElementById('plan-print');
  if (!el) { el = document.createElement('div'); el.id = 'plan-print'; el.dir = 'rtl'; document.body.append(el); }
  el.innerHTML = dialog?.open ? `<h1>📋 תכנית העבודה שלי</h1>${bodyHtml()}` : '';
}

export function openPlan() {
  if (!hasPlan()) return;
  ensureDialog();
  refresh();
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('.plan-body').scrollTop = 0;
  printCopy();
}

// "Save as PDF" in the browser's print dialog: the print stylesheet shows only the plan.
function printPlan() {
  printCopy();
  window.print();
}
