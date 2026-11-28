// The work plan as a designed page for printing / saving as PDF (print.html). It reads the plan and
// the statuses the chat page keeps in this browser – nothing is sent anywhere.
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (iso) => { const [y, m, d] = String(iso).split('-'); return `${Number(d)}.${Number(m)}.${y}`; };
const STATE = { todo: 'טרם', doing: 'בתהליך', done: 'בוצע' };
const TAG = `<svg width="38" height="38" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 3c-6 0-10 3-11 8" stroke="#ffffff" stroke-opacity=".8" stroke-width="2" fill="none" stroke-dasharray="2 3" stroke-linecap="round"/><rect x="17" y="9" width="30" height="48" rx="12" fill="#f6dfb8" transform="rotate(-8 32 33)"/><g transform="rotate(-8 32 33)"><circle cx="32" cy="17" r="3.2" fill="#2e1a0f"/><path d="M24 29h16M24 36.5h16M24 44h10" stroke="#cf7436" stroke-width="3.4" stroke-linecap="round"/></g></svg>`;

const plan = read('rag-plan');
const status = read('rag-plan-status-v2') || {};
const stateOf = (id) => status[id] || 'todo';

function action(it) {
  const st = stateOf(it.id);
  const hot = it.urgent && it.daysLeft > 0 && st !== 'done';
  return `<section class="item ${st}${hot ? ' urgent' : ''}">
    <div class="head"><h3>${esc(it.title)}</h3><span class="st ${st}">${STATE[st]}</span></div>
    <div class="chips">
      ${it.amount ? `<span class="chip money">${esc(it.amount)}</span>` : ''}
      ${it.dueLabel ? `<span class="chip due">${esc(it.dueLabel)}</span>` : ''}
      ${hot ? `<span class="chip hot">⏰ עוד ${it.daysLeft} ימים</span>` : ''}
      ${it.provider ? `<span class="chip">${esc(it.provider)}</span>` : ''}
    </div>
    ${st === 'done' ? '' : `
    ${it.link ? `<div class="form">📝 ${esc(it.formTitle || 'הטופס')}: <a href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.link.replace(/^https?:\/\//, ''))}</a>${it.topic ? `<br>נושא הפנייה לבחור: <b>${esc(it.topic)}</b>` : ''}</div>` : ''}
    <div class="cols">
      ${it.steps?.length ? `<div><h4>מה עושים</h4><ol class="steps">${it.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>` : ''}
      ${it.documents?.length ? `<div><h4>מסמכים להכין</h4><ul class="docs">${it.documents.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>` : ''}
    </div>
    ${it.sources?.length ? `<p class="src">מקור: ${it.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(' · ')}</p>` : ''}`}
  </section>`;
}

function render() {
  const el = document.getElementById('plan');
  if (!Array.isArray(plan?.actions)) {
    el.innerHTML = '<p class="empty">עוד אין תכנית עבודה בדפדפן הזה. עונים על השאלון בצ\'אט, והיא תופיע כאן.</p>';
    document.getElementById('print').hidden = true;
    return;
  }
  const by = (st) => plan.actions.filter((a) => stateOf(a.id) === st);
  const todo = by('todo');
  const doing = by('doing');
  const done = by('done');
  const auto = plan.automatic || [];
  const know = plan.know || [];
  const group = (title, list) => (list.length ? `<h2>${title} <span class="n">${list.length}</span></h2>${list.map(action).join('')}` : '');
  el.innerHTML = `
    <header class="hero">
      <div class="top">${TAG}<div><h1>תכנית העבודה שלי</h1><p class="sub">דיסקית · הזכויות שלך במילואים · נוצרה ב-${fmt(plan.createdAt)}</p></div></div>
      <p class="who">לפי מה שסיפרת: ${esc(plan.profile)}</p>
    </header>
    <div class="stats">
      <div class="stat total"><b>${plan.total ? `כ-${Number(plan.total).toLocaleString('he-IL')} ₪` : '—'}</b><span>סה"כ משוער שעוד יגיע</span></div>
      <div class="stat"><b>${todo.length + doing.length}</b><span>בקשות להגיש</span></div>
      <div class="stat"><b>${auto.length}</b><span>מגיעים אוטומטית</span></div>
      <div class="stat"><b>${done.length}</b><span>בוצעו</span></div>
    </div>
    ${group('📝 מה לעשות', todo)}
    ${group('⏳ בתהליך', doing)}
    ${auto.length || know.length ? `<h2>💰 מתקבל אוטומטית <span class="n">${auto.length}</span></h2>
      <div class="auto">
        <p class="bank">כל התשלומים נכנסים לחשבון הבנק הרשום באתר המילואים – כדאי לוודא שהפרטים מעודכנים.</p>
        ${auto.map((a) => `<div class="row${a.paid ? ' paid' : ''}"><div class="t"><b>${esc(a.title)}</b><span>${esc(a.label)}${a.check ? ` · ${esc(a.check)}` : ''}</span></div><div class="a">${esc(a.amount || '')}</div></div>`).join('')}
      </div>
      ${know.length ? `<h2>🛡️ חשוב לדעת</h2><ul class="know">${know.map((k) => `<li><b>${esc(k.title)}</b> – ${esc(k.summary)}</li>`).join('')}</ul>` : ''}` : ''}
    ${group('✅ בוצע', done)}
    <p class="foot">נוצר באתר דיסקית – zchuyot-miluim.pages.dev · התכנית מבוססת על הפרטים שמסרת ועל המקורות הרשמיים, ואינה ייעוץ משפטי · בירור רשמי: מוקד המילואים 1111 שלוחה 4</p>`;
}

render();
document.getElementById('print').addEventListener('click', () => window.print());
// "חזרה לצ'אט": this page was opened from the chat in a new tab – close it and the chat is right
// there. Opened some other way (a link, a refresh): go to the chat.
document.getElementById('back').addEventListener('click', () => {
  if (window.opener && !window.opener.closed) {
    try { window.opener.focus(); } catch { /* another tab */ }
    window.close();
    setTimeout(() => { if (!window.closed) window.location.href = '/'; }, 300);
  } else if (history.length > 1) {
    history.back();
  } else {
    window.location.href = '/';
  }
});
