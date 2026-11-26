// Copies the browser modules this page shares with the live site (document reading and
// period math) from ../public. Run after changing them there: node scripts/sync-shared.mjs
import { copyFile } from 'node:fs/promises';
for (const f of ['docs.js', 'service.js']) {
  await copyFile(new URL(`../../public/${f}`, import.meta.url), new URL(`../public/${f}`, import.meta.url));
  console.log('copied', f);
}
