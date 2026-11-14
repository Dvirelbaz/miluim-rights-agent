// Browser app: interview → eligibility → guided submission. All eligibility logic runs here,
// so the client's details never leave the browser (only an optional free-text question does).

import { evaluate, nextField, eligibleInDisplayOrder, formatSummary, submissionPacket, isUrgent } from './engine.js';
import { FIELDS, OPTION_LABELS, TIER_LABEL } from './kb/fields.js';
import { CATEGORY_LABEL, CHECKED } from './kb/rights.js';

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) n.append(kid);
  return n;
};

// ───────── storage (per-visitor, browser only) ─────────
const KEYS = { profile: 'mr.profile', history: 'mr.history', track: 'mr.track', ask: 'mr.ask' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

let profile = load(KEYS.profile, {});
let history = load(KEYS.history, []); // [{field, value}]
let track = load(KEYS.track, {});     // {rightId: {status, docs: [i]}}
let editing = null;                   // field being re-answered from the profile view

function persist() { save(KEYS.profile, profile); save(KEYS.history, history); }

// ───────── answer labels ─────────
function choiceLabel(field, o) {
  if (field === 'tier') return o === 'unknown' ? 'לא יודע/ת' : TIER_LABEL[o];
  if (o === 'none') return field === 'partner' ? 'רווק/ה' : 'לא';
  return OPTION_LABELS[o];
}

function valueLabel(field, v) {
  if (v === undefined || v === null) return '—';
  if (field === 'tier') return v === 'unknown' ? 'לא ידוע' : `מדרג ${TIER_LABEL[v]}`;
  if (v === 'none') return choiceLabel(field, v);
  if (Array.isArray(v)) return v.length ? v.map((x) => OPTION_LABELS[x] || x).join(', ') : 'אף אחת';
  if (v === true) return 'כן';
  if (v === false) return 'לא';
  return OPTION_LABELS[v] || String(v);
}

// ───────── interview ─────────
const GREETING = 'היי 👋 אני העוזר לזכויות במילואים.\nאשאל כמה שאלות קצרות (2–4 דקות), ובסוף תקבל/י רשימה של כל מה שמגיע לך – כמה, מאיפה, איך מגישים ואילו מסמכים להכין.\nאם משהו לא ידוע – אפשר ללחוץ "לא יודע/ת" ולהמשיך.';

function renderInterview() {
  const chat = $('#chat');
  chat.replaceChildren(el('div', { class: 'bubble bot' }, GREETING));
  for (const h of history) {
    chat.append(el('div', { class: 'bubble bot' }, FIELDS[h.field].question));
    chat.append(el('div', { class: 'bubble me' }, h.skipped ? 'לא יודע/ת' : valueLabel(h.field, h.value)));
  }
  const field = editing || nextField(profile);
  const answer = $('#answer');
  answer.replaceChildren();
  if (field) {
    chat.append(el('div', { class: 'bubble bot' }, FIELDS[field].question));
    answer.append(...answerControls(field));
    if (history.length && !editing) answer.append(el('button', { class: 'btn link', onclick: undo }, '↩ חזרה'));
    if (history.length >= 4 && !editing) answer.append(el('button', { class: 'btn link', onclick: () => go('results') }, 'לראות תוצאות עכשיו'));
  } else {
    const n = evaluate(profile).eligible.length;
    chat.append(el('div', { class: 'bubble bot' }, `סיימנו! 🎉 מצאנו ${n} זכויות שמגיעות לך. לכל אחת יש שלבים, רשימת מסמכים וקישור להגשה.`));
    answer.append(el('button', { class: 'btn primary', onclick: () => go('results') }, 'לרשימת הזכויות שלי ←'));
  }
  updateLive();
  answer.querySelector('input')?.focus({ preventScroll: true });
  answer.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function answerControls(field) {
  const def = FIELDS[field];
  const skip = el('button', { class: 'chip', onclick: () => answerWith(field, undefined, true) }, 'לא יודע/ת');
  if (def.type === 'bool') {
    return [
      el('button', { class: 'chip', onclick: () => answerWith(field, true) }, 'כן'),
      el('button', { class: 'chip', onclick: () => answerWith(field, false) }, 'לא'),
      skip,
    ];
  }
  if (def.type === 'choice') {
    return def.options.map((o) => el('button', {
      class: 'chip',
      onclick: () => answerWith(field, o),
    }, choiceLabel(field, o)));
  }
  if (def.type === 'number') {
    const input = el('input', { type: 'number', min: 0, max: 400, inputmode: 'numeric', 'aria-label': def.label });
    const submit = () => {
      const v = Number.parseInt(input.value, 10);
      if (Number.isNaN(v) || v < 0 || v > 400) { input.focus(); input.select(); return; }
      answerWith(field, v);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // otherwise the Enter also "clicks" the next question's first button
      submit();
    });
    return [input, el('button', { class: 'btn primary', onclick: submit }, 'אישור'), skip];
  }
  // multi
  const picked = new Set();
  const chips = def.options.map((o) => {
    const b = el('button', { class: 'chip', 'aria-pressed': 'false' }, OPTION_LABELS[o]);
    b.addEventListener('click', () => {
      if (picked.has(o)) picked.delete(o); else picked.add(o);
      b.setAttribute('aria-pressed', String(picked.has(o)));
    });
    return b;
  });
  return [...chips, el('button', { class: 'btn primary', onclick: () => answerWith(field, [...picked]) }, picked.size ? 'המשך' : 'סיימתי')];
}

function answerWith(field, value, skipped = false) {
  if (skipped) {
    profile._skipped = [...new Set([...(profile._skipped || []), field])];
    delete profile[field];
  } else {
    profile[field] = value;
    profile._skipped = (profile._skipped || []).filter((f) => f !== field);
  }
  history = history.filter((h) => h.field !== field);
  history.push({ field, value, skipped });
  persist();
  if (editing) { editing = null; renderAll(); go('results'); return; }
  renderInterview();
  renderResults();
}

function undo() {
  const last = history.pop();
  if (!last) return;
  delete profile[last.field];
  profile._skipped = (profile._skipped || []).filter((f) => f !== last.field);
  persist();
  renderAll();
}

function updateLive() {
  const res = evaluate(profile);
  $('#live-count').textContent = history.length
    ? `כבר מצאנו ${res.eligible.length} זכויות שמגיעות לך${res.possible.length ? ` · עוד ${res.possible.filter((r) => r.right.kind !== 'expense').length} בבדיקה` : ''}`
    : '';
  const badge = $('#count-badge');
  badge.hidden = !res.eligible.length;
  badge.textContent = res.eligible.length;
}

// ───────── results ─────────
const ORDER = ['urgent', 'automatic', 'income', 'keren', 'business', 'student', 'tax', 'legacy', 'rights'];

function renderResults() {
  const root = $('#results');
  root.replaceChildren();
  if (!history.length) {
    root.append(el('div', { class: 'card' }, 'עוד לא ענית על השאלות. ', el('button', { class: 'btn primary', onclick: () => go('interview') }, 'להתחיל בדיקה')));
    return;
  }
  const res = evaluate(profile);
  const list = eligibleInDisplayOrder(profile);
  const autoCount = list.filter((it) => it.right.claim === 'auto').length;
  const applyCount = list.filter((it) => it.right.claim === 'apply').length;
  const urgent = list.filter(isUrgent).length;

  const summaryText = formatSummary(profile);
  root.append(el('div', { class: 'card summary-card' },
    el('h2', {}, `מגיעות לך ${list.length} זכויות`),
    el('p', { class: 'muted' }, `${autoCount} משולמות אוטומטית · ${applyCount} צריך להגיש${urgent ? ` · ⏰ ${urgent} דחופות (עד 31.12.2026)` : ''}`),
    el('div', { class: 'row' },
      el('a', { class: 'btn', href: `https://wa.me/?text=${encodeURIComponent(summaryText)}`, target: '_blank', rel: 'noopener' }, 'שליחת הסיכום לעצמי בוואטסאפ'),
      el('button', { class: 'btn', onclick: (e) => copy(summaryText, e.currentTarget) }, 'העתקת הסיכום'),
    ),
  ));

  for (const key of ORDER) {
    const items = list.filter((it) => (isUrgent(it) ? 'urgent' : it.right.category) === key);
    if (!items.length) continue;
    root.append(el('section', { class: 'group' }, el('h2', {}, CATEGORY_LABEL[key]), ...items.map(rightCard)));
  }

  const maybe = res.possible.filter((it) => it.right.kind !== 'expense');
  const expenses = res.possible.filter((it) => it.right.kind === 'expense');
  if (maybe.length) {
    root.append(el('section', { class: 'group card' },
      el('h2', {}, '🔍 ייתכן שמגיע לך גם…'),
      el('p', { class: 'muted' }, 'חסר פרט אחד או יותר כדי לדעת:'),
      el('ul', { class: 'maybe' }, maybe.map((it) => el('li', {},
        el('b', {}, it.right.title), ` – חסר: ${it.needs.join(', ')} `,
        el('button', { class: 'btn link', onclick: () => askAgain(it.missing[0]) }, 'להשלים'),
      ))),
    ));
  }
  if (expenses.length) {
    root.append(el('details', { class: 'group card' },
      el('summary', {}, el('b', {}, `💳 החזרי הוצאות שאפשר לבקש אם היו לך (${expenses.length})`)),
      el('ul', { class: 'maybe' }, expenses.map((it) => el('li', {}, el('b', {}, it.right.title), ' – ', it.right.summary))),
      el('button', { class: 'btn', onclick: () => askAgain('expenses') }, 'סימון הוצאות שהיו לי'),
    ));
  }
}

function rightCard(it) {
  const r = it.right;
  const node = $('#tpl-right').content.firstElementChild.cloneNode(true);
  const t = track[r.id] || {};
  $('.right-title', node).textContent = r.title;
  $('.right-amount', node).textContent = it.amount;
  const tags = $('.tags', node);
  tags.append(el('span', { class: 'tag' }, r.provider));
  if (r.claim === 'auto') tags.append(el('span', { class: 'tag auto' }, 'אוטומטי'));
  else if (r.claim === 'apply') tags.append(el('span', { class: 'tag' }, 'צריך להגיש'));
  if (r.urgent) tags.append(el('span', { class: 'tag urgent' }, 'עד 31.12.2026'));
  if (t.status) tags.append(el('span', { class: 'tag status' }, { collecting: 'אוסף מסמכים', submitted: 'הוגש', paid: 'התקבל ✔' }[t.status]));

  const head = $('.right-head', node);
  const body = $('.right-body', node);
  head.addEventListener('click', () => {
    const open = body.hidden;
    body.hidden = !open;
    head.setAttribute('aria-expanded', String(open));
  });

  $('.summary', node).textContent = r.summary;
  const facts = $('.facts', node);
  const howLabel = { auto: 'אוטומטי – רק לוודא שחשבון הבנק מעודכן באתר המילואים', apply: 'צריך להגיש בקשה', auto_or_apply: 'תלוי במצב התעסוקתי – ראו שלבים', info: 'זכות לפי חוק' }[r.claim];
  for (const [k, v] of [['מי משלם', r.provider], ['איך', howLabel], ['מועד', r.deadline]]) facts.append(el('dt', {}, k), el('dd', {}, v));

  for (const s of r.steps(profile)) $('.steps', node).append(el('li', {}, linkify(s)));
  const docs = r.documents(profile);
  if (!docs.length) { $('.docs-h', node).hidden = true; }
  docs.forEach((d, i) => {
    const cb = el('input', { type: 'checkbox' });
    cb.checked = (t.docs || []).includes(i);
    cb.addEventListener('change', () => {
      const cur = new Set((track[r.id] ||= {}).docs || []);
      if (cb.checked) cur.add(i); else cur.delete(i);
      track[r.id].docs = [...cur];
      save(KEYS.track, track);
    });
    $('.docs', node).append(el('li', {}, el('label', {}, cb, el('span', {}, d))));
  });

  const status = $('.status', node);
  status.value = t.status || '';
  if (r.claim !== 'apply') status.closest('.status-row').hidden = true;
  status.addEventListener('change', () => {
    (track[r.id] ||= {}).status = status.value;
    save(KEYS.track, track);
    renderResults();
  });

  if (r.notes) { const n = $('.note', node); n.hidden = false; n.textContent = `⚠️ ${r.notes}`; }
  const src = $('.sources ul', node);
  for (const s of r.sources) src.append(el('li', {}, el('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title)));
  src.append(el('li', {}, `נבדק ב-${fmtDate(CHECKED)}`));

  const packet = submissionPacket(r, profile);
  if (packet) {
    const box = $('.packet', node);
    const btn = el('button', { class: 'btn primary' }, '📝 להכין לי את הבקשה');
    btn.addEventListener('click', () => { box.hidden = false; btn.remove(); renderPacket(box, packet); });
    box.before(btn);
  }
  return node;
}

function renderPacket(box, p) {
  const field = (label, value, copyable) => el('div', { class: 'field' },
    el('b', {}, label),
    el('pre', {}, value),
    copyable ? el('button', { class: 'btn link', onclick: (e) => copy(value, e.currentTarget) }, 'העתקה') : null,
  );
  box.replaceChildren(
    el('h3', {}, 'הבקשה מוכנה – מה למלא בטופס הרשמי'),
    el('p', { class: 'muted' }, 'את הטופס ממלאים וחותמים בעצמך (ההצהרות והחתימה חייבות להיות שלך). פרטים מזהים – ת"ז, שם, מייל וטלפון – ממלאים ישירות בטופס.'),
    field('נושא פנייה (לבחור ברשימה)', p.topic),
    field('סכום מבוקש – הסכום ששילמת בפועל לפי הקבלות, עד התקרה', p.amount),
    field('טקסט חופשי', p.freeText, true),
    el('div', { class: 'row' },
      el('a', { class: 'btn primary', href: p.url, target: '_blank', rel: 'noopener' }, 'לפתיחת הטופס הרשמי ↗'),
    ),
    el('p', { class: 'muted' }, 'אחרי השליחה – לסמן למטה "הגשתי" כדי לעקוב.'),
  );
}

function askAgain(field) {
  profile._skipped = (profile._skipped || []).filter((f) => f !== field);
  editing = field;
  persist();
  go('interview');
}

// ───────── profile ─────────
function renderProfile() {
  const root = $('#profile');
  root.replaceChildren();
  if (!history.length) { root.append(el('p', {}, 'עוד אין פרטים.')); return; }
  for (const h of history) {
    root.append(el('div', { class: 'prof-row' },
      el('span', {}, FIELDS[h.field].label),
      el('span', {}, h.skipped ? 'לא ידוע' : valueLabel(h.field, h.value), ' ',
        el('button', { class: 'btn link', onclick: () => askAgain(h.field) }, 'שינוי')),
    ));
  }
}

// ───────── free-text question (Workers AI) ─────────
const ASK_LIMIT = 20;
const ERRORS = {
  busy: 'העוזר עמוס או שהמכסה היומית החינמית נגמרה. אפשר לנסות שוב מחר.',
  local_limit: `הגעת למכסה של ${ASK_LIMIT} שאלות ליום. אפשר להמשיך מחר.`,
  too_long: 'השאלה ארוכה מדי – נסה/י לקצר.',
  bad_request: 'משהו בשאלה לא נקלט. נסה/י לנסח מחדש.',
  offline: 'העוזר עובד רק כשהאתר עולה לאוויר (לא מקובץ מקומי).',
};
let abort = null;

function askCount() {
  const today = new Date().toISOString().slice(0, 10);
  const c = load(KEYS.ask, {});
  return c.day === today ? c.n : 0;
}
function bumpAsk() {
  const today = new Date().toISOString().slice(0, 10);
  save(KEYS.ask, { day: today, n: askCount() + 1 });
}

async function onAsk(e) {
  e.preventDefault();
  const q = $('#ask-q').value.trim();
  if (!q) return;
  const status = $('#ask-status');
  const out = $('#ask-answer');
  if (!/^https?:$/.test(location.protocol)) { status.textContent = ERRORS.offline; return; }
  if (askCount() >= ASK_LIMIT) { status.textContent = ERRORS.local_limit; return; }
  abort = new AbortController();
  $('#ask-go').disabled = true;
  $('#ask-stop').hidden = false;
  status.textContent = 'חושב… (יכול לקחת עד חצי דקה)';
  out.hidden = true;
  try {
    const { _skipped, ...clean } = profile;
    const r = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: q, profile: clean }),
      signal: abort.signal,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || data.error) throw new Error(data.error || 'upstream');
    bumpAsk();
    out.replaceChildren(...markdownLite(data.text));
    out.hidden = false;
    status.textContent = '';
  } catch (err) {
    status.textContent = err.name === 'AbortError' ? 'נעצר.' : (ERRORS[err.message] || 'משהו השתבש. נסה/י שוב בעוד רגע.');
  } finally {
    $('#ask-go').disabled = false;
    $('#ask-stop').hidden = true;
    abort = null;
  }
}

// Paragraphs, "- " bullets and **bold**, built with textContent only.
function markdownLite(text) {
  const nodes = [];
  let ul = null;
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line) { ul = null; continue; }
    const bullet = /^[-•*]\s+/.test(line);
    const target = el(bullet ? 'li' : 'p');
    const parts = line.replace(/^[-•*]\s+/, '').split(/\*\*(.+?)\*\*/g);
    parts.forEach((part, i) => target.append(i % 2 ? el('b', {}, part) : linkify(part)));
    if (bullet) { if (!ul) { ul = el('ul'); nodes.push(ul); } ul.append(target); } else { ul = null; nodes.push(target); }
  }
  return nodes;
}

// ───────── helpers ─────────
function linkify(text) {
  const frag = document.createDocumentFragment();
  String(text).split(/(https?:\/\/[^\s)]+)/g).forEach((part, i) => {
    frag.append(i % 2 ? el('a', { href: part, target: '_blank', rel: 'noopener' }, part.replace(/^https?:\/\//, '').slice(0, 40)) : part);
  });
  return frag;
}

async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked */ }
  const old = btn.textContent;
  btn.textContent = 'הועתק ✔';
  setTimeout(() => { btn.textContent = old; }, 1500);
}

function fmtDate(iso) {
  const [y, m, d] = iso.split('-');
  return `${Number(d)}.${Number(m)}.${y}`;
}

// ───────── tabs ─────────
function go(view) {
  if (location.hash !== `#${view}`) location.hash = view;
  else showView(view);
}
function showView(view) {
  if (!['interview', 'results', 'profile'].includes(view)) view = 'interview';
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.view === view));
  for (const s of document.querySelectorAll('.view')) s.hidden = s.id !== `view-${view}`;
  if (view === 'interview') renderInterview();
  if (view === 'profile') renderProfile();
  if (view === 'results') renderResults();
  window.scrollTo({ top: 0 });
}

function renderAll() {
  renderInterview();
  renderResults();
  renderProfile();
}

document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
$('#ask-form').addEventListener('submit', onAsk);
$('#ask-stop').addEventListener('click', () => abort?.abort());
$('#restart').addEventListener('click', () => {
  profile = {}; history = []; editing = null; persist(); renderAll(); go('interview');
});
$('#wipe').addEventListener('click', () => {
  if (!confirm('למחוק את כל התשובות והמעקב מהדפדפן הזה?')) return;
  for (const k of Object.values(KEYS)) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
  profile = {}; history = []; track = {}; editing = null; renderAll(); go('interview');
});
$('#checked').textContent = fmtDate(CHECKED);

renderAll();
showView(location.hash.slice(1) || (history.length ? 'results' : 'interview'));
