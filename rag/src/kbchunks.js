// The hand-checked rights knowledge base (src/core/kb/rights.js, verified against the
// official sources on CHECKED) as retrievable chunks. Each chunk cites the right's own official
// sources, so the agent can quote it with a real link. Useful where a source can't be crawled
// (gov.il blocks bots; miluim.idf.il is a JavaScript app).

import { RIGHTS, CHECKED } from './core/kb/rights.js';
import { CONTACTS } from './core/kb/sources.js';
import { sha1 } from './text.js';

const CLAIM = { auto: 'משולם אוטומטית, בלי הגשה', apply: 'צריך להגיש בקשה', auto_or_apply: 'אוטומטי לשכירים; לפעמים צריך להגיש' };

export function rightText(r) {
  const p = {};
  const lines = [
    `${r.title}`,
    `גורם מטפל: ${r.provider}. ${CLAIM[r.claim] || ''}`.trim(),
    r.summary,
    `סכום: ${r.amount(p)}`,
    `מועד: ${r.deadline}`,
  ];
  // Steps can differ by work status (e.g. the 25% extra for the self-employed): list every variant.
  const steps = [...new Set([{}, { employment: 'employee' }, { employment: 'self_employed' }, { employment: 'unemployed' }].flatMap((v) => r.steps(v) || []))];
  if (steps.length) lines.push('איך מממשים:', ...steps.map((s, i) => `${i + 1}. ${s}`));
  const docs = (r.documents(p) || []).filter((d) => !/^מספר תעודת זהות|^פרטי חשבון בנק|^אין לצרף/.test(d));
  if (docs.length) lines.push('מסמכים:', ...docs.map((d) => `• ${d}`));
  if (r.form) lines.push(`הגשה: ${r.form.url} (נושא בטופס: ${r.form.topic})`);
  if (r.notes) lines.push(`הערה: ${r.notes}`);
  return lines.join('\n');
}

export async function kbChunks() {
  const out = [];
  for (const r of RIGHTS) {
    const src = r.sources[0];
    out.push({
      id: (await sha1(`kb#${r.id}`)).slice(0, 20),
      url: src.url,
      site: 'kb',
      source: `מאגר הזכויות (נבדק ${CHECKED})`,
      title: src.title,
      heading: r.title,
      topic: r.category,
      date: CHECKED,
      rightId: r.id,
      text: `${rightText(r)}\nמקורות: ${r.sources.map((s) => s.title).join('; ')}`,
    });
  }
  // Contact points, so "who do I call" has a citable answer.
  out.push({
    id: (await sha1('kb#contacts')).slice(0, 20),
    url: 'https://www.miluim.idf.il/',
    site: 'kb', source: `מאגר הזכויות (נבדק ${CHECKED})`,
    title: 'אתר המילואים – מוקדי בירור', heading: 'למי פונים', topic: 'general', date: CHECKED,
    text: `בירור זכויות ותשלומים: ${CONTACTS.miluimHotline}. קרן הסיוע: ${CONTACTS.kerenWhatsapp}. עצמאים: ${CONTACTS.taxAuthority}.`,
  });
  return out;
}
