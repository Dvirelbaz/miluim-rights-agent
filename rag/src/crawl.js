// Crawls the official sources into heading-based chunks.
// String processing only, so it runs both in the Worker (weekly refresh) and in Node
// (scripts/crawl.mjs). Every request goes through src/polite.js (allowlist, once a week,
// slow, identified bot, stop when refused) – this file never calls fetch itself.

import { cleanHebrew, sha1 } from './text.js';

// Where to start and which links to follow. `max` caps pages per site.
export const SITES = [
  {
    id: 'btl',
    name: 'ביטוח לאומי',
    base: 'https://www.btl.gov.il',
    seeds: ['/benefits/Reserve_Service/Pages/default.aspx'],
    follow: /^\/benefits\/Reserve_Service\/(?:[A-Za-z]+\/)?Pages\/[^"?#]+\.aspx$/i,
    skip: /korona|_vti_bin|RssPage|איגרת/i,
    depth: 2,
    max: 25,
  },
  {
    id: 'kolzchut',
    name: 'כל זכות',
    base: 'https://www.kolzchut.org.il',
    seeds: [
      '/he/מילואים',
      '/he/תגמולים_לחיילי_מילואים',
      '/he/תגמול_מיוחד_לחיילי_מילואים',
      '/he/תגמול_נוסף_לחיילי_מילואים',
      '/he/נקודות_זיכוי_ממס_הכנסה_ללוחמי_מילואים',
      '/he/איסור_פיטורים_או_פגיעה_בתנאי_העסקת_עובדים_שיצאו_לשירות_מילואים',
      '/he/מדריך_למשרתי_מילואים_ובני_משפחותיהם_במלחמת_חרבות_ברזל_והמלחמה_מול_איראן',
      '/he/שאלות_ותשובות_למשרתי_מילואים_במלחמת_חרבות_ברזל_והמלחמה_מול_איראן',
      '/he/מדריך_למשתחררים_משירות_מילואים_במלחמת_חרבות_ברזל_והמלחמה_מול_איראן',
      '/he/תשלומים_והחזרי_הוצאות_בגין_שירות_מילואים',
      '/he/סטודנטים_במילואים',
      '/he/עבודה_ומילואים',
      '/he/הטבות_לחיילי_מילואים',
      '/he/משפחה_ומילואים',
    ],
    // Only reserve-duty pages; no namespaces (קטגוריה:, מיוחד:) and no generic portals.
    follow: /^\/he\/[^:"?#]*(?:מילואים|צו_8|צו_9|3010|משרתי|לוחמ)[^:"?#]*$/,
    skip: /הצבעה|מגורים_נפרדים|מתקני_שירותים|התנדבות|הנפקת_תעודת_פטור|פטור_משירות|חובת_שירות/,
    depth: 1,
    max: 110,
  },
  {
    // A JavaScript site: the public article pages load their text from the site's own API.
    // Only the listed public pages, no link following. Dvir approved this on 26.11.2026.
    id: 'miluim',
    name: 'אתר המילואים',
    base: 'https://www.miluim.idf.il',
    api: true,
    seeds: ['/articles-list/מדיניות-2026/', '/articles-list/קרן-הסיוע-למשרתי-המילואים/'],
    follow: /^$/,
    depth: 0,
    max: 5,
  },
];

// ───────── HTML → sections ─────────

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '' };
export function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function between(html, startRe, endRes) {
  const a = html.search(startRe);
  if (a < 0) return null;
  // Start after the opening tag that matched.
  const open = html.indexOf('>', a);
  let rest = html.slice(open + 1);
  let cut = rest.length;
  for (const re of endRes) {
    const b = rest.search(re);
    if (b > 0 && b < cut) cut = b;
  }
  return rest.slice(0, cut);
}

// Turns an HTML fragment into lines, with headings marked as "## " / "### ".
export function htmlToLines(fragment) {
  // Raw newlines in the HTML source are just spaces; lines come only from block tags.
  const t = fragment
    .replace(/\s+/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|form|button)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<div[^>]*(?:id="toc"|class="[^"]*\b(?:toc|mw-editsection|noprint|navbox|kz-nav)\b)[^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<span class="mw-editsection[\s\S]*?<\/span>\s*<\/span>/gi, ' ')
    .replace(/<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, inner) => `\n${n <= 2 ? '##' : '###'} ${inner.replace(/<[^>]+>/g, ' ')}\n`)
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<(br|tr|p|div|ul|ol|table|dd|dt|blockquote)\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|ul|ol|table|li|dd|dt|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(t)
    .split('\n')
    .map((l) => cleanHebrew(l).replace(/(\s*\|\s*)+$/, '').replace(/^\|\s*/, ''))
    .filter((l) => l && l !== '•' && !/^[|\s•]+$/.test(l));
}

// Sections that are navigation, not content.
const BOILER = /^(ארגוני סיוע|עוד באתר|גורמים מסייעים|גורמי ממשל|מוקדים ממשלתיים|ראו גם|קישורים חיצוניים|הערות שוליים|מקורות|חקיקה, תקנות ונהלים|חקיקה ונהלים|חקיקה|פסקי דין|תודות|מידע נוסף|ארגונים|גורמי סיוע|אילו ארגונים|מקורות מידע|ספרות|קישורים)/;

export function linesToSections(lines, pageTitle) {
  const sections = [];
  let cur = { heading: pageTitle, lines: [] };
  for (const l of lines) {
    const h = /^(#{2,3}) (.+)$/.exec(l);
    if (h) {
      if (cur.lines.length) sections.push(cur);
      const heading = cleanHebrew(h[2]);
      cur = { heading, lines: [], level: h[1].length, parent: h[1].length === 3 ? lastH2(sections, cur) : null };
      continue;
    }
    // A bold "ראו גם" line starts a list of links: skip until the next heading.
    if (/^(ראו גם|לקריאה נוספת|קישורים שימושיים):?$/.test(l)) cur.skip = true;
    if (!cur.skip) cur.lines.push(l);
  }
  if (cur.lines.length) sections.push(cur);
  return sections.filter((s) => !BOILER.test(s.heading) && s.lines.join('').length >= 40);
}

function lastH2(sections, cur) {
  if (cur.level === 2) return cur.heading;
  for (let i = sections.length - 1; i >= 0; i--) if (sections[i].level === 2) return sections[i].heading;
  return cur.parent || null;
}

// Splits long sections into ~900-character pieces on line boundaries, keeping table header lines
// together with the rows that follow.
export function chunkSection(sec, { size = 900, min = 120 } = {}) {
  const out = [];
  let buf = [];
  let len = 0;
  for (const l of sec.lines) {
    if (len + l.length > size && len >= min) {
      out.push(buf.join('\n'));
      buf = buf.slice(-1); // one line of overlap keeps a table header or a lead-in sentence
      len = buf[0]?.length || 0;
    }
    buf.push(l);
    len += l.length + 1;
  }
  if (buf.length && (len >= 40 || !out.length)) out.push(buf.join('\n'));
  return out;
}

// ───────── topics (for metadata filters and the eval report) ─────────
const TOPICS = [
  ['self_employed', /עצמאי|עוסק|בעלי עסקים|רשות המסים/],
  ['students', /סטודנט|שכר לימוד|מלגה|לימודים/],
  ['keren', /קרן הסיוע|החזר|בייביסיטר|קייטנ|כביש 6|פנסיון/],
  ['tax', /נקודות זיכוי|מס הכנסה|החזר מס/],
  ['employment', /פיטור|מעסיק|עבודה|עובד/],
  ['family', /בן זוג|בת זוג|בני זוג|ילד|משפחה|לידה/],
  ['tagmul', /תגמול|ביטוח לאומי|מענק|תשלום/],
  ['service', /צו 8|צו 9|3010|שמ"פ|קריאה|שחרור/],
];
export function topicOf(text) {
  for (const [id, re] of TOPICS) if (re.test(text)) return id;
  return 'general';
}

// "עודכן לאחרונה ב־10:46, 30 באוגוסט 2026" → 2026-08-30
const MONTHS = { ינואר: 1, פברואר: 2, מרץ: 3, מרס: 3, אפריל: 4, מאי: 5, יוני: 6, יולי: 7, אוגוסט: 8, ספטמבר: 9, אוקטובר: 10, נובמבר: 11, דצמבר: 12 };
export function pageDate(html) {
  const m = /עודכן לאחרונה[^0-9]*\d{1,2}:\d{2},\s*(\d{1,2})\s*ב([א-ת]+)\s+(\d{4})/.exec(html);
  if (m && MONTHS[m[2]]) return `${m[3]}-${String(MONTHS[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const iso = /"(?:dateModified|lastmod)"\s*:\s*"(\d{4}-\d{2}-\d{2})/.exec(html);
  return iso ? iso[1] : null;
}

// ───────── one page ─────────

// The miluim API answers JSON: `content` is a list of components in page order. Collapsible items
// ("עצמאים", "מרכז חייהם בחו״ל"…) carry their title in `text` and become sections; text components
// are HTML; link components (form addresses) are kept as lines.
function extractApiPage(site, url, body) {
  const j = JSON.parse(body);
  const lines = [];
  const walk = (node, depth) => {
    if (Array.isArray(node)) { node.forEach((n) => walk(n, depth)); return; }
    if (!node || typeof node !== 'object') return;
    for (const [kind, c] of Object.entries(node)) {
      if (!c || typeof c !== 'object') continue;
      if (kind === 'textComponent' && typeof c.text === 'string') lines.push(...htmlToLines(c.text));
      else if (kind === 'linkComponent' && c.link?.url) lines.push(`• ${cleanHebrew(c.link.name || 'קישור')}: ${c.link.url}`);
      else if (typeof c.text === 'string' && c.text.length < 120 && Array.isArray(c.content)) {
        lines.push(`${depth ? '###' : '##'} ${cleanHebrew(c.text)}`);
        walk(c.content, depth + 1);
      } else if (typeof c.title === 'string' && c.title.length < 120 && Array.isArray(c.content)) {
        lines.push(`## ${cleanHebrew(c.title)}`);
        walk(c.content, depth + 1);
      } else {
        walk(c.content ?? c, depth);
      }
    }
  };
  walk(j.content, 0);
  const title = cleanHebrew(String(j.title || j.name || j.pageTitle || url));
  const date = /^\d{4}-\d{2}-\d{2}/.exec(String(j.updateDate || j.updatedAt || j.lastModified || ''))?.[0] || null;
  return { title, sections: linesToSections(lines, title), links: [], date };
}

export function extractPage(site, url, html) {
  if (site.api) return extractApiPage(site, url, html);
  let title;
  let fragment;
  if (site.id === 'kolzchut') {
    title = /<h1[^>]*id="firstHeading"[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1];
    fragment = between(html, /id="mw-content-text"/, [/class="printfooter"/, /id="catlinks"/, /class="kz-footer/]);
  } else {
    fragment = between(html, /id="mainContent"/, [/id="footer"/i, /class="[^"]*footer/i, /id="DeltaPlaceHolderFooter"/]);
  }
  title = cleanHebrew(decodeEntities((title || /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] || url).replace(/<[^>]+>/g, '')))
    .replace(/\s*[–|-]\s*(כל-זכות|ביטוח לאומי).*$/, '')
    .replace(/\s*\(זכות\)$/, '')
    .replace(/\s+-\s+מילואים$/, '');
  if (!fragment) return { title, sections: [], links: [] };
  let lines = htmlToLines(fragment);
  // BTL pages start with a print/share toolbar.
  lines = lines.filter((l) => !/^(הדפס|שלח לחבר|שתף|​)$/.test(l));
  if (lines[0] && lines[0].replace(/^## /, '') === title) lines = lines.slice(1);
  const sections = linesToSections(lines, title);
  const links = [...html.matchAll(/href="([^"]+)"/g)]
    .map((m) => normalizeLink(site, decodeEntities(m[1])))
    .filter(Boolean);
  return { title, sections, links: [...new Set(links)], date: pageDate(html) };
}

function normalizeLink(site, href) {
  let path = href;
  try {
    const u = new URL(href, site.base);
    if (u.hostname.replace(/^www\./, '') !== new URL(site.base).hostname.replace(/^www\./, '')) return null;
    path = decodeURIComponent(u.pathname);
  } catch { return null; }
  if (!site.follow.test(path) || (site.skip && site.skip.test(path))) return null;
  return path;
}

// The address people open (and the citation link) vs. the address the crawler reads.
export const pageUrl = (site, path) => site.base + encodeURI(path);
export const fetchUrl = (site, path) => (site.api ? `${site.base}/api/v1/Articles?path=${encodeURI(path)}` : pageUrl(site, path));

// Page → chunk records. Chunk ids are stable per (url, section, piece) so a re-crawl replaces them.
export async function pageChunks(site, url, page, fetchedAt) {
  const chunks = [];
  for (const [si, sec] of page.sections.entries()) {
    const heading = sec.parent && sec.parent !== sec.heading ? `${sec.parent} › ${sec.heading}` : sec.heading;
    for (const [pi, text] of chunkSection(sec).entries()) {
      const id = (await sha1(`${url}#${si}.${pi}`)).slice(0, 20);
      chunks.push({
        id, url, site: site.id, source: site.name, title: page.title, heading,
        topic: topicOf(`${page.title} ${heading} ${text.slice(0, 300)}`),
        date: page.date || fetchedAt.slice(0, 10),
        text,
      });
    }
  }
  return chunks;
}

// Breadth-first crawl of one site through `politeFetch` (src/polite.js). A refusal stops the
// whole site at once; pages read less than a week ago are skipped.
export async function crawlSite(site, { politeFetch, onPage = () => {}, only, onRaw } = {}) {
  if (!politeFetch) throw new Error('crawlSite needs politeFetch (src/polite.js)');
  const seen = new Set();
  let frontier = (only || site.seeds).map((p) => ({ path: p, depth: 0 }));
  const pages = [];
  while (frontier.length && pages.length < site.max) {
    const next = [];
    for (const { path, depth } of frontier) {
      if (seen.has(path) || pages.length >= site.max) continue;
      seen.add(path);
      const url = pageUrl(site, path);
      try {
        const html = await politeFetch(fetchUrl(site, path), { expect: site.api ? 'json' : 'html' });
        await onRaw?.(url, html);
        const page = extractPage(site, url, html);
        // Kolzchut moves outdated pages to the "הקפאה:" (frozen) namespace: not current law.
        if (/^הקפאה:/.test(page.title)) { onPage({ ok: false, url, error: 'frozen page (outdated), skipped' }); continue; }
        const text = page.sections.map((s) => `${s.heading}\n${s.lines.join('\n')}`).join('\n');
        pages.push({ site: site.id, url, path, ...page, hash: await sha1(text), chars: text.length });
        onPage({ ok: true, url, title: page.title, sections: page.sections.length, chars: text.length });
        if (!only && depth < site.depth) for (const l of page.links) if (!seen.has(l)) next.push({ path: l, depth: depth + 1 });
      } catch (e) {
        onPage({ ok: false, url, error: String(e.message || e), code: e.code });
        if (e.code === 'blocked') return pages; // stop this site now; never retry
      }
    }
    frontier = next;
  }
  return pages;
}
