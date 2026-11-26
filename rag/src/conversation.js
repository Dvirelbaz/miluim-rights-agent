// One user turn: either part of the eligibility check (src/interview.js) or a free question for the
// agent (src/agent.js). Keeps the order the classic agent had: questions first, then the summary.

import { runAgent } from './agent.js';
import { redactPII } from './text.js';
import { extractProfile } from './profile.js';
import { updatesFromPeriods } from '../public/service.js';
import { FIELDS } from './core/kb/fields.js';
import { QUICK } from './core/engine.js';
import { ELIGIBILITY_INTENT, EXTENDED_INTENT, startInterview, nextQuestion, applyAnswer, afterSummaryOptions, ack } from './interview.js';
import { understand, SMALLTALK_RE } from './understand.js';
import { looksLikeQuestion } from './core/nlu.js';
import { buildSummary, buildPlan } from './plan.js';
import { Citations } from './tools.js';


export async function converse({ env, state, message, answer, emit, chainSpec }) {
  const q = redactPII(String(message || '').slice(0, 1500));
  state.history ||= [];
  state.profile ||= {};
  const remember = (assistantText) => {
    state.history.push({ role: 'user', content: q }, { role: 'assistant', content: assistantText });
    state.history = state.history.slice(-8);
  };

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
    const cites = new Citations();
    const text = buildSummary(state, cites);
    remember(text.replace(/[d+]/g, '').slice(0, 1200));
    emit({ type: 'final', text, sources: cites.list.map(({ n, url, title, source }) => ({ n, url, title, source })) });
    emit({ type: 'plan', plan: buildPlan(state) });
    emit({ type: 'options', options: afterSummaryOptions(state) });
  };

  const resumeQuestion = () => {
    const ev = nextQuestion(state);
    if (ev) emit({ ...ev, kicker: `נחזור לשאלה · ${ev.kicker}` });
    else return proceed();
  };

  // 1) An answer to the pending question.
  if (state.interview?.pending) {
    const field = state.interview.pending;
    // A button, or a short plain answer ("45", "מאה ושתיים", "לוחם", "לא יודע"): code reads it at once.
    const short = q.trim().split(/\s+/).length <= 3;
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

  // Small talk outside the check ("מה קורה", "תודה"): a warm, short reply.
  if (SMALLTALK_RE.test(q)) {
    await runAgent({ env, state, question: q, emit, chainSpec, smalltalk: true });
    if (!state.interview?.done) emit({ type: 'options', options: [{ label: '✅ בדיקת זכאות – מה מגיע לי?', message: 'מה מגיע לי?', kind: 'main' }, { label: '📎 יש לי טופס 3010 (חוסך שאלות)', kind: 'upload' }] });
    return;
  }

  // 2) Starting the check: "מה מגיע לי?", the extended check, or a 3010 that was just read.
  const docTurn = !!state.doc && /העליתי/.test(q);
  const extended = EXTENDED_INTENT.test(q);
  if (ELIGIBILITY_INTENT.test(q) || extended || (docTurn && !state.interview?.done)) {
    startInterview(state, extended ? 'all' : 'quick');
    const acks = [];
    // Details already known from earlier in this conversation are not asked again – say so.
    const known = QUICK.filter((f) => state.profile[f] !== undefined && state.profile[f] !== null);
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
    // An uploaded 3010 fills the day counts (they only go up, never down).
    if (state.doc?.periods?.length && !state.interview.docApplied) {
      const { updates } = updatesFromPeriods(state.doc.periods, state.profile);
      for (const [k, v] of Object.entries(updates)) {
        state.profile[k] = v;
        state.interview.asked = [...new Set([...state.interview.asked, k])];
      }
      if (Object.keys(updates).length) acks.push(`מהטופס: ${Object.entries(updates).map(([k, v]) => ack(k, v)).join(' · ')}`);
      state.interview.docApplied = true;
    }
    return proceed(acks.join(' · '));
  }

  // 3) A free question.
  await runAgent({ env, state, question: q, emit, chainSpec });
}
