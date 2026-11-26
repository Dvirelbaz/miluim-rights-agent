// "תכנית העבודה שלי": the work plan built by the server after the eligibility check (src/plan.js),
// shown as a full-screen panel. Every step has a status – טרם / בתהליך / בוצע – kept in this
// browser only (localStorage, own keys: nothing else on the site is touched). Download = the
// browser's "save as PDF" print dialog; email = the person's own mail app (mailto), nothing is sent
// from our server.

const PLAN_KEY = 'rag-plan';
const STATUS_KEY = 'rag-plan-status';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const linkify = (s) => esc(s).replace(/(https?:\/\/[^\s)<]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${decodeURI(u).replace(/^https?:\/\/(www\.)?/, '')}</a>`);
const fmt = (iso) => { const [y, m, d] = String(iso).split('-'); return `${Number(d)}.${Number(m)}.${y}`; };

const GROUPS = [
  ['urgent', '⏰ דחוף – להגיש בקרוב'],
  ['check', '🔎 לבדוק עכשיו'],
  ['apply', '📝 בקשות להגיש'],
  ['auto', '📅 תשלומים אוטומטיים שעוד יגיעו'],
  ['info', '🛡️ זכויות שחשוב להכיר'],
];
const STATES = [['todo', 'טרם'], ['doing', 'בתהליך'], ['done', 'בוצע']];
const STATE_LABEL = Object.fromEntries(STATES);

let plan = store.get(PLAN_KEY);
let status = store.get(STATUS_KEY) || {};

export const hasPlan = () => Boolean(plan?.items?.length);
export function savePlan(p) {
  plan = p;
  store.set(PLAN_KEY, p);
  document.dispatchEvent(new CustomEvent('plan-ready'));
}

const stepState = (id) => status[id] || 'todo';
function itemState(it) {
  const s = it.steps.map((x) => stepState(x.id));
  if (s.length && s.every((x) => x === 'done')) return 'done';
  return s.some((x) => x !== 'todo') ? 'doing' : 'todo';
}
function counts() {
  const steps = plan.items.flatMap((it) => it.steps);
  return { done: steps.filter((x) => stepState(x.id) === 'done').length, all: steps.length };
}

function dueBadge(it) {
  if (it.group === 'urgent' && it.daysLeft !== null && it.daysLeft !== undefined) {
    return `<span class="due hot">${it.daysLeft > 0 ? `עוד ${it.daysLeft} ימים` : 'היום'}</span>`;
  }
  return '';
}

function itemHtml(it) {
  const st = itemState(it);
  return `<article class="pi ${st}" data-id="${esc(it.id)}">
    <header class="pi-head">
      <h4>${esc(it.title)}</h4>
      <span class="pi-state ${st}">${STATE_LABEL[st]}</span>
    </header>
    <p class="pi-meta">${it.amount ? `<b>${esc(it.amount)}</b> · ` : ''}${esc(it.dueLabel || '')} ${dueBadge(it)}${it.provider ? `<span class="muted"> · ${esc(it.provider)}</span>` : ''}</p>
    ${it.link ? `<p class="pi-form"><a class="btn sm primary" href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.formTitle || 'לטופס')} ↗</a>${it.topic ? `<span class="muted">נושא הפנייה לבחור: <b>${esc(it.topic)}</b></span>` : ''}</p>` : ''}
    ${it.documents?.length ? `<div class="pi-docs"><b>מסמכים להכין:</b><ul>${it.documents.map((d) => `<li>${linkify(d)}</li>`).join('')}</ul></div>` : ''}
    <ol class="pi-steps">${it.steps.map((s) => `<li data-step="${esc(s.id)}"><span class="st-text">${linkify(s.text)}</span>
      <span class="seg" role="group" aria-label="סטטוס">${STATES.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${stepState(s.id) === v}">${l}</button>`).join('')}</span></li>`).join('')}</ol>
    ${it.sources?.length ? `<p class="pi-src muted">מקור: ${it.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(' · ')}</p>` : ''}
  </article>`;
}

function bodyHtml() {
  const c = counts();
  const pct = c.all ? Math.round((c.done / c.all) * 100) : 0;
  const groups = GROUPS.map(([g, title]) => {
    const list = plan.items.filter((it) => it.group === g);
    return list.length ? `<section class="pg"><h3>${title}</h3>${list.map(itemHtml).join('')}</section>` : '';
  }).join('');
  return `<div class="plan-top">
      <p class="muted">לפי מה שסיפרת: ${esc(plan.profile)} · נוצרה ב-${fmt(plan.createdAt)}</p>
      <div class="prog" aria-label="התקדמות"><span style="width:${pct}%"></span></div>
      <p class="prog-text"><b>${c.done} מתוך ${c.all} שלבים בוצעו</b> · הסטטוס נשמר בדפדפן הזה בלבד</p>
    </div>${groups}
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
        <button type="button" class="btn sm ghost" data-act="mail">✉️ שליחה למייל</button>
        <button type="button" class="btn sm ghost close" data-act="close" aria-label="סגירה">✕</button>
      </div>
    </div>
    <div class="plan-body"></div>`;
  document.body.append(dialog);
  dialog.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close' || e.target === dialog) dialog.close();
    else if (act === 'pdf') printPlan();
    else if (act === 'mail') mailPlan();
    const btn = e.target.closest('.seg button');
    if (btn) {
      const id = btn.closest('[data-step]').dataset.step;
      status[id] = btn.dataset.v;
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
}

export function openPlan() {
  if (!hasPlan()) return;
  ensureDialog();
  refresh();
  if (!dialog.open) dialog.showModal();
}

// "Save as PDF" in the browser's print dialog: the print stylesheet shows only the plan.
function printPlan() {
  document.body.classList.add('printing-plan');
  const done = () => { document.body.classList.remove('printing-plan'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1000);
}

// Plain-text version for the person's mail app. Mail links have a length limit, so long plans
// are shortened (the full plan is in the PDF).
export function planText(p = plan, st = status) {
  const s = (id) => STATE_LABEL[st[id] || 'todo'];
  const lines = ['תכנית העבודה שלי – זכויות במילואים', `לפי: ${p.profile}`, ''];
  for (const [g, title] of GROUPS) {
    const list = p.items.filter((it) => it.group === g);
    if (!list.length) continue;
    lines.push(title.replace(/^\S+\s/, '').toUpperCase());
    for (const it of list) {
      lines.push(`• ${it.title}${it.amount ? ` – ${it.amount}` : ''} – ${it.dueLabel || ''}`);
      if (it.link) lines.push(`  טופס: ${it.link}${it.topic ? ` (נושא: ${it.topic})` : ''}`);
      if (it.documents?.length) lines.push(`  מסמכים: ${it.documents.join('; ')}`);
      for (const x of it.steps) lines.push(`  [${s(x.id)}] ${x.text}`);
    }
    lines.push('');
  }
  lines.push('נוצר באתר דיסקית – zchuyot-miluim.pages.dev. אינו ייעוץ משפטי; בירור: מוקד המילואים 1111 שלוחה 4.');
  return lines.join('\n');
}

function mailPlan() {
  const MAX = 1700;
  let text = planText();
  if (text.length > MAX) text = `${text.slice(0, MAX)}…\n\n(התכנית קוצרה – את המלאה אפשר לשמור בכפתור "הורדה כ-PDF".)`;
  window.location.href = `mailto:?subject=${encodeURIComponent('תכנית העבודה שלי – זכויות במילואים')}&body=${encodeURIComponent(text)}`;
}
