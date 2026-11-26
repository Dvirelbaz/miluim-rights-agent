// One user turn: either part of the eligibility check (src/interview.js) or a free question for the
// agent (src/agent.js). Keeps the order the classic agent had: questions first, then the summary.

import { runAgent } from './agent.js';
import { redactPII } from './text.js';
import { extractProfile } from './profile.js';
import { updatesFromPeriods } from '../public/service.js';
import { FIELDS } from './core/kb/fields.js';
import { QUICK } from './core/engine.js';
import { ELIGIBILITY_INTENT, EXTENDED_INTENT, startInterview, nextQuestion, applyAnswer, afterSummaryOptions, ack } from './interview.js';

const SUMMARY_QUESTION = 'סכם לי את כל הזכויות שמגיעות לי לפי הפרטים שמסרתי.';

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
    await runAgent({ env, state, question: SUMMARY_QUESTION, emit, chainSpec, summary: true });
    emit({ type: 'options', options: afterSummaryOptions(state) });
  };

  // 1) An answer to the pending question.
  if (state.interview?.pending) {
    const field = state.interview.pending;
    const r = applyAnswer(state, q, answer);
    if (r.kind === 'value' || r.kind === 'skip') return proceed(r.ack);
    if (r.kind === 'question') {
      // A question in the middle: answer it from the sources, then come back to the same question.
      await runAgent({ env, state, question: q, emit, chainSpec, side: true });
      const ev = nextQuestion(state);
      if (ev) emit({ ...ev, kicker: `נחזור לשאלה · ${ev.kicker}` });
      return;
    }
    const ev = nextQuestion(state, { ackText: `לא הבנתי את התשובה ל"${FIELDS[field].label}". אפשר לבחור באחד הכפתורים, לכתוב במילים, או לשאול שאלה.` });
    emit(ev);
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
