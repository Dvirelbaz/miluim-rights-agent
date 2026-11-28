// One user turn: either part of the eligibility check (src/interview.js) or a free question for the
// agent (src/agent.js). Keeps the order the classic agent had: questions first, then the summary.

import { runAgent } from './agent.js';
import { redactPII } from './text.js';
import { extractProfile } from './profile.js';
import { updatesFromPeriods } from '../public/service.js';
import { FIELDS } from './core/kb/fields.js';
import { QUICK } from './core/engine.js';
import { ELIGIBILITY_INTENT, EXTENDED_INTENT, AFFIRM, SELF_SERVICE, BACK_RE, neverServed, goBack, recordStep, linkRoles, startInterview, nextQuestion, applyAnswer, afterSummaryOptions, startOptions, ack } from './interview.js';
import { understand, SMALLTALK_RE } from './understand.js';
import { looksLikeQuestion, hebrewNumber } from './core/nlu.js';
import { buildSummary, buildPlan } from './plan.js';


const CAPABILITY_RE = /מה (?:את|אתה|אתם)? ?(?:יודע|יודעת|יכול|יכולה)(?: לעשות)?\??$|מי (?:את|אתה)\??$|במה (?:את|אתה) (?:יכול|יכולה) לעזור|איך (?:את|אתה) (?:עובד|עובדת|יכול|יכולה) לעזור|מה (?:את|אתה) עושה\??$/;
const CAPABILITIES = [
  'אני דיסקית, סוכנת AI לזכויות משרתי ומשרתות מילואים. מה אני יודעת לעשות:',
  '- **בדיקת זכאות:** שאלון קצר (שאלה אחת בכל פעם, עם כפתורי תשובה), ובסופו תכנית עבודה – מה להגיש, אילו מסמכים, עד מתי, ומה מגיע אוטומטית.',
  '- **שאלון מלא:** עוד שאלות, לכל הזכויות (בן/בת זוג, מס, הוצאות ועוד).',
  '- **קריאת טופס 3010:** מצרפים את האישור ואני קוראת ממנו את ימי השירות – פחות שאלות.',
  '- **שאלות חופשיות:** תגמולים, מענקים, קרן הסיוע, סטודנטים, עבודה ומועדים – כל תשובה עם קישור למקור הרשמי.',
].join('\n');

const REGULAR_RE = /(?:^|\s|ב)(?:שירות סדיר|סדיר(?:ה)?$|חייל(?:ת)? סדיר(?:ה)?|בסדיר|שירות קבע|בקבע|משרת(?:ת)? קבע|איש(?:ת)? קבע|אני חייל(?:ת)?$)/;
const REGULAR_TEXT = [
  '**הזכויות כאן הן למשרתי ומשרתות מילואים** – תגמולים, מענקים וקרן הסיוע מגיעים על ימי מילואים, ולא על שירות סדיר או קבע.',
  '',
  'לזכויות בשירות סדיר או קבע כדאי לפנות לקצין/ת הת"ש ביחידה, או לחפש באתר "כל זכות".',
  'אם את/ה עושה גם ימי מילואים – אפשר לבדוק כאן מה מגיע עליהם 👇',
].join('\n');

export async function converse({ env, state, message, answer, emit, chainSpec }) {
  const q = redactPII(String(message || '').slice(0, 1500));
  state.history ||= [];
  state.profile ||= {};
  const remember = (assistantText) => {
    state.history.push({ role: 'user', content: q }, { role: 'assistant', content: assistantText });
    state.history = state.history.slice(-8);
  };

  // A soldier in regular or career service: the rights here are for reservists – say so plainly
  // and end the check, instead of asking questions that don't apply.
  if (REGULAR_RE.test(q) && !/מילואים/.test(q)) {
    if (state.interview) state.interview = { ...state.interview, pending: null };
    remember(REGULAR_TEXT);
    emit({ type: 'final', text: REGULAR_TEXT, sources: [] });
    emit({ type: 'options', options: [{ label: 'אני עושה גם מילואים – לבדיקה', message: 'בדיקת זכאות מהירה', kind: 'main' }] });
    return;
  }

  // Asks the next question, or – when there is none left – writes the summary.
  const proceed = async (ackText) => {
    const ev = nextQuestion(state, { ackText });
    if (ev) {
      remember(ev.text);
      emit(ev);
      return;
    }
    state.interview.pending = null;
    state.interview.done = true;
    emit({ type: 'status', text: 'מסכמת מה מגיע לך…' });
    if (ackText) emit({ type: 'notice', text: `✓ ${ackText}` });
    // Built by code from the eligibility engine: exact amounts and dates, one line per right,
    // grouped by what to do – and the work plan that goes with it.
    const text = buildSummary(state);
    remember(text.slice(0, 1200));
    emit({ type: 'final', text, sources: [] });
    const plan = buildPlan(state);
    if (!plan.actions.length && !plan.automatic.length) {
      // Nothing applies (e.g. no reserve days at all): no plan – a way to correct the answers.
      emit({ type: 'options', options: [{ label: '🔄 לתקן תשובות ולהתחיל מחדש', kind: 'restart' }, { label: 'מה מגיע אחרי שאקרא למילואים?', kind: 'q' }] });
      return;
    }
    // After the full questionnaire the plan opens by itself (after a countdown on the page); after
    // the quick one the person chooses: the plan, or more questions.
    emit({ type: 'plan', plan, open: state.interview.phase === 'all' });
    emit({ type: 'options', options: afterSummaryOptions(state) });
  };

  const resumeQuestion = () => {
    const ev = nextQuestion(state);
    if (ev) emit({ ...ev, kicker: `נחזור לשאלה · ${ev.kicker}` });
    else return proceed();
  };

  // "חזרה לשאלה הקודמת": undo the last answer and ask that question again.
  if (state.interview && BACK_RE.test(q.trim())) {
    if (goBack(state)) {
      const ev = nextQuestion(state, { ackText: 'חוזרים לשאלה הקודמת – אפשר לענות מחדש' });
      if (ev) { remember(ev.text); emit(ev); return; }
    }
  }

  // "לא עשיתי מילואים בכלל": no days in 2026, in the war or in 2025 – straight to the end, without
  // asking about each period (at any point of the check, or before it started).
  if (neverServed(q) && !looksLikeQuestion(q)) {
    if (!state.interview || state.interview.done) startInterview(state, state.interview?.phase || 'quick');
    const zero = ['days2026', 'tzav8Days', 'days2025'];
    for (const f of zero) state.profile[f] = 0;
    state.interview.asked = [...new Set([...(state.interview.asked || []), ...zero])];
    recordStep(state, zero);
    return proceed('בלי ימי מילואים בכלל – לא ב-2026, לא במלחמה ולא ב-2025');
  }

  // 1) An answer to the pending question.
  if (state.interview?.pending) {
    const field = state.interview.pending;
    // "שאלון מלא" in the middle of the quick check: carry on with all the questions.
    if (EXTENDED_INTENT.test(q) && state.interview.phase === 'quick') {
      state.interview.phase = 'all';
      return proceed('עוברים לשאלון המלא – נמשיך מאותה נקודה');
    }
    // A button, or a short plain answer ("45", "מאה ושתיים", "לוחם", "לא יודע"): code reads it at once.
    // A number written in words is read by code at any length ("ארבע מאות וחמש עשרה" = 415).
    const spelledNumber = FIELDS[field]?.type === 'number' && hebrewNumber(q) !== null && !looksLikeQuestion(q);
    const short = q.trim().split(/\s+/).length <= 3 || spelledNumber;
    if (answer || short) {
      const r = applyAnswer(state, q, answer);
      if (r.kind === 'value' || r.kind === 'skip') return proceed(r.ack);
    }
    // Anything else: the AI reads it – every detail stated, and whether it is also a question or small talk.
    emit({ type: 'status', text: 'מבינה את התשובה…' });
    const u = await understand(env, { question: FIELDS[field].short || FIELDS[field].question, field, text: q, chainSpec });
    const got = Object.entries(u.answers);
    if (got.length) {
      for (const [k, v] of got) {
        state.profile[k] = v;
        state.interview.asked = [...new Set([...(state.interview.asked || []), k])];
      }
      recordStep(state, [...got.map(([k]) => k), ...linkRoles(state)]);
      const ackText = got.map(([k, v]) => ack(k, v)).join(' · ');
      if (u.askBack) {
        // An answer and a question together ("45, ומה זה מדרג?"): answer the question too.
        emit({ type: 'notice', text: `✓ ${ackText}` });
        await runAgent({ env, state, question: u.askBack, emit, chainSpec, side: true });
        return resumeQuestion();
      }
      return proceed(ackText);
    }
    if (u.intent === 'smalltalk') {
      await runAgent({ env, state, question: q, emit, chainSpec, smalltalk: true });
      return resumeQuestion();
    }
    if (u.intent === 'question' || looksLikeQuestion(q)) {
      // A question in the middle: answer it from the sources, then come back to the same question.
      await runAgent({ env, state, question: u.askBack || q, emit, chainSpec, side: true });
      return resumeQuestion();
    }
    const ev = nextQuestion(state, { ackText: `לא הצלחתי להבין מזה את "${FIELDS[field].label}". אפשר לבחור באחד הכפתורים, לכתוב במילים שלך, או לשאול שאלה.` });
    emit(ev);
    return;
  }

  // Under every free answer: the way to start the check (until it has started), or – after it –
  // the work plan and the extended check.
  const nextOptions = () => {
    if (state.interview?.done) emit({ type: 'options', options: afterSummaryOptions(state) });
    else if (!state.interview?.pending) { state.offered = true; emit({ type: 'options', options: startOptions() }); }
  };

  // 2) Starting the check: "מה מגיע לי?", "שאלון מלא", "כן" right after it was offered, talking about
  //    one's own service ("עשיתי השנה הרבה מילואים"), or a 3010 that was just read.
  const docTurn = !!state.doc && /העליתי/.test(q);
  const extended = EXTENDED_INTENT.test(q);
  const fresh = !state.interview?.done;
  const accepted = fresh && state.offered && AFFIRM.test(q.trim());
  const aboutMe = fresh && !state.interview && SELF_SERVICE.test(q) && !looksLikeQuestion(q);
  if (ELIGIBILITY_INTENT.test(q) || extended || accepted || aboutMe || (docTurn && fresh)) {
    const continuing = (state.interview?.asked || []).length > 0;
    startInterview(state, extended ? 'all' : 'quick');
    const acks = [];
    if (extended && continuing) acks.push('ממשיכים לשאלון המלא – בלי לחזור על מה שכבר ענית');
    // Details told earlier in the free chat are not asked again – said once, at the first start.
    const known = continuing ? [] : QUICK.filter((f) => state.profile[f] !== undefined && state.profile[f] !== null);
    if (known.length) {
      state.interview.asked = [...new Set([...state.interview.asked, ...known])];
      acks.push(`כבר ידוע לי מהשיחה: ${known.map((f) => ack(f, state.profile[f])).join(' · ')}`);
    }
    // Facts in the same sentence ("עשיתי 45 ימים בגדוד לוחם") already answer some questions.
    const facts = extractProfile(q);
    for (const [k, v] of Object.entries(facts)) {
      state.profile[k] = v;
      state.interview.asked = [...new Set([...state.interview.asked, k])];
      acks.push(ack(k, v));
    }
    if (Object.keys(facts).length) recordStep(state, Object.keys(facts));
    // An uploaded 3010 fills the day counts (they only go up, never down).
    if (state.doc?.periods?.length && !state.interview.docApplied) {
      const { updates } = updatesFromPeriods(state.doc.periods, state.profile);
      for (const [k, v] of Object.entries(updates)) {
        state.profile[k] = v;
        state.interview.asked = [...new Set([...state.interview.asked, k])];
      }
      if (Object.keys(updates).length) {
        acks.push(`מהטופס: ${Object.entries(updates).map(([k, v]) => ack(k, v)).join(' · ')}`);
        recordStep(state, Object.keys(updates)); // "חזרה לשאלה הקודמת" can undo the form's numbers too
      }
      state.interview.docApplied = true;
    }
    return proceed(acks.join(' · '));
  }

  // "מה את/ה יודע/ת לעשות?": a fixed answer about this service (there is no source to cite for it).
  if (CAPABILITY_RE.test(q)) {
    remember(CAPABILITIES);
    emit({ type: 'final', text: CAPABILITIES, sources: [] });
    return nextOptions();
  }

  // Small talk ("מה קורה", "תודה"): a warm, short reply.
  if (SMALLTALK_RE.test(q)) {
    await runAgent({ env, state, question: q, emit, chainSpec, smalltalk: true });
    return nextOptions();
  }

  // 3) A free question.
  await runAgent({ env, state, question: q, emit, chainSpec });
  return nextOptions();
}
