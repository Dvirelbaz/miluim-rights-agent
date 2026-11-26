// The crawl guard's state for Node runs (scripts/crawl.mjs): data/crawl-guard.json (gitignored).
// The first time, every page already in data/pages.json counts as fetched on its crawl date,
// so the once-a-week rule covers the crawl made before the guard existed.
import { readFile, writeFile } from 'node:fs/promises';

const FILE = new URL('../data/crawl-guard.json', import.meta.url);

export async function fileGuardStore() {
  let state;
  try {
    state = JSON.parse(await readFile(FILE, 'utf8'));
  } catch {
    state = { hosts: {}, fetched: {} };
    try {
      for (const p of JSON.parse(await readFile(new URL('../data/pages.json', import.meta.url), 'utf8'))) {
        if (p.fetchedAt) state.fetched[p.url] = p.fetchedAt;
      }
    } catch { /* no earlier crawl */ }
  }
  const save = () => writeFile(FILE, JSON.stringify(state, null, 1));
  await save();
  return {
    getHost: async (h) => state.hosts[h] || null,
    setHost: async (h, patch) => { state.hosts[h] = { ...(state.hosts[h] || {}), ...patch }; await save(); },
    lastFetched: async (u) => state.fetched[u] || null,
    markFetched: async (u, iso) => { state.fetched[u] = iso; await save(); },
    state: () => state,
    // Only a person runs this, after reviewing why the site refused us.
    unblock: async (h) => { if (state.hosts[h]) { delete state.hosts[h].blockedAt; delete state.hosts[h].reason; } await save(); },
  };
}
