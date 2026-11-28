// The work plan as a plain page for printing / saving as PDF (print.html). It reads the plan and the
// statuses the chat page keeps in this browser – nothing is sent anywhere.
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (iso) => { const [y, m, d] = String(iso).split('-'); return `${Number(d)}.${Number(m)}.${y}`; };
const STATE = { todo: 'טרם', doing: 'בתהליך', done: 'בוצע' };

const plan = read('rag-plan');
const status = read('rag-plan-status-v2') || {};
const stateOf = (id) => status[id] || 'todo';

function action(it) {
  const st = stateOf(it.id);
  const due = it.urgent && it.daysLeft > 0 ? ` (עוד ${it.daysLeft} ימים)` : '';
  return `<section class="item">
    <h3><span>${esc(it.title)}</span><span class="st">${STATE[st]}</span></h3>
    <p class="line">${it.amount ? `<b>${esc(it.amount)}</b> · ` : ''}${esc(it.dueLabel || '')}${due}${it.provider ? ` · ${esc(it.provider)}` : ''}</p>
    ${st === 'done' ? '' : `
    ${it.link ? `<p class="form">טופס: ${esc(it.formTitle || '')} – <a href="${esc(it.link)}">${esc(it.link)}</a>${it.topic ? `<br>נושא הפנייה לבחור: <b>${esc(it.topic)}</b>` : ''}</p>` : ''}
    <div class="cols">
      ${it.steps?.length ? `<h4>מה עושים</h4><ol>${it.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
      ${it.documents?.length ? `<h4>מסמכים להכין</h4><ul>${it.documents.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
    </div>
    ${it.sources?.length ? `<p class="src">מקור: ${it.sources.map((s) => `<a href="${esc(s.url)}">${esc(s.title)}</a>`).join(' · ')}</p>` : ''}`}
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
  const group = (title, list) => (list.length ? `<h2>${title}</h2>${list.map(action).join('')}` : '');
  const auto = plan.automatic || [];
  const know = plan.know || [];
  el.innerHTML = `
    <h1>📋 תכנית העבודה שלי</h1>
    <p class="meta">לפי מה שסיפרת: ${esc(plan.profile)} · נוצרה ב-${fmt(plan.createdAt)}</p>
    ${plan.total ? `<p class="total">סה"כ משוער שעוד יגיע: <b>כ-${Number(plan.total).toLocaleString('he-IL')} ₪</b></p>` : ''}
    ${group('📝 מה לעשות', by('todo'))}
    ${group('⏳ בתהליך', by('doing'))}
    ${auto.length || know.length ? `<h2>💰 מתקבל אוטומטית – בלי להגיש כלום</h2>
      <p class="line">כל התשלומים נכנסים לחשבון הבנק הרשום באתר המילואים – כדאי לוודא שהפרטים מעודכנים.</p>
      <ul class="auto">${auto.map((a) => `<li><b>${esc(a.title)}</b>${a.amount ? ` – ${esc(a.amount)}` : ''} · ${esc(a.label)}${a.check ? ` · ${esc(a.check)}` : ''}</li>`).join('')}</ul>
      ${know.length ? `<h4>וחשוב לדעת</h4><ul>${know.map((k) => `<li><b>${esc(k.title)}</b> – ${esc(k.summary)}</li>`).join('')}</ul>` : ''}` : ''}
    ${group('✅ בוצע', by('done'))}
    <p class="foot">נוצר באתר דיסקית – zchuyot-miluim.pages.dev. התכנית מבוססת על הפרטים שמסרת ועל המקורות הרשמיים, ואינה ייעוץ משפטי. בירור רשמי: מוקד המילואים 1111 שלוחה 4.</p>`;
}

render();
document.getElementById('print').addEventListener('click', () => window.print());
