// "דיסקית" – the chat agent. Eligibility, answer parsing and progress run here in the browser,
// so the client's details stay on their device. Only free-text questions and the masked text of
// uploaded documents go to the server (Workers AI).

import { evaluate, nextField, eligibleInDisplayOrder, formatSummary, submissionPacket, isUrgent, progress, estimateValue, remainingFields, QUICK } from './engine.js';
import { parseAnswer, looksLikeQuestion } from './nlu.js';
import { extractText, pdfPageImage, maskSensitive, classify, quickFacts, ACCEPT } from './docs.js';
import { periodsFromText, mergePeriods, updatesFromPeriods, describePeriods, isRange } from './service.js';
import { FIELDS, OPTION_LABELS, TIER_LABEL } from './kb/fields.js';
import { RIGHTS, CHECKED } from './kb/rights.js';
import { SELF_EMPLOYED_DOCS } from './kb/forms.js';

// ───────── tiny DOM helpers ─────────
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid);
  return n;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ils = (n) => `₪${Math.round(n).toLocaleString('he-IL')}`;
const fmtDate = (iso) => { const [y, m, d] = iso.split('-'); return `${Number(d)}.${Number(m)}.${y}`; };

// ───────── storage (browser only) ─────────
const KEYS = { profile: 'mr.profile', history: 'mr.history', track: 'mr.track', msgs: 'mr.msgs', docs: 'mr.docs', quota: 'mr.quota', phase: 'mr.phase' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode / full */ } };

let profile = load(KEYS.profile, {});
let history = load(KEYS.history, []);   // [{field, value, skipped}]
let track = load(KEYS.track, {});       // {rightId: {status, docs: [i]}}
let msgs = load(KEYS.msgs, []);         // chat transcript
let docs = load(KEYS.docs, []);         // [{id, name, at, analysis}]
let pending = null;                     // field the agent is waiting for
let editing = null;                     // field re-asked from the profile tab
let busy = false;
// 'quick' = the short check (QUICK fields, then results); 'all' = the optional extended check.
let phase = load(KEYS.phase, 'quick');

function persist() {
  save(KEYS.profile, profile);
  save(KEYS.history, history);
  save(KEYS.msgs, msgs.slice(-150));
  save(KEYS.phase, phase);
}

// ───────── labels ─────────
function choiceLabel(field, o) {
  if (o === 'unknown') return 'לא יודע/ת';
  if (field === 'tier') return `מדרג ${TIER_LABEL[o]}`;
  if (field === 'combatLegacy') return { combat: 'מערך לוחם', hagmar: 'הגמ"ר', rear: 'עורף / מטה' }[o];
  if (o === 'none') return field === 'partner' ? 'רווק/ה' : 'לא';
  return OPTION_LABELS[o] || o;
}
function valueLabel(field, v) {
  if (v === undefined || v === null) return '—';
  if (FIELDS[field]?.type === 'choice') return choiceLabel(field, v);
  if (Array.isArray(v)) return v.length ? v.map((x) => OPTION_LABELS[x] || x).join(', ') : 'אף אחת';
  if (v === true) return 'כן';
  if (v === false) return 'לא';
  return String(v);
}

const PROVIDER_ICON = [[/ביטוח לאומי/, '🏛️'], [/רשות המסים/, '🧾'], [/קרן הסיוע/, '🤝'], [/צה"ל/, '🎖️'], [/רשות המקומית/, '🏙️'], [/חוק/, '⚖️']];
const iconFor = (r) => (PROVIDER_ICON.find(([re]) => re.test(r.provider)) || [, '✨'])[1];

// ───────── conversation content ─────────
const NUMBER_CHIPS = {
  days2026: [10, 20, 30, 45, 60, 90], maxStreak2026: [7, 10, 14, 21, 30], tzav8Days: [0, 30, 60, 120, 240],
  days2025: [0, 10, 20, 30, 60, 90], kidsUnder14: [0, 1, 2, 3, 4], kidsUnder18: [0, 1, 2, 3, 4], studentDays: [10, 21, 50, 80], tzav8MaxStreak: [14, 21, 30, 45, 60],
};

// Quick, accurate answers to the questions people ask mid-interview (no AI needed).
const FAQ = {
  'מה זה מדרג?': 'מ-2026 רוב ההטבות תלויות ב**מדרג הפעילות** של היחידה:\n- א\'+ – גדודים לוחמים\n- א\' – חטיבות\n- ב\' – אוגדות\n- ג\' – הגמ"ר\n- ד\' – יחידות הדרכה ואבטחה\n- ה\' – פיקודים ומטות\nזו המחשה בלבד; השיוך הרשמי נקבע ע"י צה"ל.',
  'איך מבררים את המדרג?': 'מתקשרים ל**מוקד המילואים 1111**, שלוחה 4 ואז שלוחה 1, ושואלים באיזה מדרג פעילות היחידה. בינתיים אפשר לענות "לא יודע/ת" ואציג טווחים.',
  'איפה רואים כמה ימים עשיתי?': 'באזור האישי ב**אתר המילואים** (miluim.idf.il) יש פירוט ימי שמ"פ. אפשר גם להעלות לכאן אישור שמ"פ 📎 ואקרא אותו בשבילך.',
  'מה זה צו 8?': '**צו 8** הוא צו חירום. ימי צו 8 בין 7.10.23 ל-31.12.25 מזכים בהטבות מתקופת המלחמה – וההגשה עליהן נסגרת ב-**31.12.2026**.',
  'למה הרצף חשוב?': 'חלק מההחזרים של קרן הסיוע (בייביסיטר, בעל מקצוע, אובדן הכנסה של בן/בת הזוג) דורשים **10 ימים ברצף**, ומענק העצמאים דורש **21 ימים ברצף**.',
  'מה נחשב הוצאה?': 'הוצאות ששילמת **בזמן** המילואים ובגללם: בייביסיטר (מ-16:00), בעל מקצוע לתקלה בבית, קייטנות, מעבר דירה, פנסיון לכלב, נזק לטלפון/משקפיים, מצבר/פנצ\'ר, כביש 6, טיסה שבוטלה, טיפול רגשי, שיעורים פרטיים. צריך קבלות.',
  'בעל חברה זה עצמאי?': 'לצורך המענקים – כן, **בעל שליטה בחברה** נחשב יחד עם העצמאים (עם מסמכים קצת שונים: נסח חברה ודוחות ESNA).',
};
const HELP = {
  days2026: ['איפה רואים כמה ימים עשיתי?'], tier: ['מה זה מדרג?', 'איך מבררים את המדרג?'], maxStreak2026: ['למה הרצף חשוב?'],
  tzav8Days: ['מה זה צו 8?'], employment: ['בעל חברה זה עצמאי?'], expenses: ['מה נחשב הוצאה?'],
};

// One-line confirmation of what we understood, shown on top of the next question.
function ack(field, v) {
  switch (field) {
    case 'days2026': return v >= 60 ? `${v} ימים 💪 תודה על השירות` : `${v} ימים`;
    case 'tier': return v === 'unknown' ? 'מדרג לא ידוע – אציג טווחים' : `מדרג ${TIER_LABEL[v]}`;
    case 'kidsUnder14': return v ? `${v} ילדים עד 14` : 'אין ילדים עד 14';
    case 'tzav8Days': return v ? `${v} ימי צו 8` : 'בלי ימי צו 8';
    default: return `${FIELDS[field].label}: ${valueLabel(field, v)}`;
  }
}

// ───────── chat rendering ─────────
const chatEl = () => $('#chat');

function logoSvg(cls = '') { return el('span', { class: `avatar ${cls}` }, svgUse()); }
function svgUse() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#logo');
  s.append(u);
  return s;
}

function renderMsg(m) {
  if (m.role === 'me') return el('div', { class: 'msg me' }, el('div', { class: 'bubble' }, m.text));
  const body = (() => {
    switch (m.type) {
      case 'hero': return heroNode();
      case 'found': return foundNode(m);
      case 'activity': return activityNode(m);
      case 'analysis': return analysisNode(m.data, m.name);
      case 'finish': return finishNode(m);
      case 'question': return questionNode(m);
      case 'rights': return rightsNode(m);
      case 'donecheck': return donecheckNode();
      case 'md': return el('div', { class: 'bubble' }, ...markdownLite(m.text));
      default: return el('div', { class: 'bubble' }, ...(m.q ? [m.pre ? `${m.pre}` : '', el('span', { class: 'q-text' }, m.text)] : [m.text]));
    }
  })();
  return el('div', { class: 'msg' }, logoSvg(), body);
}

function addMsg(m) {
  msgs.push(m);
  const node = renderMsg(m);
  chatEl().append(node);
  persist();
  scrollChat();
  return node;
}

function scrollChat() {
  const last = chatEl().lastElementChild;
  if (last) last.scrollIntoView({ block: 'end', behavior: reduced ? 'auto' : 'smooth' });
}

async function typing(label, ms) {
  const node = el('div', { class: 'msg' }, logoSvg(), el('div', { class: 'bubble' },
    el('span', { class: 'typing' }, el('i'), el('i'), el('i')),
    label ? el('span', { class: 'muted shimmer' }, label) : null));
  chatEl().append(node);
  scrollChat();
  await sleep(reduced ? 50 : ms);
  node.remove();
}

async function say(text, opts = {}) {
  await typing(opts.label, opts.ms ?? Math.min(800, 300 + text.length * 6));
  return addMsg({ role: 'agent', type: opts.md ? 'md' : 'text', text, q: opts.q, pre: opts.pre });
}

// One compact card per question: what we just understood, "question X of Y", the short
// question, a hint, and how many new rights the previous answer unlocked.
function questionNode(m) {
  return el('div', { class: 'bubble qcard' },
    m.ack ? el('div', { class: 'q-ack' }, `✓ ${m.ack}`) : null,
    m.kicker ? el('div', { class: 'q-kicker' }, m.kicker) : null,
    el('div', { class: 'q-title' }, m.text),
    m.hint ? el('div', { class: 'q-hint' }, m.hint) : null,
    m.found?.length ? el('button', {
      class: 'newpill', type: 'button', title: m.found.join(' · '),
      onclick: () => go('results'),
    }, `✨ נמצאו עוד ${m.found.length} זכויות`) : null);
}

// Live activity indicator: a message with steps that turn from spinner to ✓.
function activity(title, labels) {
  const m = { role: 'agent', type: 'activity', title, steps: labels.map((label) => ({ label, state: 'wait' })) };
  msgs.push(m);
  const node = renderMsg(m);
  chatEl().append(node);
  scrollChat();
  const api = {
    node,
    run(i, label) {
      m.steps.forEach((s, j) => { if (j < i && s.state !== 'err') s.state = 'ok'; });
      m.steps[i].state = 'run';
      if (label) m.steps[i].label = label;
      redrawIn(api, m);
    },
    label(i, label) { m.steps[i].label = label; redrawIn(api, m); },
    done(title2) { m.steps.forEach((s) => { if (s.state !== 'err') s.state = 'ok'; }); if (title2) m.title = title2; redrawIn(api, m); },
    fail(i, label) { m.steps[i].state = 'err'; if (label) m.steps[i].label = label; m.steps.slice(i + 1).forEach((s) => { s.state = 'skip'; }); redrawIn(api, m); },
  };
  return api;
}
function redrawIn(api, m) {
  const fresh = renderMsg(m);
  api.node.replaceWith(fresh);
  api.node = fresh;
  persist();
}
function activityNode(m) {
  const running = m.steps.some((s) => s.state === 'run' || s.state === 'wait');
  const failed = m.steps.some((s) => s.state === 'err');
  // Once finished, the steps fold into one line (expandable) so the chat stays clean.
  if (!running && !failed) {
    return el('details', { class: 'bubble activity-done' },
      el('summary', {}, `${m.title} · ${m.steps.length} שלבים`),
      el('ul', { class: 'activity' }, m.steps.map((s) => el('li', { class: 'ok' }, el('span', { class: 'dot' }, '✓'), s.label))));
  }
  return el('div', { class: 'bubble wide' },
    el('div', { class: 'activity-head' }, el('span', { class: running ? 'shimmer' : '' }, m.title)),
    el('ul', { class: 'activity' }, m.steps.filter((s) => s.state !== 'skip').map((s) => el('li', { class: s.state },
      el('span', { class: 'dot' }, s.state === 'ok' ? '✓' : s.state === 'err' ? '✕' : ''), s.label))));
}

function heroNode() {
  const providers = new Set(RIGHTS.map((r) => r.provider.split(' ')[0])).size;
  return el('div', { class: 'bubble wide hero card' },
    (() => { const s = svgUse(); s.setAttribute('class', 'hero-logo'); return s; })(),
    el('h2', {}, 'מה ', el('span', { class: 'grad' }, 'מגיע לך'), ' על המילואים?'),
    el('p', {}, 'היי, אני דיסקית 👋 בשיחה של 3 דקות אבדוק מול כל הזכויות, אראה כמה זה שווה, אקרא מסמכים שתעלו – ואכין לכם את הטפסים.'),
    el('div', { class: 'stats' },
      el('div', { class: 'stat' }, el('b', {}, String(RIGHTS.length)), el('span', {}, 'זכויות במאגר')),
      el('div', { class: 'stat' }, el('b', {}, String(providers)), el('span', {}, 'גופים')),
      el('div', { class: 'stat' }, el('b', {}, '3 דק\''), el('span', {}, 'זמן ממוצע')),
      el('div', { class: 'stat' }, el('b', {}, fmtDate(CHECKED)), el('span', {}, 'עדכון אחרון'))));
}

function foundNode(m) {
  return el('div', { class: 'found' },
    el('div', { class: 'found-title' }, m.items.length > 1 ? `🎉 מצאתי ${m.items.length} זכויות חדשות` : '🎉 מצאתי זכות חדשה'),
    el('ul', {}, m.items.map((it, i) => el('li', { style: `animation-delay:${i * 90}ms` }, el('span', {}, it.title), el('b', {}, it.amount)))));
}

function finishNode(m) {
  const total = el('div', { class: 'big' }, ils(0));
  setTimeout(() => countUp(total, m.total), 200);
  return el('div', { class: 'bubble wide hero card' },
    el('div', { class: 'kicker' }, m.welcome ? 'ברוך שובך 👋' : m.quick ? 'הבדיקה המהירה הסתיימה' : 'הבדיקה הושלמה'),
    el('h2', {}, `מגיעות לך ${m.count} זכויות 🎉`),
    total,
    el('p', {}, 'שווי משוער של התשלומים הוודאיים. בתוכנית שלך מחכה רשימה מסודרת: מה דחוף, מה להגיש ומה יגיע לבד.'),
    el('div', { class: 'row', style: 'justify-content:center' },
      el('button', { class: 'btn primary', onclick: () => go('results') }, '📋 לתוכנית שלי ←'),
      m.quick && m.more ? el('button', { class: 'btn ghost', onclick: startExtended }, `🔍 עוד ${m.more} שאלות – ${m.maybe ? `אולי עוד ${m.maybe} זכויות` : 'לבדיקה מלאה'}`) : null));
}

function analysisNode(a, name) {
  return el('div', { class: 'bubble wide' },
    el('div', { class: 'analysis' },
      el('div', { class: 'an-head' }, el('span', { class: 'an-icon' }, a.icon || '📄'),
        el('div', {}, el('div', { class: 'an-type' }, a.docType || 'מסמך'), el('div', { class: 'muted' }, name || ''))),
      a.summary ? el('div', {}, a.summary) : null,
      a.facts?.length ? el('div', { class: 'facts-grid' }, a.facts.map((f) => el('div', { class: 'fact' }, el('span', {}, f.label), el('b', {}, f.value)))) : null,
      a.conclusions?.length ? el('div', {}, el('b', {}, 'מסקנות'), el('ul', { class: 'concl' }, a.conclusions.map((c) => el('li', {}, c)))) : null,
      a.issues?.length ? el('div', {}, el('b', {}, 'שימו לב'), el('ul', { class: 'concl issue' }, a.issues.map((c) => el('li', {}, `⚠️ ${c}`)))) : null,
      a.rightIds?.length ? el('div', {}, el('b', {}, 'מתאים כאסמכתא ל:'), el('div', { class: 'row' },
        a.rightIds.map((id) => { const r = RIGHTS.find((x) => x.id === id); return r ? el('button', { class: 'chip', onclick: () => openRight(id, true) }, `${iconFor(r)} ${r.title}`) : null; }))) : null,
      a.note ? el('div', { class: 'muted' }, a.note) : null));
}

// ───────── suggestions ─────────
function setSuggest(items) {
  const box = $('#suggest');
  box.replaceChildren(...items.map((it, i) => el('button', {
    class: `chip ${it.kind || ''}`, style: `animation-delay:${i * 40}ms`, type: 'button',
    onclick: () => { if (!busy) it.run(); },
  }, it.label)));
  // keep the newest message visible above the sticky composer + chips
  document.documentElement.style.setProperty('--composer-h', `${$('.composer-wrap').offsetHeight + 16}px`);
  scrollChat();
}

function questionSuggestions(field) {
  const def = FIELDS[field];
  const send = (label, value) => ({ label, run: () => userAnswer(label, field, { value }) });
  let items = [];
  if (def.type === 'bool') items = [send('כן', true), send('לא', false)];
  else if (def.type === 'choice') items = def.options.map((o) => send(choiceLabel(field, o), o));
  else if (def.type === 'number') items = (NUMBER_CHIPS[field] || []).map((n) => send(String(n), n));
  else if (def.type === 'multi') return multiSuggestions(field);
  if (!def.options?.includes('unknown')) items.push({ label: 'לא יודע/ת', kind: 'q-skip', run: () => userAnswer('לא יודע/ת', field, { skip: true }) });
  for (const q of HELP[field] || []) items.push({ label: q, kind: 'q', run: () => onUserText(q) });
  if (history.length) items.push({ label: '↩ חזרה', kind: 'q-back', run: undo });
  return items;
}

let multiPicked = new Set();
function multiSuggestions(field) {
  const def = FIELDS[field];
  return [
    ...def.options.map((o) => ({
      label: `${multiPicked.has(o) ? '✓ ' : ''}${OPTION_LABELS[o]}`,
      kind: multiPicked.has(o) ? 'main' : '',
      run: () => { if (multiPicked.has(o)) multiPicked.delete(o); else multiPicked.add(o); setSuggest(multiSuggestions(field)); },
    })),
    { label: multiPicked.size ? `סיימתי (${multiPicked.size}) ←` : 'לא היו הוצאות', kind: 'main', run: () => {
      const v = [...multiPicked];
      userAnswer(v.length ? v.map((x) => OPTION_LABELS[x]).join(', ') : 'לא היו הוצאות', field, { value: v });
    } },
    ...(HELP[field] || []).map((q) => ({ label: q, kind: 'q', run: () => onUserText(q) })),
  ];
}

function afterFinishSuggestions() {
  const firstApply = eligibleInDisplayOrder(profile).find((it) => it.right.claim === 'apply' && !isDone(it.right.id));
  const more = phase === 'quick' ? remainingFields(profile, 'all').length : 0;
  return [
    { label: '📋 לתוכנית שלי', kind: 'main', run: () => go('results') },
    more ? { label: `🔍 בדיקה מורחבת (עוד ${more} שאלות)`, run: startExtended } : null,
    firstApply ? { label: `📝 להכין: ${firstApply.right.title}`, run: () => openRight(firstApply.right.id, true) } : null,
    { label: '📎 להעלות מסמך לבדיקה', run: () => $('#file').click() },
    { label: 'מה הכי דחוף אצלי?', kind: 'q', run: () => onUserText('מה הכי דחוף אצלי?') },
    { label: 'איך מגישים לקרן הסיוע?', kind: 'q', run: () => onUserText('איך מגישים לקרן הסיוע?') },
  ].filter(Boolean);
}

// ───────── the interview ─────────
const interviewStarted = () => msgs.some((m) => m.q || m.type === 'question');

function quickCounts() {
  const done = history.filter((h) => QUICK.includes(h.field)).length;
  return { done, total: done + remainingFields(profile, 'quick').length };
}

// opts: ack (what we understood from the last answer), found (titles it unlocked), lead (e.g. "נחזור לשאלה").
async function askNext(opts = {}) {
  const field = editing || nextField(profile, phase);
  pending = field;
  updateStatus();
  if (!field) return phase === 'quick' && !editing ? quickDone() : finish();
  multiPicked = new Set(Array.isArray(profile[field]) ? profile[field] : []);
  const def = FIELDS[field];
  let kicker;
  if (editing) kicker = 'עדכון פרט';
  else if (phase === 'quick') { const c = quickCounts(); kicker = `שאלה ${c.done + 1} מתוך ${c.total}`; }
  else kicker = `בדיקה מורחבת · עוד ${remainingFields(profile, 'all').length} שאלות`;
  if (opts.lead) kicker = `${opts.lead} · ${kicker}`;
  await typing(null, 380);
  addMsg({ role: 'agent', type: 'question', field, text: def.short || def.question, hint: def.hint, kicker, ack: opts.ack, found: opts.found });
  setSuggest(questionSuggestions(field));
  $('#msg').placeholder = def.type === 'number' ? 'אפשר גם לכתוב, למשל "בערך 40"' : 'אפשר גם לכתוב במילים שלך, או לשאול שאלה…';
}

function summaryCard(quick) {
  const list = eligibleInDisplayOrder(profile);
  const res = evaluate(profile);
  return {
    role: 'agent', type: 'finish', quick, count: list.length,
    total: list.reduce((s, it) => s + estimateValue(it), 0),
    more: quick ? remainingFields(profile, 'all').length : 0,
    maybe: res.possible.filter((x) => x.right.kind !== 'expense').length,
  };
}

async function quickDone() {
  pending = null;
  await typing('מסכמת', 700);
  addMsg(summaryCard(true));
  confetti();
  await askDone();
  updateStatus();
  setSuggest(afterFinishSuggestions());
  $('#msg').placeholder = 'שאלו כל שאלה על הזכויות, או העלו מסמך 📎';
}

// After the summary: let the client tick what they already submitted, once.
async function askDone() {
  if (msgs.some((m) => m.type === 'donecheck')) return;
  if (!eligibleInDisplayOrder(profile).some((it) => it.right.claim === 'apply')) return;
  await typing(null, 400);
  addMsg({ role: 'agent', type: 'donecheck' });
}

function startExtended() {
  if (busy) return;
  phase = 'all';
  persist();
  go('chat');
  setSuggest([]);
  addMsg({ role: 'me', text: '🔍 בדיקה מורחבת' });
  askNext({ lead: 'יאללה' });
}

async function finish() {
  pending = null;
  const last = msgs[msgs.length - 1];
  if (last?.type === 'finish') {
    await say(`עדכנתי ✔ עכשיו מגיעות לך ${eligibleInDisplayOrder(profile).length} זכויות.`);
  } else {
    await typing('מסכמת את כל הזכויות', 700);
    addMsg(summaryCard(false));
    confetti();
    await askDone();
  }
  updateStatus();
  setSuggest(afterFinishSuggestions());
  $('#msg').placeholder = 'שאלו כל שאלה על הזכויות, או העלו מסמך 📎';
}

function eligibleIds() { return new Set(evaluate(profile).eligible.map((x) => x.right.id)); }

async function commit(field, result) {
  busy = true;
  try { await applyAnswer(field, result); } finally { busy = false; }
}

async function applyAnswer(field, result) {
  const before = eligibleIds();
  if (result.skip) {
    profile._skipped = [...new Set([...(profile._skipped || []), field])];
    delete profile[field];
  } else {
    profile[field] = result.value;
    profile._skipped = (profile._skipped || []).filter((f) => f !== field);
  }
  history = history.filter((h) => h.field !== field);
  history.push({ field, value: result.value, skipped: !!result.skip });
  const wasEditing = editing === field;
  if (wasEditing) editing = null;
  persist();

  const fresh = evaluate(profile).eligible.filter((x) => !before.has(x.right.id));
  if (fresh.length) toast(`✨ נמצאו עוד <b>${fresh.length}</b> זכויות`);
  renderResults();
  await askNext({ ack: result.skip ? 'דילגנו – אפשר להשלים אחר כך' : ack(field, result.value), found: fresh.map((x) => x.right.title) });
}

function userAnswer(text, field, result) {
  setSuggest([]);
  addMsg({ role: 'me', text });
  commit(field, result);
}

async function onUserText(raw) {
  const text = raw.trim();
  if (!text || busy) return;
  $('#msg').value = '';
  autoGrow();
  if (!history.length && !pending && !interviewStarted()) {
    // first message before the interview started
    addMsg({ role: 'me', text });
    if (looksLikeQuestion(text)) { await answerQuestion(text); }
    return askNext({ lead: 'בואו נתחיל 🚀' });
  }
  if (pending) {
    const r = parseAnswer(pending, text);
    if (r.value !== undefined || r.skip) return userAnswer(text, pending, r);
    addMsg({ role: 'me', text });
    setSuggest([]);
    if (r.question || text.length > 25 || FAQ[text]) {
      await answerQuestion(text);
      return askNext({ lead: 'נחזור לשאלה' });
    }
    await say('לא בטוחה שהבנתי 🤔 אפשר לבחור מהאפשרויות למטה, לכתוב במילים אחרות – או לשאול אותי שאלה.');
    setSuggest(questionSuggestions(pending));
    return;
  }
  addMsg({ role: 'me', text });
  setSuggest([]);
  if (!(await answerQuestion(text))) setSuggest(afterFinishSuggestions());
}

function undo() {
  const last = history.pop();
  if (!last) return;
  delete profile[last.field];
  profile._skipped = (profile._skipped || []).filter((f) => f !== last.field);
  persist();
  addMsg({ role: 'me', text: '↩ חזרה לשאלה הקודמת' });
  renderResults();
  askNext({ lead: 'חזרנו אחורה' });
}

// ───────── AI questions ─────────
const QUOTA = 30;
function quotaLeft() {
  const today = new Date().toISOString().slice(0, 10);
  const q = load(KEYS.quota, {});
  return QUOTA - (q.day === today ? q.n : 0);
}
function useQuota() {
  const today = new Date().toISOString().slice(0, 10);
  const q = load(KEYS.quota, {});
  save(KEYS.quota, { day: today, n: (q.day === today ? q.n : 0) + 1 });
}
const ERRORS = {
  busy: 'המכסה היומית של ה-AI החינמי נגמרה או שהוא עמוס. אפשר לנסות שוב מחר – וכל שאר האתר ממשיך לעבוד.',
  quota: `הגעת ל-${QUOTA} פניות ל-AI היום. אפשר להמשיך מחר.`,
  offline: 'ה-AI עובד רק כשהאתר באוויר (לא מקובץ מקומי).',
  too_long: 'ההודעה ארוכה מדי.',
};

// Only the client's own recent messages – the small model tends to copy its earlier answers.
function recentHistory() {
  return msgs.slice(-12).filter((m) => m.role === 'me').slice(-4)
    .map((m) => `משרת: ${String(m.text).slice(0, 160)}`).join('\n');
}

async function answerQuestion(q) {
  busy = true;
  try {
    if (FAQ[q]) {
      await typing('מחפשת בתשובות המוכנות', 600);
      addMsg({ role: 'agent', type: 'md', text: FAQ[q] });
      return;
    }
    if (!/^https?:$/.test(location.protocol)) { await say(ERRORS.offline); return; }
    if (quotaLeft() <= 0) { await say(ERRORS.quota); return; }
    const act = activity('דיסקית חושבת…', ['מבינה את השאלה', `מצליבה מול ${RIGHTS.length} הזכויות והפרטים שלך`, 'מנסחת תשובה (AI חינמי)']);
    act.run(0);
    await sleep(350);
    act.run(1);
    await sleep(350);
    act.run(2);
    const { _skipped, ...clean } = profile;
    const res = await fetch('/api/ask', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: q, profile: clean, pending: pending ? FIELDS[pending].question : '', history: recentHistory() }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok || data.error) {
      act.fail(2, 'ה-AI לא זמין כרגע');
      await say(ERRORS[data.error] || 'משהו השתבש בדרך ל-AI. נסו שוב בעוד רגע.');
      return;
    }
    useQuota();
    act.done('✓ בדקתי');
    addMsg({ role: 'agent', type: 'md', text: data.text });
    if (data.suggestions?.length && !pending) {
      // the AI's follow-up questions first, then the usual next steps
      setSuggest([...data.suggestions.map((s) => ({ label: s, kind: 'q', run: () => onUserText(s) })), ...afterFinishSuggestions().slice(0, 2)]);
      return true;
    }
  } finally {
    busy = false;
  }
}

// ───────── documents ─────────
const DOC_RIGHTS = {
  payslip: ['keren_spouse_income', 'keren_abroad', 'btl_tagmul'], service: ['tax_points', 'tagmul_nosaf', 'tagmul_meyuhad'],
  btl: ['legacy_unemployed', 'legacy_unemployed_spouse', 'keren_birth_leave', 'keren_spouse_income'],
  receipt: ['keren_babysitter', 'keren_home_repair', 'keren_camps', 'keren_moving', 'keren_pets', 'keren_equipment', 'keren_vehicle', 'keren_road6'],
  study: ['student_tuition', 'student_tutoring'], accountant: ['self_employed_tax_track', 'legacy_spouse_self_employed', 'keren_spouse_income'],
  lease: ['keren_moving'], debrief: ['keren_equipment', 'keren_vehicle', 'keren_flights'], therapy: ['keren_mental_2026', 'legacy_emotional'],
};

async function handleFiles(files) {
  if (!files.length) return;
  if (location.hash !== '#chat') go('chat');
  for (const f of files) await analyzeFile(f);
}

async function analyzeFile(file) {
  busy = true;
  setSuggest([]);
  addMsg({ role: 'me', text: `📎 ${file.name}` });
  const act = activity('דיסקית קוראת את המסמך', ['קוראת את הקובץ', 'מחלצת טקסט', 'מסתירה מספרי ת"ז, חשבון וטלפון', 'מזהה את סוג המסמך', 'קוראת את תאריכי סבבי השירות', 'מנתחת את המסמך', 'מעדכנת את הפרטים שלך']);
  try {
    act.run(0);
    await sleep(250);
    act.run(1);
    let read;
    try {
      read = await extractText(file, (s) => act.label(1, s));
    } catch (e) {
      act.fail(1, { too_big: 'הקובץ גדול מדי (עד 15MB)', unsupported: 'סוג קובץ לא נתמך' }[e.message] || 'לא הצלחתי לקרוא את הקובץ');
      await say('לא הצלחתי לקרוא את הקובץ 😕 נסו PDF, תמונה ברורה (JPG/PNG), Word או טקסט.');
      return;
    }
    const text = read.text || '';
    if (text.replace(/\s/g, '').length < 20 && !read.image) {
      act.fail(1, 'לא נמצא טקסט במסמך');
      await say('לא מצאתי טקסט קריא במסמך. אם זו תמונה – נסו צילום חד וישר יותר.');
      return;
    }
    act.run(2);
    const masked = maskSensitive(text);
    const hiddenCount = masked.count + (read.hidden || 0);
    act.label(2, hiddenCount ? `הוסתרו ${hiddenCount} מספרים רגישים` : 'לא נמצאו מספרים רגישים');
    await sleep(250);
    act.run(3);
    const guess = classify(masked.text);
    act.label(3, `נראה כמו: ${guess.label}`);
    const online = /^https?:$/.test(location.protocol) && quotaLeft() > 0;
    const { _skipped, _periods, ...clean } = profile;

    // The document analysis (type, facts, other details) runs while the dates are being read.
    const analysisCall = online && masked.text.replace(/\s/g, '').length >= 20
      ? fetch('/api/analyze', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: masked.text.slice(0, 6000), guess: guess.label, profile: clean }),
      }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
      : Promise.resolve({});

    // Service dates: a photo/scan goes to a vision model; a text PDF with no dates in its text too.
    act.run(4);
    let periods = periodsFromText(masked.text);
    let image = read.image;
    let usedImage = false;
    if (!image && read.pdf && !periods.length && guess.id === 'service') image = await pdfPageImage(read.pdf, (s) => act.label(4, s)).catch(() => null);
    if (image && online) {
      act.label(4, 'מסתכלת על הטבלה ומזהה את תאריכי הסבבים (עד חצי דקה)');
      const v = await fetch('/api/read-service', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image }),
      }).then((r) => r.json()).catch(() => ({}));
      if (v.periods?.length) { periods = v.periods; useQuota(); usedImage = true; }
    }
    act.label(4, periods.length ? `נמצאו ${periods.length} סבבי שירות` : 'לא נמצאו תאריכי שירות במסמך');

    act.run(5);
    const data = await analysisCall;
    let analysis = data.analysis || null;
    if (analysis) useQuota();
    if (!analysis) {
      const qf = quickFacts(masked.text);
      analysis = {
        docType: guess.label, summary: '', conclusions: [], issues: [], updates: {}, rightIds: [],
        facts: [...qf.dates.slice(0, 2).map((v) => ({ label: 'תאריך', value: v })), ...qf.amounts.slice(0, 2).map((v) => ({ label: 'סכום', value: v }))],
      };
    }
    if (!periods.length && analysis.periods?.length) periods = analysis.periods;

    // Update the answers automatically: service periods are counted here, other fields come from the AI.
    act.run(6);
    profile._periods = mergePeriods(profile._periods, periods);
    const { updates: dayUps, summary } = updatesFromPeriods(profile._periods, profile);
    const aiUps = Object.fromEntries(Object.entries(analysis.updates || {})
      .filter(([f]) => FIELDS[f] && !DAY_FIELDS.includes(f) && (profile[f] === undefined || profile[f] === null)));
    const ups = { ...aiUps, ...dayUps };
    const before = eligibleIds();
    applyUpdates(ups);
    const eligible = eligibleIds();
    const fresh = [...eligible].filter((id) => !before.has(id));
    const possible = new Set(evaluate(profile).possible.map((x) => x.right.id));
    const related = [...new Set([...(analysis.rightIds || []), ...(DOC_RIGHTS[guess.id] || [])])]
      .filter((id) => eligible.has(id) || possible.has(id)).slice(0, 5);
    analysis = { ...analysis, icon: guess.icon, rightIds: related };
    act.done('✓ קראתי את המסמך ועדכנתי');
    addMsg({ role: 'agent', type: 'analysis', data: analysis, name: file.name });
    docs.unshift({ id: Date.now(), name: file.name, at: new Date().toISOString(), analysis });
    save(KEYS.docs, docs.slice(0, 30));
    renderDocs();

    // What changed, in plain words.
    const lines = [];
    const counted = periods.filter((p) => !isRange(p));
    if (counted.length) lines.push(`**זיהיתי ${counted.length === 1 ? 'סבב שירות אחד' : `${counted.length} סבבי שירות`}:**`, ...describePeriods(counted).map((d) => `- ${d}`));
    for (const r of periods.filter(isRange)) {
      lines.push(`בטופס מופיע טווח כולל ${describePeriods([r])[0]} – זה לא שירות רצוף, ולכן לא אחלק אותו לשנים לבד. אשאל אותך כמה ימים היו בכל שנה.`);
    }
    if (Object.keys(ups).length) {
      lines.push('', '**עדכנתי אצלך:**', ...Object.entries(ups).map(([f, v]) => `- ${FIELDS[f].label}: ${valueLabel(f, v)}`));
    } else if (periods.length) {
      lines.push('', 'הפרטים שלך כבר כוללים את הימים האלה (או יותר), אז לא שיניתי כלום.');
    }
    if (counted.length === 1) lines.push('', 'בטופס הזה יש סבב אחד – אם עשית עוד מילואים, אפשר להעלות גם את שאר הטפסים ואחבר את הכל.');
    if (usedImage) lines.push('', '🔒 כדי לקרוא את הטבלה שלחתי את התמונה לניתוח, אחרי שהשחרתי בה מספרי זהות. היא לא נשמרת.');
    if (fresh.length) lines.push('', `✨ בזכות המסמך נפתחו ${fresh.length} זכויות חדשות.`);
    if (lines.length) addMsg({ role: 'agent', type: 'md', text: lines.join('\n') });

    // The rights as they stand now, then any questions still needed.
    if (evaluate(profile).eligible.length) addMsg(rightsSnapshot());
    await continueAfterDocument();
  } finally {
    busy = false;
  }
}

const DAY_FIELDS = ['days2026', 'days2025', 'maxStreak2026', 'tzav8Days', 'tzav8MaxStreak'];

// Sets answers that came from a document, as if the client had answered them.
function applyUpdates(ups) {
  for (const [f, v] of Object.entries(ups)) {
    profile[f] = v;
    profile._skipped = (profile._skipped || []).filter((x) => x !== f);
    history = history.filter((h) => h.field !== f);
    history.push({ field: f, value: v, skipped: false, src: 'doc' });
  }
  persist();
  renderResults();
  updateStatus();
}

async function continueAfterDocument() {
  const next = editing || nextField(profile, phase);
  if (next) {
    const left = phase === 'quick' ? remainingFields(profile, 'quick').length : remainingFields(profile, 'all').length;
    await say(left > 1 ? `כדי להשלים את התמונה אני צריכה עוד ${left} פרטים קצרים 👇` : 'עוד פרט אחד ואני מסיימת 👇');
    pending = null;
    return askNext();
  }
  pending = null;
  updateStatus();
  if (!msgs.some((m) => m.type === 'donecheck')) addMsg({ role: 'agent', type: 'donecheck' });
  setSuggest(afterFinishSuggestions());
}

// A snapshot of the plan for the chat: urgent / to submit / automatic, with amounts.
function rightsSnapshot() {
  const list = eligibleInDisplayOrder(profile);
  const pick = (f) => list.filter(f).map((it) => ({ id: it.right.id, title: it.right.title, amount: it.amount.replace(/^הערכה: /, '') }));
  return {
    role: 'agent', type: 'rights',
    total: list.reduce((s, it) => s + estimateValue(it), 0),
    count: list.length,
    groups: [
      ['⏰ דחוף', pick((it) => isUrgent(it) && !isDone(it.right.id))],
      ['📝 להגיש', pick((it) => !isUrgent(it) && it.right.claim === 'apply' && !isDone(it.right.id))],
      ['💰 יגיע לבד', pick((it) => it.right.claim === 'auto')],
    ].filter(([, items]) => items.length),
  };
}

function rightsNode(m) {
  return el('div', { class: 'bubble wide rights-card' },
    el('div', { class: 'rc-head' }, el('b', {}, `מגיעות לך ${m.count} זכויות`), el('span', { class: 'rc-total' }, ils(m.total))),
    m.groups.map(([title, items]) => el('div', { class: 'rc-group' },
      el('div', { class: 'rc-title' }, title),
      el('ul', {}, items.slice(0, 6).map((it) => el('li', {}, el('button', { class: 'rc-item', onclick: () => openRight(it.id, false) }, it.title), el('span', {}, it.amount)))),
      items.length > 6 ? el('div', { class: 'muted' }, `ועוד ${items.length - 6}…`) : null)),
    el('div', { class: 'row' }, el('button', { class: 'btn primary sm', onclick: () => go('results') }, '📋 לתוכנית המלאה')));
}

// ───────── "what did I already do" ─────────
const isDone = (id) => ['done', 'submitted', 'paid'].includes(track[id]?.status);
function setDone(id, done) {
  (track[id] ||= {}).status = done ? 'done' : '';
  save(KEYS.track, track);
  renderResults();
}

function donecheckNode() {
  const items = eligibleInDisplayOrder(profile).filter((it) => it.right.claim === 'apply');
  if (!items.length) return el('div', { class: 'bubble' }, 'אין בקשות שצריך להגיש – כל מה שמגיע לך משולם אוטומטית 🎉');
  return el('div', { class: 'bubble wide donecheck' },
    el('div', { class: 'q-kicker' }, 'שלב אחרון'),
    el('div', { class: 'q-title' }, 'יש משהו שכבר הגשת או קיבלת?'),
    el('div', { class: 'q-hint' }, 'סמן/י – וזה יוצא מהתוכנית שלך. אפשר לשנות בכל רגע.'),
    el('ul', { class: 'dc-list' }, items.map((it) => {
      const cb = el('input', { type: 'checkbox' });
      cb.checked = isDone(it.right.id);
      cb.addEventListener('change', () => { setDone(it.right.id, cb.checked); if (!pending) setSuggest(afterFinishSuggestions()); });
      return el('li', {}, el('label', {}, cb, el('span', {}, `${iconFor(it.right)} ${it.right.title}`)));
    })),
    el('div', { class: 'row' }, el('button', { class: 'btn primary', onclick: () => go('results') }, '✓ סיימתי – לתוכנית שלי')));
}

// ───────── status bar ─────────
let lastTotal = 0;
function updateStatus() {
  const bar = $('#statusbar');
  bar.hidden = !history.length;
  let step;
  let pct;
  if (pending && !editing && phase === 'quick') {
    const c = quickCounts();
    step = `בדיקה מהירה · שאלה ${c.done + 1} מתוך ${c.total}`;
    pct = c.total ? (c.done / c.total) * 100 : 0;
  } else if (pending && !editing) {
    const prog = progress(profile, history.map((h) => h.field));
    step = `בדיקה מורחבת · עוד ${prog.remaining} שאלות`;
    pct = prog.percent;
  } else {
    step = phase === 'quick' && remainingFields(profile, 'all').length ? '✓ הבדיקה המהירה הושלמה' : '✓ הבדיקה הושלמה';
    pct = 100;
  }
  $('#sb-step').textContent = step;
  $('#sb-fill').style.width = `${Math.round(pct)}%`;

  const list = eligibleInDisplayOrder(profile);
  const total = list.reduce((s, it) => s + estimateValue(it), 0);
  for (const n of $$('.js-count')) n.textContent = String(list.length);
  for (const n of $$('.js-total')) countUp(n, total, lastTotal);
  lastTotal = total;
  const badge = $('#count-badge');
  if (list.length && badge.textContent !== String(list.length)) { badge.classList.remove('pop'); void badge.offsetWidth; badge.classList.add('pop'); }
  badge.hidden = !list.length;
  badge.textContent = list.length;
}

function countUp(node, to, from = 0) {
  if (reduced || from === to) { node.textContent = ils(to); return; }
  const t0 = performance.now();
  const dur = 900;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - (1 - k) ** 3;
    node.textContent = ils(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ───────── the action plan ─────────
// Instead of one long list: 1) urgent, 2) applications to submit, 3) money that arrives by itself,
// 4) good to know. Each application shows its main action without having to open it.
function renderResults() {
  const root = $('#results');
  root.replaceChildren();
  if (!history.length) {
    root.append(el('div', { class: 'card hero' },
      (() => { const s = svgUse(); s.setAttribute('class', 'hero-logo'); return s; })(),
      el('h2', {}, 'עוד לא בדקנו 🙂'),
      el('p', {}, '7 שאלות קצרות בשיחה – והתוכנית שלך תופיע כאן.'),
      el('div', { class: 'row', style: 'justify-content:center' }, el('button', { class: 'btn primary', onclick: () => go('chat') }, 'להתחיל בדיקה ←'))));
    return;
  }
  const res = evaluate(profile);
  const list = eligibleInDisplayOrder(profile);
  const total = list.reduce((s, it) => s + estimateValue(it), 0);
  // Anything the client marked as already submitted/received leaves the work sections.
  const open = (it) => !(it.right.claim === 'apply' && isDone(it.right.id));
  const urgent = list.filter((it) => isUrgent(it) && open(it));
  const apply = list.filter((it) => it.right.claim === 'apply' && !isUrgent(it) && open(it));
  const auto = list.filter((it) => it.right.claim === 'auto');
  const info = list.filter((it) => !isUrgent(it) && ['info', 'auto_or_apply'].includes(it.right.claim));
  const handled = list.filter((it) => !open(it));
  const toSubmit = list.filter((it) => it.right.claim === 'apply');
  const submitted = handled.length;
  const summaryText = formatSummary(profile);

  root.append(el('div', { class: 'card res-hero' },
    el('div', { class: 'kicker', style: 'color:rgba(243,241,231,.75)' }, 'התוכנית שלך'),
    el('h2', {}, `מגיעות לך ${list.length} זכויות`),
    el('div', { class: 'big' }, ils(total)),
    el('div', { class: 'muted' }, `שווי משוער של תשלומים ודאיים${toSubmit.length ? ` · הגשת ${submitted} מתוך ${toSubmit.length} בקשות` : ''}`),
    el('div', { class: 'row' },
      el('a', { class: 'btn gold', href: `https://wa.me/?text=${encodeURIComponent(summaryText)}`, target: '_blank', rel: 'noopener' }, 'שליחה לעצמי בוואטסאפ'),
      el('button', { class: 'btn', onclick: (e) => copy(summaryText, e.currentTarget) }, 'העתקה'),
      el('button', { class: 'btn', onclick: () => go('chat') }, '💬 שאלה לדיסקית'))));

  let n = 0;
  const section = (title, sub, nodes) => {
    n += 1;
    return el('section', { class: 'plan-sec' }, el('h2', {}, el('span', { class: 'num' }, String(n)), title), sub ? el('p', {}, sub) : null, nodes);
  };

  if (urgent.length) {
    root.append(section('⏰ דחוף – לפני 31.12.2026', 'אחרי התאריך הזה כבר לא אפשר להגיש על 2023–2025.', urgent.map((it, i) => rightCard(it, i, true))));
  }
  if (apply.length) {
    root.append(section('📝 בקשות שכדאי להגיש', 'לכל בקשה הכנו את הטופס שדה-אחרי-שדה. מגישים בעצמכם, בערך 5 דקות לבקשה.', apply.map((it, i) => rightCard(it, i, true))));
  }
  if (auto.length) {
    const autoTotal = auto.reduce((s, it) => s + estimateValue(it), 0);
    root.append(section('💰 יגיע אליך לבד', 'לא צריך להגיש כלום – רק לוודא שחשבון הבנק מעודכן.', el('div', { class: 'card' },
      el('ul', { class: 'auto-list' }, auto.map((it) => el('li', {},
        el('span', {}, `${iconFor(it.right)} ${it.right.title}`),
        el('b', {}, estimateValue(it) ? ils(estimateValue(it)) : it.amount.replace(/^הערכה: /, ''))))),
      autoTotal ? el('div', { class: 'muted', style: 'margin-top:8px' }, `סה"כ משוער: ${ils(autoTotal)} · רוב התשלומים מגיעים עד 1.5.2027 (כלכלת בית – בספטמבר)`) : null,
      el('div', { class: 'bank-check' }, '🏦', el('span', {}, 'לוודא שחשבון הבנק מעודכן באזור האישי ב',
        el('a', { href: 'https://www.miluim.idf.il/', target: '_blank', rel: 'noopener' }, 'אתר המילואים'), '. התשלומים נכנסים לחשבון הרשום שם.')))));
  }
  if (info.length) {
    root.append(section('ℹ️ טוב לדעת', null, info.map((it, i) => rightCard(it, i, false))));
  }
  if (!urgent.length && !apply.length && toSubmit.length) {
    root.prepend(el('div', { class: 'card all-done' }, '🎉 סימנת שהגשת את כל הבקשות. נשאר רק לחכות לתשובות – ולוודא שחשבון הבנק מעודכן.'));
  }
  if (handled.length) {
    root.append(el('details', { class: 'card handled' },
      el('summary', {}, el('b', {}, `✅ כבר טיפלת (${handled.length})`)),
      el('ul', { class: 'auto-list' }, handled.map((it) => el('li', {},
        el('span', {}, `${iconFor(it.right)} ${it.right.title}`),
        el('button', { class: 'btn link', onclick: () => { setDone(it.right.id, false); toast('הוחזר לתוכנית'); } }, '↩ להחזיר לתוכנית'))))));
  }

  const maybe = res.possible.filter((it) => it.right.kind !== 'expense');
  const more = remainingFields(profile, 'all').length;
  if (more || maybe.length) {
    root.append(el('div', { class: 'card more-card' },
      el('h2', {}, '🔍 אולי מגיע לך עוד'),
      el('p', {}, maybe.length ? `עוד ${maybe.length} זכויות תלויות בפרטים שעוד לא שאלנו (בייביסיטר, אובדן הכנסה של בן/בת הזוג, טיפולים ועוד).` : 'כמה שאלות נוספות יכולות לחשוף החזרים על הוצאות.'),
      el('button', { class: 'btn primary', onclick: startExtended }, more ? `לבדיקה מורחבת – עוד ${more} שאלות` : 'להשלמת פרטים')));
  }
}

function rightCard(it, i, actionable = false) {
  const r = it.right;
  const t = track[r.id] || {};
  const body = el('div', { class: 'right-body', hidden: true });
  const head = el('button', { class: 'right-head', 'aria-expanded': 'false' },
    el('span', { class: 'r-icon' }, iconFor(r)),
    el('span', { class: 'right-title' }, r.title),
    el('span', { class: 'chev' }, '▾'),
    el('span', { class: 'right-amount' }, it.amount),
    el('span', { class: 'tags' },
      el('span', { class: 'tag' }, r.provider),
      r.claim === 'auto' ? el('span', { class: 'tag auto' }, 'אוטומטי') : r.claim === 'apply' ? el('span', { class: 'tag' }, 'צריך להגיש') : null,
      r.urgent ? el('span', { class: 'tag urgent' }, 'עד 31.12.2026') : null,
      isDone(r.id) ? el('span', { class: 'tag status' }, '✅ טופל') : t.status === 'collecting' ? el('span', { class: 'tag status' }, 'בתהליך') : null));
  head.addEventListener('click', () => {
    const open = body.hidden;
    body.hidden = !open;
    head.setAttribute('aria-expanded', String(open));
    if (open && !body.childElementCount) fillBody(body, it);
  });
  // Applications show their main action right away – no need to open the card first.
  const cta = actionable && r.claim === 'apply' ? el('div', { class: 'action-cta' },
    submissionPacket(r, profile)
      ? el('button', { class: 'btn primary sm', onclick: () => openRight(r.id, true) }, '📝 הכנת הטופס')
      : el('button', { class: 'btn primary sm', onclick: () => openRight(r.id, false) }, '👀 מה צריך לעשות'),
    el('button', { class: 'btn ghost sm', onclick: () => { setDone(r.id, true); toast(`✅ <b>${escapeHtml(r.title)}</b> יצא מהתוכנית`); } }, '✓ כבר הגשתי'),
    el('span', { class: 'muted' }, `📅 ${r.deadline}`)) : null;
  return el('article', { class: 'right card', id: `r-${r.id}`, style: `animation-delay:${Math.min(i, 8) * 50}ms` }, head, cta, body);
}

function fillBody(body, it) {
  const r = it.right;
  const t = track[r.id] || {};
  const howLabel = { auto: 'אוטומטי – רק לוודא שחשבון הבנק מעודכן באתר המילואים', apply: 'צריך להגיש בקשה', auto_or_apply: 'תלוי במצב התעסוקתי – ראו שלבים', info: 'זכות לפי חוק' }[r.claim];
  const haveDocs = docs.filter((d) => d.analysis?.rightIds?.includes(r.id));
  body.append(
    el('p', {}, r.summary),
    el('dl', { class: 'facts' }, ...[['מי משלם', r.provider], ['איך', howLabel], ['מועד', r.deadline]].flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])));

  const packet = submissionPacket(r, profile);
  if (packet) {
    const slot = el('div');
    const btn = el('button', { class: 'btn primary' }, '📝 להכין לי את הטופס – שדה אחרי שדה');
    btn.addEventListener('click', () => { btn.remove(); slot.replaceWith(formPreview(r, packet)); });
    body.append(btn, slot);
  }
  if (r.id === 'self_employed_tax_track') {
    body.append(el('details', { class: 'card', style: 'margin-top:12px' }, el('summary', {}, el('b', {}, 'מסמכים לפי סוג העסק (מדף העצמאים של קרן הסיוע)')),
      Object.entries(SELF_EMPLOYED_DOCS).map(([k, v]) => el('div', {}, el('h3', {}, k), el('ul', {}, v.map((d) => el('li', {}, d)))))));
  }
  body.append(el('h3', {}, 'שלבים'), el('ol', {}, r.steps(profile).map((s) => el('li', {}, linkify(s)))));
  const docList = r.documents(profile);
  if (docList.length) {
    body.append(el('h3', {}, 'מסמכים להכין'));
    if (haveDocs.length) body.append(el('div', { class: 'note', style: 'background:var(--mint)' }, `📎 כבר העלית מסמך מתאים: ${haveDocs.map((d) => d.name).join(', ')}`));
    body.append(el('ul', { class: 'docs' }, docList.map((d, i) => {
      const cb = el('input', { type: 'checkbox' });
      cb.checked = (t.docs || []).includes(i);
      cb.addEventListener('change', () => {
        const cur = new Set((track[r.id] ||= {}).docs || []);
        if (cb.checked) cur.add(i); else cur.delete(i);
        track[r.id].docs = [...cur];
        save(KEYS.track, track);
      });
      return el('li', {}, el('label', {}, cb, el('span', {}, d)));
    })));
  }
  if (r.claim === 'apply') {
    body.append(el('div', { class: 'status-row' }, isDone(r.id)
      ? el('button', { class: 'btn ghost', onclick: () => { setDone(r.id, false); toast('הוחזר לתוכנית'); } }, '↩ עוד לא הגשתי – להחזיר לתוכנית')
      : el('button', { class: 'btn ghost', onclick: () => { setDone(r.id, true); confetti(); toast(`✅ <b>${escapeHtml(r.title)}</b> יצא מהתוכנית`); } }, '✓ הגשתי / קיבלתי – להוציא מהתוכנית')));
  }
  if (r.notes) body.append(el('p', { class: 'note' }, `⚠️ ${r.notes}`));
  body.append(el('details', { class: 'sources' }, el('summary', {}, 'מקורות'),
    el('ul', {}, r.sources.map((s) => el('li', {}, el('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title))), el('li', {}, `נבדק ב-${fmtDate(CHECKED)}`))));
}

// Field-by-field preview of the official form.
function formPreview(r, p) {
  const copyBtn = (v) => el('button', { class: 'btn sm ghost', onclick: (e) => copy(v, e.currentTarget) }, 'העתקה');
  const rows = (p.rows || []).map((f) => {
    let val;
    if (f.kind === 'you') val = el('span', { class: 'you' }, `✍️ ממלאים בעצמכם${f.hint ? ` – ${f.hint}` : ''}`);
    else if (f.kind === 'check') val = el('span', {}, '☑️ לסמן – רק אם זה נכון');
    else if (f.kind === 'sign') val = el('span', {}, `🖊️ ${f.hint}`);
    else if (f.kind === 'file') val = el('div', {}, f.hint ? el('div', { class: 'muted' }, f.hint) : null, el('ul', {}, (f.list || []).map((d) => el('li', {}, d))));
    else val = el('div', { class: 'fp-val' }, el('pre', {}, f.value || ''), copyBtn(f.value || ''), f.hint ? el('div', { class: 'muted', style: 'flex-basis:100%' }, f.hint) : null);
    return el('li', { class: `fp-row k-${f.kind}` },
      el('div', { class: 'fp-label' }, f.label, f.required ? el('span', { class: 'req' }, ' *') : null),
      f.kind === 'fixed' || f.kind === 'profile' || f.kind === 'amount' || f.kind === 'text' ? val : el('div', { class: 'fp-val' }, val));
  });
  const all = (p.rows || []).filter((f) => f.value).map((f) => `${f.label}: ${f.value}`).join('\n');
  return el('div', { class: 'formprev' },
    el('div', { class: 'fp-head' }, el('b', {}, `📝 ${p.formTitle}`), el('span', { class: 'muted' }, `${(p.rows || []).length} שדות · נושא: ${p.topic}. ממלאים, מצרפים וחותמים בעצמכם – ההצהרות והחתימה חייבות להיות שלכם.`)),
    rows.length ? el('ol', { class: 'fp-rows' }, rows) : el('div', { class: 'fp-row' }, el('pre', {}, p.freeText)),
    el('div', { class: 'fp-foot row' },
      el('a', { class: 'btn primary', href: p.url, target: '_blank', rel: 'noopener', onclick: () => { (track[r.id] ||= {}).status ||= 'collecting'; save(KEYS.track, track); } }, 'לפתיחת הטופס הרשמי ↗'),
      el('button', { class: 'btn ghost', onclick: (e) => copy(all, e.currentTarget) }, 'העתקת כל הערכים')));
}

function openRight(id, withForm) {
  go('results');
  renderResults();
  setTimeout(() => {
    const card = document.getElementById(`r-${id}`);
    if (!card) return;
    const head = $('.right-head', card);
    if (head.getAttribute('aria-expanded') !== 'true') head.click();
    $('.action-cta', card)?.remove();
    if (withForm) $('.right-body .btn.primary', card)?.click();
    card.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }, 60);
}

function reAsk(field) {
  profile._skipped = (profile._skipped || []).filter((f) => f !== field);
  editing = field;
  persist();
  go('chat');
  setSuggest([]);
  askNext({ lead: 'נשלים פרט אחד' });
}

// ───────── docs tab ─────────
function renderDocs() {
  const root = $('#docs-list');
  root.replaceChildren(...docs.map((d) => el('div', { class: 'card doc-rec' }, analysisNode(d.analysis, `${d.name} · ${new Date(d.at).toLocaleDateString('he-IL')}`),
    el('div', { class: 'row' }, el('button', { class: 'btn sm danger', onclick: () => { docs = docs.filter((x) => x.id !== d.id); save(KEYS.docs, docs); renderDocs(); } }, 'הסרה')))));
  const b = $('#docs-badge');
  b.hidden = !docs.length;
  b.textContent = docs.length;
}

// ───────── profile tab ─────────
function renderProfile() {
  const root = $('#profile');
  root.replaceChildren();
  if (!history.length) { root.append(el('p', {}, 'עוד אין פרטים.')); return; }
  for (const h of history) {
    root.append(el('div', { class: 'prof-row' },
      el('span', {}, FIELDS[h.field].label),
      el('span', {}, h.skipped ? 'לא ידוע' : valueLabel(h.field, h.value), ' ',
        el('button', { class: 'btn link', onclick: () => reAsk(h.field) }, 'שינוי'))));
  }
}

// ───────── effects ─────────
function toast(html) {
  const t = el('div', { class: 'toast' });
  t.innerHTML = html; // callers escape dynamic text
  $('#toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, 2600);
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function confetti() {
  if (reduced) return;
  const c = $('#confetti');
  const ctx = c.getContext('2d');
  c.width = innerWidth * devicePixelRatio;
  c.height = innerHeight * devicePixelRatio;
  ctx.scale(devicePixelRatio, devicePixelRatio);
  const colors = ['#d9b44a', '#f3d98b', '#4c6b3c', '#9dc27f', '#2f5940', '#ffffff'];
  const parts = Array.from({ length: 140 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120, y: innerHeight * 0.35, vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 13 - 4,
    s: 5 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: colors[(Math.random() * colors.length) | 0],
  }));
  const t0 = performance.now();
  const frame = (t) => {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.35; p.x += p.vx; p.y += p.vy; p.vx *= 0.99; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (t - t0 < 2600) requestAnimationFrame(frame); else ctx.clearRect(0, 0, innerWidth, innerHeight);
  };
  requestAnimationFrame(frame);
}

// ───────── text helpers ─────────
function markdownLite(text) {
  const nodes = [];
  let ul = null;
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line) { ul = null; continue; }
    const bullet = /^[-•*]\s+/.test(line);
    const target = el(bullet ? 'li' : 'p');
    line.replace(/^[-•*]\s+/, '').split(/\*\*(.+?)\*\*/g).forEach((part, i) => target.append(i % 2 ? el('b', {}, part) : linkify(part)));
    if (bullet) { if (!ul) { ul = el('ul'); nodes.push(ul); } ul.append(target); } else { ul = null; nodes.push(target); }
  }
  return nodes;
}
function linkify(text) {
  const frag = document.createDocumentFragment();
  String(text).split(/(https?:\/\/[^\s)]+|go\.idf\.il\/\w+)/g).forEach((part, i) => {
    if (i % 2) frag.append(el('a', { href: part.startsWith('http') ? part : `https://${part}`, target: '_blank', rel: 'noopener' }, part.replace(/^https?:\/\//, '').slice(0, 40)));
    else frag.append(part);
  });
  return frag;
}
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); } catch { /* blocked */ }
  const old = btn.textContent;
  btn.textContent = 'הועתק ✔';
  setTimeout(() => { btn.textContent = old; }, 1400);
}

// ───────── views ─────────
function go(view) {
  if (location.hash !== `#${view}`) location.hash = view;
  else showView(view);
}
function showView(view) {
  if (!['chat', 'results', 'docs', 'profile'].includes(view)) view = 'chat';
  for (const b of $$('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.view === view));
  for (const s of $$('.view')) s.hidden = s.id !== `view-${view}`;
  if (view === 'results') renderResults();
  if (view === 'profile') renderProfile();
  if (view === 'docs') renderDocs();
  if (view === 'chat') scrollChat(); else window.scrollTo({ top: 0 });
}

function autoGrow() {
  const t = $('#msg');
  t.style.height = 'auto';
  t.style.height = `${Math.min(140, t.scrollHeight)}px`;
}

// ───────── wiring ─────────
function wire() {
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
  $$('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
  $('#composer').addEventListener('submit', (e) => { e.preventDefault(); onUserText($('#msg').value); });
  $('#msg').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onUserText($('#msg').value); } });
  $('#msg').addEventListener('input', autoGrow);
  $('#file').accept = ACCEPT;
  $('#attach').addEventListener('click', () => $('#file').click());
  $('#dropzone').addEventListener('click', () => $('#file').click());
  $('#file').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; handleFiles(f); });
  // drag & drop anywhere on the page
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { depth++; $('#drop').hidden = false; $('#dropzone').classList.add('over'); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) { $('#drop').hidden = true; $('#dropzone').classList.remove('over'); } });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    $('#drop').hidden = true;
    $('#dropzone').classList.remove('over');
    handleFiles([...(e.dataTransfer?.files || [])]);
  });
  $('#restart').addEventListener('click', () => {
    if (!confirm('להתחיל שיחה חדשה? התשובות הקודמות יימחקו (המסמכים והמעקב יישארו).')) return;
    profile = {}; history = []; msgs = []; editing = null; pending = null; phase = 'quick'; persist(); boot();
    go('chat');
  });
  $('#wipe').addEventListener('click', () => {
    if (!confirm('למחוק את כל המידע (תשובות, שיחה, מסמכים ומעקב) מהדפדפן הזה?')) return;
    for (const k of Object.values(KEYS)) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
    profile = {}; history = []; msgs = []; docs = []; track = {}; editing = null; pending = null; phase = 'quick'; boot();
    go('chat');
  });
  $('#checked').textContent = `מעודכן ל-${fmtDate(CHECKED)}`;
}

function boot() {
  chatEl().replaceChildren();
  const restored = msgs.length;
  if (restored) {
    for (const m of msgs) chatEl().append(renderMsg(m));
  } else {
    addMsg({ role: 'agent', type: 'hero' });
  }
  updateStatus();
  renderResults();
  renderDocs();
  if (!history.length && !interviewStarted()) {
    setSuggest([
      { label: '🚀 בואו נתחיל (7 שאלות)', kind: 'main', run: () => { addMsg({ role: 'me', text: 'בואו נתחיל' }); setSuggest([]); askNext(); } },
      { label: '📎 יש לי מסמך – תבדקי אותו', run: () => $('#file').click() },
      { label: 'מה זה מדרג?', kind: 'q', run: () => onUserText('מה זה מדרג?') },
    ]);
    return;
  }
  // Users of the old version who already answered everything go straight to the full view.
  if (phase === 'quick' && !nextField(profile, 'quick') && msgs.some((m) => m.type === 'finish' && !m.quick)) phase = 'all';
  // Returning users whose answers predate the chat transcript: greet them with their summary
  // instead of an almost empty screen.
  if (!msgs.some((m) => m.type === 'finish' || m.type === 'question') && !nextField(profile, phase)) {
    addMsg({ ...summaryCard(false), welcome: true });
  }
  const field = nextField(profile, phase);
  const last = msgs[msgs.length - 1];
  if (field && last?.type === 'question' && last.field === field) {
    // the question is already the last thing on screen – just wait for the answer
    pending = field;
    updateStatus();
    setSuggest(questionSuggestions(field));
  } else if (field) askNext({ lead: 'נמשיך מאיפה שעצרנו 👋' });
  else { pending = null; updateStatus(); setSuggest(afterFinishSuggestions()); }
}

wire();
boot();
showView(location.hash.slice(1) || 'chat');
