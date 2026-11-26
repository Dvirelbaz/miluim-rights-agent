-- D1 schema for the RAG corpus. Apply with:
--   npx.cmd wrangler d1 execute miluim-rag --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS chunks (
  id TEXT PRIMARY KEY,          -- stable per (url, section, piece); also the Vectorize id
  url TEXT NOT NULL,
  site TEXT NOT NULL,           -- btl | kolzchut | miluim | kb
  source TEXT,                  -- human name of the site
  title TEXT,                   -- page title
  heading TEXT,                 -- section heading ("parent › child")
  topic TEXT,
  date TEXT,                    -- page date (updated-on), else crawl date
  text TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS chunks_url ON chunks(url);

-- Keyword index. `body` holds normalized tokens (prefix-stripped, abbreviation quotes removed),
-- see src/text.js indexText(); `stems` = one prefix-stripped stem per word, for phrase matches.
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  id UNINDEXED, head, body, stems,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS pages (
  url TEXT PRIMARY KEY,
  site TEXT NOT NULL,
  title TEXT,
  hash TEXT,
  date TEXT,
  status TEXT,                  -- ok | error message
  checked_at TEXT,
  changed_at TEXT
);

-- What the weekly refresh found.
CREATE TABLE IF NOT EXISTS changes (
  at TEXT NOT NULL,
  url TEXT NOT NULL,
  kind TEXT NOT NULL,           -- new | changed | removed | error
  detail TEXT
);

-- Crawl guard (src/polite.js): a host that refused us stays blocked until a person reviews it.
CREATE TABLE IF NOT EXISTS crawl_hosts (
  host TEXT PRIMARY KEY,
  blocked_at TEXT,
  reason TEXT,
  last_request_at TEXT
);
-- Last fetch per URL: the once-a-week rule.
CREATE TABLE IF NOT EXISTS fetch_log (
  url TEXT PRIMARY KEY,
  fetched_at TEXT NOT NULL
);
